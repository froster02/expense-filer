-- Two people share splits, and nothing else. docs, inbox and history stay readable by their owner only.

-- One row for each side of a pair. Only the functions below write here.
create table public.partners (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  partner_id uuid not null unique references auth.users(id) on delete cascade,
  name       text not null, -- what the partner calls themselves
  check (user_id <> partner_id)
);
alter table public.partners enable row level security;
create policy partners_select on public.partners for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.partners from anon, authenticated;
grant select on public.partners to authenticated;

-- Only a hash of the code is stored. No client policies, so nobody reads this table directly.
create table public.invites (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null,
  code_hash  text not null unique,
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;

-- One shared expense, written by from_user and readable by both.
create table public.splits (
  from_user uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id        text not null check (length(id) <= 80),
  to_user   uuid not null references auth.users(id) on delete cascade,
  date      date not null,
  what      text not null check (length(what) <= 100),
  cat       text not null check (length(cat) <= 40),
  amount    numeric(12,2) not null check (amount > 0),
  share     numeric(12,2) not null check (share >= 0 and share <= amount), -- to_user's part
  payer     text not null check (payer in ('from','to')),
  primary key (from_user, id)
);
create index splits_to_user on public.splits (to_user);
alter table public.splits enable row level security;
create policy splits_select on public.splits for select to authenticated
  using (from_user = (select auth.uid()) or to_user = (select auth.uid()));
create policy splits_insert on public.splits for insert to authenticated
  with check (from_user = (select auth.uid()) and to_user = (select partner_id from public.partners where user_id = (select auth.uid())));
create policy splits_update on public.splits for update to authenticated
  using (from_user = (select auth.uid()))
  with check (from_user = (select auth.uid()) and to_user = (select partner_id from public.partners where user_id = (select auth.uid())));
create policy splits_delete on public.splits for delete to authenticated using (from_user = (select auth.uid()));
revoke all on public.splits from anon, authenticated;
grant select, insert, update, delete on public.splits to authenticated;

-- Returns a code to put in a link. A new one replaces the old one.
create function public.new_invite(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); code text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.partners where user_id = uid) then raise exception 'You are already sharing with someone'; end if;
  code := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.invites (user_id, name, code_hash)
  values (uid, coalesce(nullif(left(trim(p_name), 30), ''), 'Partner'), encode(extensions.digest(code, 'sha256'), 'hex'))
  on conflict (user_id) do update set name = excluded.name, code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return code;
end $$;

-- Pairs the two accounts. The code works once.
create function public.accept_invite(p_code text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); inv public.invites;
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.invites
   where code_hash = encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex') and expires_at > now()
  returning * into inv;
  if inv.user_id is null then raise exception 'This invite has expired or was already used. Ask for a new link'; end if;
  if inv.user_id = uid then raise exception 'This is your own invite. Open it from the other account'; end if;
  if exists (select 1 from public.partners where user_id in (uid, inv.user_id)) then
    raise exception 'One of you is already sharing with someone';
  end if;
  insert into public.partners (user_id, partner_id, name) values
    (uid, inv.user_id, inv.name),
    (inv.user_id, uid, coalesce(nullif(left(trim(p_name), 30), ''), 'Partner'));
  delete from public.invites where user_id = uid;
end $$;

-- Either side can stop. Splits already sent stay with both.
create function public.unlink_partner() returns void
language sql security definer set search_path = '' as $$
  delete from public.partners where auth.uid() in (user_id, partner_id);
$$;

revoke all on function public.new_invite(text) from public, anon;
revoke all on function public.accept_invite(text, text) from public, anon;
revoke all on function public.unlink_partner() from public, anon;
grant execute on function public.new_invite(text) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.unlink_partner() to authenticated;
