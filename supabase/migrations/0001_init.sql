-- Expense filer: per-user document store, Gmail inbox, ingest tokens, change history.
create extension if not exists pgcrypto with schema extensions;

-- One row per "document" (months/2026-01, marks/<msgId>, budgets/default, ...),
-- mirroring the layout the original page used. Each user only sees their own rows.
create table public.docs (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path       text not null check (path ~ '^[A-Za-z0-9_-]+/[^/]+$'),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, path)
);
alter table public.docs enable row level security;
create policy docs_select on public.docs for select to authenticated using (user_id = (select auth.uid()));
create policy docs_insert on public.docs for insert to authenticated with check (user_id = (select auth.uid()));
create policy docs_update on public.docs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy docs_delete on public.docs for delete to authenticated using (user_id = (select auth.uid()));

-- Safety net against data loss: every overwrite or delete keeps the old version.
create table public.docs_history (
  hid        bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  path       text not null,
  data       jsonb not null,
  op         text not null,
  changed_at timestamptz not null default now()
);
create index docs_history_user_path on public.docs_history (user_id, path, changed_at desc);
alter table public.docs_history enable row level security;
create policy docs_history_select on public.docs_history for select to authenticated using (user_id = (select auth.uid()));

create function public.docs_keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.data is not distinct from new.data then return new; end if;
  insert into public.docs_history (user_id, path, data, op) values (old.user_id, old.path, old.data, tg_op);
  if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
  return old;
end $$;
create trigger docs_history_trg before update or delete on public.docs
  for each row execute function public.docs_keep_history();

-- Raw bank alert and statement emails pushed by each user's Google Apps Script.
create table public.inbox (
  user_id     uuid not null references auth.users(id) on delete cascade,
  id          text not null,
  thread_id   text,
  sent_at     timestamptz not null,
  sender      text,
  subject     text,
  body        text,
  received_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index inbox_user_received on public.inbox (user_id, received_at);
alter table public.inbox enable row level security;
create policy inbox_select on public.inbox for select to authenticated using (user_id = (select auth.uid()));

-- Ingest tokens: only a hash is stored. No client policies, so nobody reads this table directly.
create table public.ingest_tokens (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);
alter table public.ingest_tokens enable row level security;

-- Signed-in user gets a fresh token (shown once, replaces the old one).
create function public.new_ingest_token() returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); tok text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.ingest_tokens (user_id, token_hash) values (uid, encode(extensions.digest(tok, 'sha256'), 'hex'))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now();
  return tok;
end $$;

-- Called by the Apps Script with the token. Inserts new messages only, never overwrites.
create function public.ingest(p_token text, p_msgs jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid; n integer;
begin
  select user_id into uid from public.ingest_tokens
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if uid is null then raise exception 'invalid token' using errcode = '28000'; end if;
  if jsonb_typeof(p_msgs) <> 'array' or jsonb_array_length(p_msgs) > 500 then
    raise exception 'send an array of at most 500 messages';
  end if;
  insert into public.inbox (user_id, id, thread_id, sent_at, sender, subject, body)
  select uid, left(m->>'id', 64), left(m->>'threadId', 64), (m->>'date')::timestamptz,
         left(m->>'from', 200), left(m->>'subject', 500), left(m->>'body', 6000)
    from jsonb_array_elements(p_msgs) m
   where coalesce(m->>'id', '') <> '' and m->>'date' is not null
  on conflict (user_id, id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.new_ingest_token() from public, anon;
grant execute on function public.new_ingest_token() to authenticated;
revoke all on function public.ingest(text, jsonb) from public;
grant execute on function public.ingest(text, jsonb) to anon, authenticated;
revoke all on function public.docs_keep_history() from public, anon, authenticated;
