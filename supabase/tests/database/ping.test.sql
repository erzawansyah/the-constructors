-- Task 10.20 / Req 16.21: ping returns 'pong' for anon and exposes no application data.
begin;
select plan(3);

set local role anon;

select is(public.ping(), 'pong', 'anon: ping() returns pong');
select is(
  (select count(*)::int from pg_catalog.pg_proc p
    where p.proname = 'ping' and p.pronamespace = 'public'::regnamespace
      and pg_catalog.pg_get_functiondef(p.oid) ~* 'public\.(scales|human_responses|share_links|user_profiles)'),
  0,
  'ping() body references no application table'
);
select is(pg_typeof(public.ping())::text, 'text', 'ping() returns a bare text value');

reset role;
select * from finish();
rollback;
