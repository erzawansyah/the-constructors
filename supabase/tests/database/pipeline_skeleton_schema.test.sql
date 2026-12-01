-- pipeline-skeleton task 3.6 (Req 1.11, 6.15, 10.7, 16.5-16.8):
-- schema objects and privileges added by the pipeline_skeleton migration.
-- All fixtures are synthetic (TEST ONLY) and rolled back.
begin;
select plan(44);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input');
insert into public.interrupts (id, run_id, stage, target_role, question) values
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'synthetic_stage', 'scientist', 'synthetic question?');

-- ---------------------------------------------------------------------------
-- New columns: types, defaults, not null (9)
-- ---------------------------------------------------------------------------
select col_type_is('public', 'pipeline_runs', 'request_text', 'text', 'pipeline_runs.request_text is text');
select col_type_is('public', 'pipeline_runs', 'early_end_outcome', 'jsonb', 'pipeline_runs.early_end_outcome is jsonb');
select col_type_is('public', 'pipeline_runs', 'failure_reason', 'jsonb', 'pipeline_runs.failure_reason is jsonb');
select col_type_is('public', 'stage_results', 'is_stub', 'boolean', 'stage_results.is_stub is boolean');
select col_type_is('public', 'stage_results', 'loop_round', 'integer', 'stage_results.loop_round is integer');
select col_default_is('public', 'stage_results', 'is_stub', 'false', 'is_stub defaults to false');
select col_default_is('public', 'stage_results', 'loop_round', '0', 'loop_round defaults to 0');
select col_not_null('public', 'stage_results', 'is_stub', 'is_stub is not null');
select col_not_null('public', 'stage_results', 'loop_round', 'loop_round is not null');

-- ---------------------------------------------------------------------------
-- CHECK constraints (10)
-- ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.stage_results (run_id, stage_name, status, loop_round)
    values ('11111111-1111-1111-1111-111111111111', 'neg_round', 'running', -1)$$,
  '23514', null, 'loop_round rejects a negative value');
select throws_ok(
  $$insert into public.stage_results (run_id, stage_name, status)
    values ('11111111-1111-1111-1111-111111111111', 'bad_status', 'not_a_status')$$,
  '23514', null, 'stage_results_status_check rejects a status outside the set');

select lives_ok(format(
  $f$insert into public.stage_results (run_id, stage_name, status)
     values ('11111111-1111-1111-1111-111111111111', %L, %L)$f$, 'stage_' || s, s),
  'stage_results accepts status ' || s)
from unnest(array['running', 'succeeded', 'failed', 'asked',
                  'ended_early', 'looped_back', 'abandoned', 'cancelled']) as s;

-- ---------------------------------------------------------------------------
-- worker_state: RLS on, no access for authenticated or anon, writable by service_role (13)
-- ---------------------------------------------------------------------------
select is((select relrowsecurity from pg_class where oid = 'public.worker_state'::regclass),
  true, 'worker_state has RLS enabled');

set local role authenticated;
select throws_ok($$select * from public.worker_state$$, '42501', null, 'authenticated cannot select worker_state');
select throws_ok(
  $$insert into public.worker_state (run_id) values ('11111111-1111-1111-1111-111111111111')$$,
  '42501', null, 'authenticated cannot insert worker_state');
select throws_ok($$update public.worker_state set worker_id = 'x'$$, '42501', null, 'authenticated cannot update worker_state');
select throws_ok($$delete from public.worker_state$$, '42501', null, 'authenticated cannot delete worker_state');
reset role;

set local role anon;
select throws_ok($$select * from public.worker_state$$, '42501', null, 'anon cannot select worker_state');
select throws_ok(
  $$insert into public.worker_state (run_id) values ('11111111-1111-1111-1111-111111111111')$$,
  '42501', null, 'anon cannot insert worker_state');
select throws_ok($$update public.worker_state set worker_id = 'x'$$, '42501', null, 'anon cannot update worker_state');
select throws_ok($$delete from public.worker_state$$, '42501', null, 'anon cannot delete worker_state');
reset role;

set local role service_role;
select lives_ok(
  $$insert into public.worker_state (run_id, worker_id) values ('11111111-1111-1111-1111-111111111111', 'w1')$$,
  'service_role inserts worker_state');
select is((select worker_id from public.worker_state where run_id = '11111111-1111-1111-1111-111111111111'),
  'w1', 'service_role reads worker_state');
select lives_ok(
  $$update public.worker_state set worker_id = 'w2' where run_id = '11111111-1111-1111-1111-111111111111'$$,
  'service_role updates worker_state');
select lives_ok(
  $$delete from public.worker_state where run_id = '11111111-1111-1111-1111-111111111111'$$,
  'service_role deletes worker_state');
reset role;

-- ---------------------------------------------------------------------------
-- Creators cannot write pipeline_runs directly; interrupts privileges (9)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$insert into public.pipeline_runs (creator_id, creator_role)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist')$$,
  '42501', null, 'Creator A cannot insert pipeline_runs directly');
select throws_ok(
  $$update public.pipeline_runs set status = 'queued' where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'Creator A cannot update pipeline_runs directly');
select throws_ok(
  $$update public.interrupts set answer = '{"choice":"x"}', answered_at = now()
     where id = '22222222-2222-2222-2222-222222222222'$$,
  '42501', null, 'Creator A has no UPDATE on interrupts');
select is((select count(*)::int from public.interrupts), 1, 'Creator A still reads own interrupts');
reset role;

select is(has_column_privilege('authenticated', 'public.interrupts', 'answer', 'UPDATE'),
  false, 'authenticated has no UPDATE on interrupts.answer');
select is(has_column_privilege('authenticated', 'public.interrupts', 'answered_at', 'UPDATE'),
  false, 'authenticated has no UPDATE on interrupts.answered_at');
select is((select count(*)::int from pg_policies
           where schemaname = 'public' and tablename = 'interrupts'
             and policyname = 'interrupts_answer_own_run'),
  0, 'policy interrupts_answer_own_run no longer exists');
select is((select count(*)::int from pg_policies
           where schemaname = 'public' and tablename = 'interrupts'
             and policyname = 'interrupts_select_own_run'),
  1, 'policy interrupts_select_own_run still exists');
select is(has_table_privilege('anon', 'public.interrupts', 'SELECT'),
  false, 'anon has no SELECT on interrupts');

-- ---------------------------------------------------------------------------
-- Transition trigger function: invoker, empty search_path (3)
-- ---------------------------------------------------------------------------
select is((select prosecdef from pg_proc
           where proname = 'enforce_pipeline_run_transition'
             and pronamespace = 'public'::regnamespace),
  false, 'transition trigger function is not SECURITY DEFINER');
select is((select coalesce(proconfig::text[] @> array['search_path=""'], false) from pg_proc
           where proname = 'enforce_pipeline_run_transition'
             and pronamespace = 'public'::regnamespace),
  true, 'transition trigger function sets an empty search_path');
select is((select count(*)::int from pg_trigger
           where tgrelid = 'public.pipeline_runs'::regclass
             and tgname = 'pipeline_runs_status_transition' and not tgisinternal),
  1, 'pipeline_runs has the status transition trigger');

select * from finish();
rollback;
