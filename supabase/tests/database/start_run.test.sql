-- Task 3.8: start_run refusals, limit boundary, success row, null limits, grants, advisory lock.
-- All limit arguments are TEST ONLY values, not owner decisions.
begin;
select plan(24);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

set local role service_role;

-- Refusals write nothing.
select is(
  public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', E'  \t\n ', 'scientist', 2, 50),
  '{"refusal":"empty"}'::jsonb, 'whitespace-only text is refused as empty');
select is(
  public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'text', 'admin', 2, 50),
  '{"refusal":"invalid_role"}'::jsonb, 'an unknown role is refused');
select is(
  public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'text', null, 2, 50),
  '{"refusal":"invalid_role"}'::jsonb, 'a null role is refused');
select is(
  public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', repeat('x', 51), 'scientist', 2, 50),
  '{"refusal":"too_long"}'::jsonb, 'text longer than the limit is refused');
select is((select count(*)::int from public.pipeline_runs), 0, 'refusals wrote no pipeline_runs row');
select is((select count(*)::int from public.worker_state), 0, 'refusals wrote no worker_state row');

-- Trimmed text of exactly the limit is accepted (length counted after trim).
create temp table t_ids (n int, run_id uuid);
grant all on t_ids to public;
insert into t_ids
select 1, (public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '  ' || repeat('y', 50) || E'\n', 'scientist', 2, 50) ->> 'run_id')::uuid;

select isnt((select run_id from t_ids where n = 1), null::uuid, 'a start returns the run id');
select is((select status::text from public.pipeline_runs where id = (select run_id from t_ids where n = 1)),
  'queued', 'the new run is queued');
select is((select request_text from public.pipeline_runs where id = (select run_id from t_ids where n = 1)),
  repeat('y', 50), 'request_text is stored trimmed');
select is((select creator_role::text from public.pipeline_runs where id = (select run_id from t_ids where n = 1)),
  'scientist', 'the given role is stored');
select is((select creator_id from public.pipeline_runs where id = (select run_id from t_ids where n = 1)),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 'the creator id is stored');
select is((select count(*)::int from public.worker_state where run_id = (select run_id from t_ids where n = 1)),
  1, 'a worker_state row exists for the run');
select is((select worker_id from public.worker_state where run_id = (select run_id from t_ids where n = 1)),
  null::text, 'the worker_state row has no worker yet');

-- Advisory lock held by this backend after a successful call (same transaction).
select ok(
  exists (select 1 from pg_locks
          where locktype = 'advisory' and pid = pg_backend_pid() and granted),
  'start_run holds a transaction-level advisory lock');
select ok(
  (select prosrc from pg_proc
    where proname = 'start_run' and pronamespace = 'public'::regnamespace) like '%pg_advisory_xact_lock%',
  'start_run source takes pg_advisory_xact_lock');

-- Limit boundary: limit 2, one active so far.
insert into t_ids
select 2, (public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'second', 'scientist', 2, 50) ->> 'run_id')::uuid;
select isnt((select run_id from t_ids where n = 2), null::uuid, 'below the limit the second start succeeds');
select is(
  public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'third', 'scientist', 2, 50),
  '{"refusal":"active_limit"}'::jsonb, 'at exactly the limit the next start is refused');
select is((select count(*)::int from public.pipeline_runs where creator_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  2, 'the refused start wrote no run');
select is((select count(*)::int from public.worker_state), 2, 'the refused start wrote no worker_state row');

-- Another creator is unaffected by creator A's limit.
select is(
  (public.start_run('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'other', 'business', 2, 50) ->> 'refusal'),
  null::text, 'creator B can still start a run');

-- Null limits raise.
select throws_ok(
  $$select public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'scientist', null, 50)$$,
  '22004', null, 'a null p_max_active raises');
select throws_ok(
  $$select public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'scientist', 2, null)$$,
  '22004', null, 'a null p_max_chars raises');

-- Grants.
reset role;
set local role authenticated;
select throws_ok(
  $$select public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'scientist', 5, 50)$$,
  '42501', null, 'authenticated cannot call start_run');
reset role;
set local role anon;
select throws_ok(
  $$select public.start_run('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'scientist', 5, 50)$$,
  '42501', null, 'anon cannot call start_run');
reset role;

select * from finish();
rollback;
