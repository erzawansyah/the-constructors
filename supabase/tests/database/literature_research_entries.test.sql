-- literature-agent task 5.1 (SC-L1; Req 11.6, 15.6, 16.2): literature_research_entries.
-- All fixtures are synthetic (TEST ONLY) and rolled back.
begin;
select plan(37);

select has_table('public', 'literature_research_entries', 'literature_research_entries table exists');
select columns_are('public', 'literature_research_entries', array[
  'id', 'run_id', 'stage_result_id', 'seq', 'kind', 'subject', 'payload', 'created_at'
], 'literature_research_entries has exactly the 8 designed columns');
select has_index('public', 'literature_research_entries', 'literature_research_entries_run_seq',
  'unique (run_id, seq) index exists');
select has_index('public', 'literature_research_entries', 'literature_research_entries_one_draft',
  'one-draft partial unique index exists');
select has_index('public', 'literature_research_entries', 'literature_research_entries_one_subject',
  'one-subject partial unique index exists');
select is((select relrowsecurity from pg_class where oid = 'public.literature_research_entries'::regclass),
  true, 'RLS is enabled on literature_research_entries');
select policies_are('public', 'literature_research_entries',
  array['literature_research_entries_select_own_run'],
  'the only policy is literature_research_entries_select_own_run');

select is(has_table_privilege('anon', 'public.literature_research_entries', 'SELECT'), false,
  'anon has no SELECT privilege');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'SELECT'), true,
  'authenticated has SELECT privilege');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'INSERT'), false,
  'authenticated has no INSERT privilege');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'UPDATE'), false,
  'authenticated has no UPDATE privilege');
select is(has_table_privilege('authenticated', 'public.literature_research_entries', 'DELETE'), false,
  'authenticated has no DELETE privilege');
select is(has_table_privilege('service_role', 'public.literature_research_entries', 'INSERT'), true,
  'service_role has INSERT privilege');

-- Setup as the test superuser.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');
insert into public.stage_results (id, run_id, stage_name, status) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111',
   'TEST ONLY literature', 'running');

-- service_role inserts one row of each kind.
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select lives_ok(
  $$insert into public.literature_research_entries (run_id, stage_result_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 1,
            'draft_report', null, '{"_label":"TEST ONLY"}'::jsonb)$$,
  'service_role inserts the draft_report row');
select lives_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 2, 'tool_call', 'tc-1', '{"_label":"TEST ONLY"}'::jsonb)$$,
  'service_role inserts a tool_call row');
select lives_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 3, 'scale_match', 'sm-1', '{"_label":"TEST ONLY"}'::jsonb)$$,
  'service_role inserts a scale_match row');
select lives_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 4, 'key_decision_check', 'kd-1', '{"_label":"TEST ONLY"}'::jsonb)$$,
  'service_role inserts a key_decision_check row');
reset role;

-- Creator A
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.literature_research_entries), 4,
  'Creator A reads the rows of the owned run');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 50, 'tool_call', 'tc-a', '{}'::jsonb)$$,
  '42501', null, 'Creator A cannot insert');
select throws_ok(
  $$update public.literature_research_entries set subject = 'x'$$,
  '42501', null, 'Creator A cannot update');
select throws_ok(
  $$delete from public.literature_research_entries$$,
  '42501', null, 'Creator A cannot delete');
reset role;

-- Creator B
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.literature_research_entries), 0,
  'Creator B reads no row of Creator A''s run');
reset role;

-- anon
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select throws_ok(
  $$select count(*) from public.literature_research_entries$$,
  '42501', null, 'anon has no access');
reset role;

-- Constraints and indexes, as service_role.
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 5, 'draft_report', null, '{}'::jsonb)$$,
  '23505', null, 'a second draft_report for the run fails');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 6, 'tool_call', 'tc-1', '{}'::jsonb)$$,
  '23505', null, 'a duplicate (run_id, kind, subject) fails');
select lives_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 7, 'scale_match', 'tc-1', '{}'::jsonb)$$,
  'the same subject under another kind is accepted');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 2, 'tool_call', 'tc-2', '{}'::jsonb)$$,
  '23505', null, 'a duplicate (run_id, seq) fails');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 0, 'tool_call', 'tc-3', '{}'::jsonb)$$,
  '23514', null, 'seq 0 is rejected');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 8, 'not_a_kind', 'x', '{}'::jsonb)$$,
  '23514', null, 'a kind outside the set is rejected');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 9, 'tool_call', 'tc-4', '[]'::jsonb)$$,
  '23514', null, 'a non-object payload is rejected');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 10, 'tool_call', 'tc-5', null)$$,
  '23502', null, 'a null payload is rejected');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('11111111-1111-1111-1111-111111111111', 11, 'tool_call', null, '{}'::jsonb)$$,
  '23514', null, 'a tool_call without a subject is rejected');
select throws_ok(
  $$insert into public.literature_research_entries (run_id, seq, kind, subject, payload)
    values ('22222222-2222-2222-2222-222222222222', 1, 'draft_report', null, '{}'::jsonb)$$,
  '23503', null, 'a row for an unknown run is rejected');
reset role;

-- stage_result_id is set null when its stage result is deleted.
delete from public.stage_results where id = '33333333-3333-3333-3333-333333333333';
select is((select count(*)::int from public.literature_research_entries
            where seq = 1 and stage_result_id is null), 1,
  'deleting the stage result sets stage_result_id to null and keeps the row');

-- cascade
delete from public.pipeline_runs where id = '11111111-1111-1111-1111-111111111111';
select is((select count(*)::int from public.literature_research_entries
            where run_id = '11111111-1111-1111-1111-111111111111'), 0,
  'deleting the run removes its literature_research_entries rows');

-- No other table changed: authenticated still has no write privilege on the pipeline tables
-- and every policy on them is a SELECT policy (as in pipeline_rls.test.sql).
select is((select count(*)::int from information_schema.table_privileges
            where grantee = 'authenticated' and table_schema = 'public'
              and table_name in ('pipeline_runs', 'stage_results', 'agent_decisions', 'dropped_items',
                                 'interrupts', 'agent_calls', 'worker_state')
              and privilege_type in ('INSERT', 'UPDATE', 'DELETE')), 0,
  'authenticated has no write privilege on the existing pipeline tables');
select is((select count(*)::int from pg_policies
            where schemaname = 'public'
              and tablename in ('pipeline_runs', 'stage_results', 'agent_decisions', 'dropped_items',
                                'interrupts', 'agent_calls', 'worker_state')
              and cmd <> 'SELECT'), 0,
  'every policy on the existing pipeline tables is still a SELECT policy');

select * from finish();
rollback;
