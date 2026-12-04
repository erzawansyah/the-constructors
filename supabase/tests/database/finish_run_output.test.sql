-- reporter-output-not-persisted task 2: finish_run(p_output) stores the stage
-- output in stage_results.metrics.output in the same call that sets the terminal
-- status. Synthetic fixtures, TEST ONLY values. Runs in a rolled-back transaction.
-- Written before the migration exists: assertions 1 to 3 and 7 to 16 fail until
-- the migration is applied; 17 and 18 are the preservation baseline.
begin;
select plan(20);

-- Signatures and grants (1 to 6).
select ok(to_regprocedure('public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb)') is null,
  'the 8-argument finish_run no longer exists');
select ok(to_regprocedure('public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)') is not null,
  'the 9-argument finish_run exists');
select ok(has_function_privilege('service_role',
    'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure, 'EXECUTE'),
  'service_role has EXECUTE');
select ok(not has_function_privilege('authenticated',
    'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon',
    'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('public',
    'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure, 'EXECUTE'),
  'public, anon and authenticated have no EXECUTE');
select ok((select prosecdef from pg_proc
    where oid = 'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure),
  'finish_run is SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
    where oid = 'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure),
  'finish_run search_path is empty');

-- Fixtures: Creator A owns runs b1, b3 and b4, Creator B owns run b2; all claimed by worker 'w1'.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000c1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000c2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000c3', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000c4', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');
insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
select id, 'w1', null, now() from public.pipeline_runs;

create temp table ids (k text primary key, v uuid);
grant all on ids to service_role;

set local role service_role;
insert into ids values ('a1',
  public.start_attempt('00000000-0000-0000-0000-0000000000c1', 'w1', 'reporter', 1, 0, false));
insert into ids values ('b1',
  public.start_attempt('00000000-0000-0000-0000-0000000000c2', 'w1', 'reporter', 1, 0, false));
insert into ids values ('a3',
  public.start_attempt('00000000-0000-0000-0000-0000000000c3', 'w1', 'reporter', 1, 0, false));
insert into ids values ('a4',
  public.start_attempt('00000000-0000-0000-0000-0000000000c4', 'w1', 'reporter', 1, 0, false));
reset role;

-- TEST ONLY: a pre-existing metrics key that the merge must keep.
update public.stage_results set metrics = '{"other_key":"kept"}'::jsonb
where id = (select v from ids where k = 'a1');

set local role service_role;

-- Refused calls (7 to 10): p_output only with attempt status succeeded and an attempt id.
select throws_ok(
  $$select public.finish_run('00000000-0000-0000-0000-0000000000c1', 'w1', (select v from ids where k = 'a1'),
      'failed', 'boom', 'failed', '{"code":"x"}'::jsonb, null, '{"x":1}'::jsonb)$$,
  '22023', null, 'p_output with attempt status failed raises 22023');
select throws_ok(
  $$select public.finish_run('00000000-0000-0000-0000-0000000000c1', 'w1', (select v from ids where k = 'a1'),
      'ended_early', null, 'succeeded', null, '{"code":"early"}'::jsonb, '{"x":1}'::jsonb)$$,
  '22023', null, 'p_output with attempt status ended_early raises 22023');
select throws_ok(
  $$select public.finish_run('00000000-0000-0000-0000-0000000000c1', 'w1', null,
      'succeeded', null, 'succeeded', null, null, '{"x":1}'::jsonb)$$,
  '22023', null, 'p_output with a null attempt id raises 22023');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a1')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-0000000000c1')$$,
  $$values ('running'::text, 'running'::text)$$,
  'the refused calls left the attempt and the run running');

-- Succeeded with output (11 to 14).
select is(
  public.finish_run('00000000-0000-0000-0000-0000000000c1', 'w1', (select v from ids where k = 'a1'),
    'succeeded', null, 'succeeded', null, null, '{"report":"TEST ONLY"}'::jsonb),
  true, 'succeeded with p_output returns true');
select is((select metrics -> 'output' from public.stage_results where id = (select v from ids where k = 'a1')),
  '{"report":"TEST ONLY"}'::jsonb, 'metrics.output holds the output');
select is((select metrics ->> 'other_key' from public.stage_results where id = (select v from ids where k = 'a1')),
  'kept', 'the merge keeps the other metrics keys');
select results_eq(
  $$select (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-0000000000c1'),
          (select finished_at is not null from public.pipeline_runs where id = '00000000-0000-0000-0000-0000000000c1'),
          (select worker_id is null from public.worker_state where run_id = '00000000-0000-0000-0000-0000000000c1')$$,
  $$values ('succeeded'::text, true, true)$$,
  'the same call set the terminal status, finished_at and cleared the worker');

-- Succeeded without output (15, 16).
select is(
  public.finish_run('00000000-0000-0000-0000-0000000000c2', 'w1', (select v from ids where k = 'b1'),
    'succeeded', null, 'succeeded', null, null),
  true, 'succeeded without p_output returns true');
reset role;
select ok((select not (coalesce(metrics, '{}'::jsonb) ? 'output') from public.stage_results
    where id = (select v from ids where k = 'b1')),
  'no output key is written when p_output is null');
set local role service_role;

-- Preservation (17): the eight-argument positional form still works for a failed finish.
select is(
  public.finish_run('00000000-0000-0000-0000-0000000000c3', 'w1', (select v from ids where k = 'a3'),
    'failed', 'err', 'failed', '{"code":"x"}'::jsonb, null),
  true, 'the eight-argument call form still finishes a failed run');
reset role;
-- Preservation (18): a wrong worker with a valid p_output returns false and writes nothing.
set local role service_role;
select is(
  public.finish_run('00000000-0000-0000-0000-0000000000c4', 'other', (select v from ids where k = 'a4'),
    'succeeded', null, 'succeeded', null, null, '{"x":1}'::jsonb),
  false, 'a wrong worker with p_output returns false');
reset role;

-- Row level security (19, 20).
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select metrics -> 'output' from public.stage_results
    where run_id = '00000000-0000-0000-0000-0000000000c1'),
  '{"report":"TEST ONLY"}'::jsonb, 'Creator A reads metrics.output of the own run');
select is((select count(*)::int from public.stage_results
    where run_id = '00000000-0000-0000-0000-0000000000c2'),
  0, 'Creator A reads no stage result of Creator B''s run');
reset role;

select * from finish();
rollback;
