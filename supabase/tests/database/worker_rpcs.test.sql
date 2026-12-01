-- pipeline-skeleton task 3.10: worker guard and multi-row atomicity of the
-- worker RPCs (start_attempt, end_attempt, open_interrupt, abandon_run,
-- finish_run, append_config_snapshot). Synthetic fixtures, TEST ONLY values.
-- Runs as service_role inside a rolled-back transaction.
begin;
select plan(57);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- TEST ONLY: runs R1..R8, all running and claimed by worker 'w1'.
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business',  'running'),
  ('00000000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000007', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000008', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');
insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
select id, 'w1', null, now() from public.pipeline_runs;

-- Holds attempt ids between statements.
create temp table ids (k text primary key, v uuid);
grant all on ids to service_role;

set local role service_role;

-- ===== A. Guard and start_attempt / end_attempt (run 1) =====
select ok(
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'other', 'interviewer', 1, 0, false) is null,
  'start_attempt with a non-matching worker id returns null');
select is((select count(*)::int from public.stage_results where run_id = '00000000-0000-0000-0000-000000000001'),
  0, 'the refused start_attempt inserted no row');

insert into ids values ('a1',
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'w1', 'interviewer', 1, 2, true));
select ok((select v from ids where k = 'a1') is not null, 'start_attempt with the matching worker returns an id');
select results_eq(
  $$select status, attempt, loop_round, is_stub, finished_at is null
      from public.stage_results where id = (select v from ids where k = 'a1')$$,
  $$values ('running'::text, 1, 2, true, true)$$,
  'start_attempt stored running, attempt, loop_round and is_stub');

select is(
  public.end_attempt('00000000-0000-0000-0000-000000000001', 'other', (select v from ids where k = 'a1'),
    'failed', 'boom', '{"nextStage":"interviewer"}'::jsonb, null),
  false, 'end_attempt with a non-matching worker returns false');
select is((select status from public.stage_results where id = (select v from ids where k = 'a1')),
  'running', 'the refused end_attempt left the attempt running');

select is(
  public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a1'),
    'failed', 'boom', '{"nextStage":"interviewer"}'::jsonb, null),
  true, 'end_attempt with the matching worker returns true');
select results_eq(
  $$select status, error_message, finished_at is not null
      from public.stage_results where id = (select v from ids where k = 'a1')$$,
  $$values ('failed'::text, 'boom'::text, true)$$,
  'end_attempt set the final status, error_message and finished_at');
select results_eq(
  $$select status::text, current_stage, resume_state ->> 'nextStage'
      from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000001'$$,
  $$values ('running'::text, 'interviewer'::text, 'interviewer'::text)$$,
  'end_attempt wrote resume_state and current_stage and left the run status unchanged');

insert into ids values ('a2',
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'w1', 'interviewer', 2, 0, true));
select is(
  public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a2'),
    'succeeded', null, null, null),
  true, 'end_attempt without resume_state returns true');
select results_eq(
  $$select current_stage, resume_state ->> 'nextStage'
      from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000001'$$,
  $$values ('interviewer'::text, 'interviewer'::text)$$,
  'a null resume_state leaves resume_state and current_stage unchanged');
select throws_ok(
  $$select public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a1'),
      'succeeded', null, null, null)$$,
  'P0002', null, 'ending an attempt that is no longer running raises');

-- Loop reason
insert into ids values ('a3',
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'w1', 'content_panel', 1, 0, true));
select is(
  public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a3'),
    'looped_back', null, null, 'panel_revision'),
  true, 'end_attempt looped_back with panel_revision returns true');
select is((select metrics ->> 'loop_reason' from public.stage_results where id = (select v from ids where k = 'a3')),
  'panel_revision', 'the attempt metrics carry loop_reason panel_revision');

insert into ids values ('a4',
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'w1', 'content_panel', 2, 1, true));
select is(
  public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a4'),
    'looped_back', null, null, 'too_few_items'),
  true, 'end_attempt looped_back with too_few_items returns true');
select is((select metrics ->> 'loop_reason' from public.stage_results where id = (select v from ids where k = 'a4')),
  'too_few_items', 'the attempt metrics carry loop_reason too_few_items');

insert into ids values ('a5',
  public.start_attempt('00000000-0000-0000-0000-000000000001', 'w1', 'content_panel', 3, 2, true));
select throws_ok(
  $$select public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a5'),
      'looped_back', null, null, null)$$,
  '22023', null, 'looped_back with a null loop reason raises');
select throws_ok(
  $$select public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a5'),
      'looped_back', null, null, 'bogus')$$,
  '22023', null, 'looped_back with an unknown loop reason raises');
select throws_ok(
  $$select public.end_attempt('00000000-0000-0000-0000-000000000001', 'w1', (select v from ids where k = 'a5'),
      'succeeded', null, null, 'panel_revision')$$,
  '22023', null, 'a non-null loop reason with another status raises');
select results_eq(
  $$select status, metrics is null, finished_at is null
      from public.stage_results where id = (select v from ids where k = 'a5')$$,
  $$values ('running'::text, true, true)$$,
  'the rejected loop-reason calls changed no row');

-- ===== B. Stale sweep makes the former worker a no-op (run 2) =====
insert into ids values ('a6',
  public.start_attempt('00000000-0000-0000-0000-000000000002', 'w1', 'interviewer', 1, 0, true));
-- TEST ONLY: heartbeat one hour in the past, timeout argument 60 seconds.
update public.worker_state set heartbeat_at = now() - interval '1 hour'
  where run_id = '00000000-0000-0000-0000-000000000002';
select results_eq(
  $$select * from public.sweep_stale_runs(60)$$,
  $$values ('00000000-0000-0000-0000-000000000002'::uuid)$$,
  'sweep_stale_runs returns exactly the stale run');
select is((select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000002'),
  'failed', 'the stale run is failed');
select ok(
  public.start_attempt('00000000-0000-0000-0000-000000000002', 'w1', 'interviewer', 2, 0, true) is null,
  'after the sweep the former worker start_attempt is a no-op (null)');
select is(
  public.end_attempt('00000000-0000-0000-0000-000000000002', 'w1', (select v from ids where k = 'a6'),
    'succeeded', null, '{"nextStage":"interviewer"}'::jsonb, null),
  false, 'after the sweep end_attempt returns false');
select is(
  public.open_interrupt('00000000-0000-0000-0000-000000000002', 'w1', (select v from ids where k = 'a6'),
    'stage_x', 'Q?', null, '{"nextStage":"interviewer"}'::jsonb),
  false, 'after the sweep open_interrupt returns false');
select is(
  public.abandon_run('00000000-0000-0000-0000-000000000002', 'w1', (select v from ids where k = 'a6'),
    '{"nextStage":"interviewer"}'::jsonb),
  false, 'after the sweep abandon_run returns false');
select is(
  public.finish_run('00000000-0000-0000-0000-000000000002', 'w1', (select v from ids where k = 'a6'),
    'succeeded', null, 'succeeded', null, null),
  false, 'after the sweep finish_run returns false');
select is(
  public.append_config_snapshot('00000000-0000-0000-0000-000000000002', 'w1', '{"h":1}'::jsonb, '[]'::jsonb),
  false, 'after the sweep append_config_snapshot returns false');
select results_eq(
  $$select (select count(*)::int from public.stage_results where run_id = '00000000-0000-0000-0000-000000000002'),
          (select status from public.stage_results where run_id = '00000000-0000-0000-0000-000000000002'),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000002'),
          (select count(*)::int from public.interrupts where run_id = '00000000-0000-0000-0000-000000000002'),
          (select config_snapshot is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000002')$$,
  $$values (1, 'failed'::text, 'failed'::text, 0, true)$$,
  'the former worker changed nothing after the sweep');

-- ===== C. open_interrupt (run 3, business) =====
insert into ids values ('a7',
  public.start_attempt('00000000-0000-0000-0000-000000000003', 'w1', 'stage_x', 1, 0, true));
select is(
  public.open_interrupt('00000000-0000-0000-0000-000000000003', 'other', (select v from ids where k = 'a7'),
    'stage_x', 'Q?', '["continue"]'::jsonb, '{"nextStage":"reporter"}'::jsonb),
  false, 'open_interrupt with a non-matching worker returns false');
select is((select count(*)::int from public.interrupts where run_id = '00000000-0000-0000-0000-000000000003'),
  0, 'the refused open_interrupt inserted no interrupt');
select is(
  public.open_interrupt('00000000-0000-0000-0000-000000000003', 'w1', (select v from ids where k = 'a7'),
    'stage_x', 'Q?', '["continue"]'::jsonb, '{"nextStage":"reporter"}'::jsonb),
  true, 'open_interrupt with the matching worker returns true');
select results_eq(
  $$select status, finished_at is not null
      from public.stage_results where id = (select v from ids where k = 'a7')$$,
  $$values ('asked'::text, true)$$,
  'open_interrupt ended the attempt asked');
select results_eq(
  $$select stage, target_role::text, question, options, answered_at is null
      from public.interrupts where run_id = '00000000-0000-0000-0000-000000000003'$$,
  $$values ('stage_x'::text, 'business'::text, 'Q?'::text, '["continue"]'::jsonb, true)$$,
  'open_interrupt inserted the question with the run role as target_role');
select results_eq(
  $$select status::text, current_stage, resume_state ->> 'nextStage'
      from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000003'$$,
  $$values ('awaiting_input'::text, 'stage_x'::text, 'reporter'::text)$$,
  'open_interrupt set awaiting_input, current_stage and resume_state');
select is(
  (select resume_state ->> 'pendingInterruptId' from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000003'),
  (select id::text from public.interrupts where run_id = '00000000-0000-0000-0000-000000000003'),
  'resume_state holds the pendingInterruptId of the new interrupt');
select ok(
  (select worker_id is null from public.worker_state where run_id = '00000000-0000-0000-0000-000000000003'),
  'open_interrupt cleared the worker id');

-- ===== D. Atomicity: forced failures change nothing (run 7) =====
insert into ids values ('a8',
  public.start_attempt('00000000-0000-0000-0000-000000000007', 'w1', 'stage_x', 1, 0, true));
-- null question violates NOT NULL after the attempt update: the whole call rolls back
select throws_ok(
  $$select public.open_interrupt('00000000-0000-0000-0000-000000000007', 'w1', (select v from ids where k = 'a8'),
      'stage_x', null, null, '{"nextStage":"reporter"}'::jsonb)$$,
  '23502', null, 'open_interrupt with a null question raises');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a8')),
          (select count(*)::int from public.interrupts where run_id = '00000000-0000-0000-0000-000000000007'),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select resume_state is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select worker_id from public.worker_state where run_id = '00000000-0000-0000-0000-000000000007')$$,
  $$values ('running'::text, 0, 'running'::text, true, 'w1'::text)$$,
  'the failed open_interrupt left attempt, interrupts, run and worker unchanged');
select throws_ok(
  $$select public.abandon_run('00000000-0000-0000-0000-000000000007', 'w1', gen_random_uuid(),
      '{"nextStage":"reporter"}'::jsonb)$$,
  'P0002', null, 'abandon_run with an unknown attempt raises');
select throws_ok(
  $$select public.finish_run('00000000-0000-0000-0000-000000000007', 'w1', (select v from ids where k = 'a8'),
      'bogus_status', null, 'failed', '{"code":"x"}'::jsonb, null)$$,
  '22023', null, 'finish_run with an invalid attempt status raises');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a8')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select resume_state is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select finished_at is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select failure_reason is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000007'),
          (select worker_id from public.worker_state where run_id = '00000000-0000-0000-0000-000000000007')$$,
  $$values ('running'::text, 'running'::text, true, true, true, 'w1'::text)$$,
  'the failed abandon_run and finish_run left every row unchanged');

-- ===== E. abandon_run (run 4) =====
insert into ids values ('a9',
  public.start_attempt('00000000-0000-0000-0000-000000000004', 'w1', 'stage_y', 1, 0, true));
select is(
  public.abandon_run('00000000-0000-0000-0000-000000000004', 'other', (select v from ids where k = 'a9'),
    '{"nextStage":"stage_y"}'::jsonb),
  false, 'abandon_run with a non-matching worker returns false');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a9')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000004')$$,
  $$values ('running'::text, 'running'::text)$$,
  'the refused abandon_run changed nothing');
select is(
  public.abandon_run('00000000-0000-0000-0000-000000000004', 'w1', (select v from ids where k = 'a9'),
    '{"nextStage":"stage_y"}'::jsonb),
  true, 'abandon_run with the matching worker returns true');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a9')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000004'),
          (select current_stage from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000004'),
          (select resume_state ->> 'nextStage' from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000004'),
          (select worker_id is null from public.worker_state where run_id = '00000000-0000-0000-0000-000000000004')$$,
  $$values ('abandoned'::text, 'queued'::text, 'stage_y'::text, 'stage_y'::text, true)$$,
  'abandon_run ended the attempt abandoned, requeued the run and cleared the worker');

-- ===== F. finish_run (runs 5 and 6) =====
insert into ids values ('a10',
  public.start_attempt('00000000-0000-0000-0000-000000000005', 'w1', 'stage_z', 1, 0, true));
select is(
  public.finish_run('00000000-0000-0000-0000-000000000005', 'other', (select v from ids where k = 'a10'),
    'failed', 'err', 'failed', '{"code":"x"}'::jsonb, null),
  false, 'finish_run with a non-matching worker returns false');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a10')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000005')$$,
  $$values ('running'::text, 'running'::text)$$,
  'the refused finish_run changed nothing');
select is(
  public.finish_run('00000000-0000-0000-0000-000000000005', 'w1', (select v from ids where k = 'a10'),
    'failed', 'err', 'failed', '{"code":"x"}'::jsonb, null),
  true, 'finish_run failed with the matching worker returns true');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a10')),
          (select error_message from public.stage_results where id = (select v from ids where k = 'a10')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000005'),
          (select finished_at is not null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000005'),
          (select failure_reason ->> 'code' from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000005'),
          (select early_end_outcome is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000005'),
          (select worker_id is null from public.worker_state where run_id = '00000000-0000-0000-0000-000000000005')$$,
  $$values ('failed'::text, 'err'::text, 'failed'::text, true, 'x'::text, true, true)$$,
  'finish_run wrote attempt, terminal status, failure_reason and cleared the worker');

insert into ids values ('a11',
  public.start_attempt('00000000-0000-0000-0000-000000000006', 'w1', 'stage_z', 1, 0, true));
select is(
  public.finish_run('00000000-0000-0000-0000-000000000006', 'w1', (select v from ids where k = 'a11'),
    'ended_early', null, 'succeeded', null, '{"code":"early"}'::jsonb),
  true, 'finish_run with an early end outcome returns true');
select results_eq(
  $$select (select status from public.stage_results where id = (select v from ids where k = 'a11')),
          (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000006'),
          (select early_end_outcome ->> 'code' from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000006'),
          (select failure_reason is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000006'),
          (select worker_id is null from public.worker_state where run_id = '00000000-0000-0000-0000-000000000006')$$,
  $$values ('ended_early'::text, 'succeeded'::text, 'early'::text, true, true)$$,
  'finish_run wrote ended_early, early_end_outcome and cleared the worker');

-- ===== G. append_config_snapshot (run 8) =====
select is(
  public.append_config_snapshot('00000000-0000-0000-0000-000000000008', 'other', '{"h":"e1"}'::jsonb, '[{"k":"v1"}]'::jsonb),
  false, 'append_config_snapshot with a non-matching worker returns false');
select ok((select config_snapshot is null from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000008'),
  'the refused append wrote nothing');
select is(
  public.append_config_snapshot('00000000-0000-0000-0000-000000000008', 'w1', '{"h":"e1"}'::jsonb, '[{"k":"v1"}]'::jsonb),
  true, 'the first append returns true');
select is(
  public.append_config_snapshot('00000000-0000-0000-0000-000000000008', 'w1', '{"h":"e2"}'::jsonb, '[{"k":"v2"},{"k":"v3"}]'::jsonb),
  true, 'the second append returns true');
select is(
  (select config_snapshot from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000008'),
  '{"entries":[{"h":"e1"},{"h":"e2"}],"values":[{"k":"v1"},{"k":"v2"},{"k":"v3"}]}'::jsonb,
  'earlier entries are unchanged and new entries are appended in order');

reset role;
select * from finish();
rollback;
