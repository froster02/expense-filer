-- Existing inbox_select RLS restricts notifications to the signed-in owner.
do $$
begin
  if not exists (select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='inbox') then
    alter publication supabase_realtime add table public.inbox;
  end if;
end $$;
