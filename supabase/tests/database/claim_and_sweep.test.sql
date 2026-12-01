-- Task 3.9: claim_next_run and sweep_stale_runs (pipeline-skeleton).
-- All fixtures are synthetic (TEST ONLY). The sweep timeout argument below is
-- a TEST ONLY value, not an owner decision.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- Claim fixtures: r1 older than r2 (both queued); r3 awaiting_input and r4
-- succeeded are older still but must never be claimed.
insert into public.pipeline_runs (id, creator_id, creator_role, status, created_at) values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'queued',         now() - interval '3 hours'),
  ('c2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'queued',         now() - interval '2 hours'),
  ('c3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input', now() - interval '5 hours'),
  ('c4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'succeeded',      now() - interval '6 hours');

-- Sweep fixtures: s1 stale, s2 stale with cancel request, s3 fresh heartbeat.
insert into public.pipeline_runs (id, creator_id, creator_role, status, current_stage, started_at) values
  ('51111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running', 'interviewer', now()),
  ('52222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running', 'interviewer', now()),
  ('53333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running', 'interviewer', now());
insert into public.worker_state (run_id, worker_id, heartbeat_at, cancel_requested) values
  ('51111111-1111-1111-1111-111111111111', 'old-worker', now() - interval '1 hour', false),
  ('52222222-2222-2222-2222-222222222222', 'old-worker', now() - interval '1 hour', true),
  ('53333333-3333-3333-3333-333333333333', 'live-worker', now(), false);
insert into public.stage_results (run_id, stage_name, status, attempt) values
  ('51111111-1111-1111-1111-111111111111', 'interviewer', 'running', 1),
  ('52222222-2222-2222-2222-222222222222', 'interviewer', 'running', 1),
  ('53333333-3333-3333-3333-333333333333', 'interviewer', 'running', 1);

set local role service_role;

-- claim_next_run
select is(public.claim_next_run('worker-1'), 'c1111111-1111-1111-1111-111111111111'::uuid,
  'claim returns the oldest queued run');
select is(public.claim_next_run('worker-2'), 'c2222222-2222-2222-2222-222222222222'::uuid,
  'a second claim returns the next run, never the same run twice');
select is(public.claim_next_run('worker-3'), null::uuid,
  'claim returns null when no run is queued');

reset role;

select ok(
  (select r.status = 'running' and r.started_at is not null
     from public.pipeline_runs r where r.id = 'c1111111-1111-1111-1111-111111111111'),
  'claimed run is running with started_at set');
select ok(
  (select w.worker_id = 'worker-1' and w.heartbeat_at is not null and w.claimed_at is not null
     from public.worker_state w where w.run_id = 'c1111111-1111-1111-1111-111111111111'),
  'worker_state holds worker id, heartbeat and claim time');
select is(
  (select string_agg(r.id::text || ':' || r.status::text, ',' order by r.id)
     from public.pipeline_runs r
    where r.id in ('c3333333-3333-3333-3333-333333333333', 'c4444444-4444-4444-4444-444444444444')),
  'c3333333-3333-3333-3333-333333333333:awaiting_input,c4444444-4444-4444-4444-444444444444:succeeded',
  'awaiting_input and terminal runs are never claimed');

-- sweep_stale_runs (TEST ONLY timeout: 60 seconds)
set local role service_role;
select is((select count(*)::int from public.sweep_stale_runs(60)), 2,
  'sweep returns exactly the two stale runs');
select is((select count(*)::int from public.sweep_stale_runs(60)), 0,
  'a second sweep finds nothing');
reset role;

select ok(
  (select r.status = 'failed' and r.failure_reason->>'code' = 'stale_heartbeat' and r.finished_at is not null
     from public.pipeline_runs r where r.id = '51111111-1111-1111-1111-111111111111'),
  'stale run is failed with stale_heartbeat and finished_at');
select is(
  (select w.worker_id from public.worker_state w where w.run_id = '51111111-1111-1111-1111-111111111111'),
  null::text, 'stale run worker id is cleared');
select is(
  (select s.status from public.stage_results s where s.run_id = '51111111-1111-1111-1111-111111111111'),
  'failed', 'stale run running attempt ended failed');
select ok(
  (select r.status = 'cancelled' and r.finished_at is not null
     from public.pipeline_runs r where r.id = '52222222-2222-2222-2222-222222222222'),
  'stale run with cancel_requested becomes cancelled');
select is(
  (select s.status from public.stage_results s where s.run_id = '52222222-2222-2222-2222-222222222222'),
  'cancelled', 'cancelled run attempt ended cancelled');
select is(
  (select r.status::text || '/' || s.status
     from public.pipeline_runs r join public.stage_results s on s.run_id = r.id
    where r.id = '53333333-3333-3333-3333-333333333333'),
  'running/running', 'run with a fresh heartbeat is unchanged');

select * from finish();
rollback;
