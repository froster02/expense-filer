-- Checks that two linked accounts see each other's splits and nothing else.
-- Run after the migrations on a throwaway Supabase database: psql -v ON_ERROR_STOP=1 -f test/partners.sql
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
create function pg_temp.be(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-00000000000'||u,'role','authenticated')::text, true),
         set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||u, true) $$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
create temp table t (code text); grant all on t to authenticated;
set local role authenticated;

select pg_temp.be('a');
insert into docs (path,data) values ('settings/prefs','{"salary":1}');
insert into t select new_invite('Dev');
do $$ begin assert pg_temp.fails($q$select accept_invite((select code from t),'me')$q$), 'own invite'; end $$;
select pg_temp.be('b');
do $$ begin assert pg_temp.fails($q$select accept_invite('wrong','x')$q$), 'wrong code'; end $$;
select accept_invite((select code from t),'Asha');
do $$ begin assert (select name from partners)='Dev', 'sees only own link'; end $$;
select pg_temp.be('c');
do $$ begin assert pg_temp.fails($q$select accept_invite((select code from t),'x')$q$), 'code works once'; end $$;

select pg_temp.be('a');
insert into splits (id,to_user,date,what,cat,amount,share,payer) values ('1','00000000-0000-0000-0000-00000000000b','2026-01-01','Dinner','Eating out',800,400,'from');
do $$ begin
  assert (select name from partners)='Asha', 'partner name';
  assert pg_temp.fails($q$insert into splits (id,to_user,date,what,cat,amount,share,payer) values ('2','00000000-0000-0000-0000-00000000000c','2026-01-01','x','x',1,1,'from')$q$), 'only to the partner';
  assert pg_temp.fails($q$insert into partners values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','x')$q$), 'no direct link';
  assert pg_temp.fails('select * from invites'), 'invites unreadable';
end $$;

select pg_temp.be('b');
do $$ declare n int; begin
  assert (select count(*) from splits)=1, 'b sees the split';
  assert (select count(*) from docs)=0 and (select count(*) from docs_history)=0 and (select count(*) from inbox)=0, 'and nothing else of a';
  update splits set amount=1,share=1; get diagnostics n=row_count; assert n=0, 'cannot edit';
  delete from splits; get diagnostics n=row_count; assert n=0, 'cannot delete';
  assert pg_temp.fails($q$insert into splits (from_user,id,to_user,date,what,cat,amount,share,payer) values ('00000000-0000-0000-0000-00000000000a','3','00000000-0000-0000-0000-00000000000b','2026-01-01','x','x',1,1,'from')$q$), 'cannot write as a';
end $$;
select pg_temp.be('c');
do $$ begin assert (select count(*) from splits)=0 and (select count(*) from partners)=0, 'an outsider sees nothing'; end $$;

select pg_temp.be('b');
select unlink_partner();
select pg_temp.be('a');
do $$ begin
  assert (select count(*) from partners)=0, 'both sides unlinked';
  assert pg_temp.fails($q$insert into splits (id,to_user,date,what,cat,amount,share,payer) values ('4','00000000-0000-0000-0000-00000000000b','2026-01-01','x','x',1,1,'from')$q$), 'nothing more is sent';
end $$;
rollback;
\echo partners.sql: all checks passed
