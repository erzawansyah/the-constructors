-- interviewer-agent task 4.2: end_attempt(p_output) persists the stage output in
-- stage_results.metrics.output. Synthetic fixtures, TEST ONLY values.
-- Runs in a rolled-back transaction.
begin;
select plan(15);

-- Signatures and grants.
select ok(to_regprocedure('public.end_attempt(uuid, text, uuid, text, text, jsonb, text)') is null,
  'the 7-argument end_attempt no longer exists');
select ok(to_regprocedure('public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)') is not null,
  'the 8-argument end_attempt exists');
select ok(has_function_privilege('service_role',
    'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure, 'EXECUTE'),
  'service_role has EXECUTE');
select ok(not has_function_privilege('authenticated',
    'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon',
    'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('public',
    'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure, 'EXECUTE'),
  'public, anon and authenticated have no EXECUTE');
select ok((select prosecdef from pg_proc
    where oid = 'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure),
  'end_attempt is SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
    where oid = 'public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)'::regprocedure),
  'end_attempt search_path is empty');

-- Fixtures: Creator A owns run 1, Creator B owns run 2; both claimed by worker 'w1'.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000b1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000b2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'scientist', 'running');
insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
select id, 'w1', null, now() from public.pipeline_runs;

create temp table ids (k text primary key, v uuid);
grant all on ids to service_role;

set local role service_role;

insert into ids values ('a1',
  public.start_attempt('00000000-0000-0000-0000-0000000000b1', 'w1', 'interviewer', 1, 0, false));
insert into ids values ('b1',
  public.start_attempt('00000000-0000-0000-0000-0000000000b2', 'w1', 'interviewer', 1, 0, false));
reset role;

-- TEST ONLY: a pre-existing metrics key that the merge must keep.
update public.stage_results set metrics = '{"other_key":"kept"}'::jsonb
where id = (select v from ids where k = 'a1');

set local role service_role;

-- Another status with an output is refused and leaves the attempt running.
select throws_ok(
  $$select public.end_attempt('00000000-0000-0000-0000-0000000000b1', 'w1', (select v from ids where k = 'a1'),
      'failed', 'boom', null, null, '{"x":1}'::jsonb)$$,
  '22023', null, 'p_output with a status other than succeeded raises 22023');

-- Succeeded with output merges into metrics.
select is(
  public.end_attempt('00000000-0000-0000-0000-0000000000b1', 'w1', (select v from ids where k = 'a1'),
    'succeeded', null, null, null, '{"brief":"TEST ONLY"}'::jsonb),
  true, 'succeeded with p_output returns true');
select is((select metrics -> 'output' from public.stage_results where id = (select v from ids where k = 'a1')),
  '{"brief":"TEST ONLY"}'::jsonb, 'metrics.output holds the output');
select is((select metrics ->> 'other_key' from public.stage_results where id = (select v from ids where k = 'a1')),
  'kept', 'the merge keeps the other metrics keys');
select is((select status from public.stage_results where id = (select v from ids where k = 'a1')),
  'succeeded', 'the refused call earlier did not block the later succeeded call');

-- Succeeded without output writes no output key (null p_output).
select is(
  public.end_attempt('00000000-0000-0000-0000-0000000000b2', 'w1', (select v from ids where k = 'b1'),
    'succeeded', null, null, null),
  true, 'succeeded without p_output returns true');
reset role;

select ok((select not (coalesce(metrics, '{}'::jsonb) ? 'output') from public.stage_results
    where id = (select v from ids where k = 'b1')),
  'no output key is written when p_output is null');

-- Row level security: Creator A reads the output of the own run, not of Creator B's run.
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select metrics -> 'output' from public.stage_results
    where run_id = '00000000-0000-0000-0000-0000000000b1'),
  '{"brief":"TEST ONLY"}'::jsonb, 'Creator A reads metrics.output of the own run');
select is((select count(*)::int from public.stage_results
    where run_id = '00000000-0000-0000-0000-0000000000b2'),
  0, 'Creator A reads no stage result of Creator B''s run');
reset role;

select * from finish();
rollback;
