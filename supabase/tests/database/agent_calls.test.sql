-- agent-foundation task 6.2 / Req 14.10-14.12: agent_calls table, RLS and grants.
-- All fixtures are synthetic (TEST ONLY).
begin;
select plan(23);

select has_table('public', 'agent_calls', 'agent_calls table exists');
select columns_are('public', 'agent_calls', array[
  'id', 'run_id', 'stage_result_id', 'stage', 'judge_id', 'prompt_stage', 'prompt_version',
  'item_id', 'criterion_key', 'indicator', 'vendor', 'model_id', 'model_version', 'temperature',
  'generation_settings', 'token_usage', 'answer', 'fallback_used', 'latency_ms', 'error_message',
  'finished_at', 'created_at'
], 'agent_calls has exactly the 22 mapped columns');

select col_not_null('public', 'agent_calls', 'run_id', 'run_id is not null');
select col_not_null('public', 'agent_calls', 'stage', 'stage is not null');
select col_not_null('public', 'agent_calls', 'prompt_stage', 'prompt_stage is not null');
select col_not_null('public', 'agent_calls', 'prompt_version', 'prompt_version is not null');
select col_not_null('public', 'agent_calls', 'vendor', 'vendor is not null');
select col_not_null('public', 'agent_calls', 'model_id', 'model_id is not null');
select col_not_null('public', 'agent_calls', 'temperature', 'temperature is not null');
select col_not_null('public', 'agent_calls', 'generation_settings', 'generation_settings is not null');
select col_not_null('public', 'agent_calls', 'fallback_used', 'fallback_used is not null');
select col_not_null('public', 'agent_calls', 'latency_ms', 'latency_ms is not null');
select col_not_null('public', 'agent_calls', 'finished_at', 'finished_at is not null');

select has_index('public', 'agent_calls', 'agent_calls_run_id_idx', 'run_id', 'run_id index exists');

select is((select relrowsecurity from pg_class where oid = 'public.agent_calls'::regclass), true,
  'RLS is enabled on agent_calls');

-- Setup as the test superuser.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');

insert into public.agent_calls (run_id, stage, prompt_stage, prompt_version, vendor, model_id,
  temperature, generation_settings, fallback_used, latency_ms, finished_at) values
  ('11111111-1111-1111-1111-111111111111', 'TEST ONLY stage', 'TEST ONLY prompt stage',
   'TEST ONLY version', 'TEST ONLY vendor', 'TEST ONLY model', 0,
   '{"_label":"TEST ONLY"}'::jsonb, false, 0, now());

-- Creator A
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select is((select count(*)::int from public.agent_calls), 1, 'Creator A reads the row of the owned run');
select throws_ok(
  $$insert into public.agent_calls (run_id, stage, prompt_stage, prompt_version, vendor, model_id,
      temperature, generation_settings, fallback_used, latency_ms, finished_at)
    values ('11111111-1111-1111-1111-111111111111', 'TEST ONLY stage', 'TEST ONLY prompt stage',
      'TEST ONLY version', 'TEST ONLY vendor', 'TEST ONLY model', 0,
      '{"_label":"TEST ONLY"}'::jsonb, false, 0, now())$$,
  '42501', null, 'Creator A cannot insert');
select throws_ok(
  $$update public.agent_calls set error_message = 'x'$$,
  '42501', null, 'Creator A cannot update');
select throws_ok(
  $$delete from public.agent_calls$$,
  '42501', null, 'Creator A cannot delete');
reset role;

-- Creator B
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.agent_calls), 0, 'Creator B reads no row of Creator A''s run');
reset role;

-- anon
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select throws_ok(
  $$select count(*) from public.agent_calls$$,
  '42501', null, 'anon has no access');
reset role;

-- service_role
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select lives_ok(
  $$insert into public.agent_calls (run_id, stage, prompt_stage, prompt_version, vendor, model_id,
      temperature, generation_settings, fallback_used, latency_ms, finished_at)
    values ('11111111-1111-1111-1111-111111111111', 'TEST ONLY stage', 'TEST ONLY prompt stage',
      'TEST ONLY version', 'TEST ONLY vendor', 'TEST ONLY model', 0,
      '{"_label":"TEST ONLY"}'::jsonb, false, 0, now())$$,
  'service_role inserts a row');
reset role;

-- cascade
delete from public.pipeline_runs where id = '11111111-1111-1111-1111-111111111111';
select is((select count(*)::int from public.agent_calls
            where run_id = '11111111-1111-1111-1111-111111111111'), 0,
  'deleting the run removes its agent_calls rows');

select * from finish();
rollback;
