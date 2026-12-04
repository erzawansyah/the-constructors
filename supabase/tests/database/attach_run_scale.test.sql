-- report-and-review task 4.2 (SC-REP1; FR-REP-17 to FR-REP-22):
-- attach_run_scale and the partial unique index scales_app_built_run_unique.
-- Synthetic fixtures, TEST ONLY values, rolled back.
begin;
select plan(22);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- TEST ONLY: run 1 is a business run (role comes from the run, not the caller).
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'running'),
  ('00000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');

-- Definer, fixed search_path, grants.
select ok((select prosecdef from pg_proc
            where oid = 'public.attach_run_scale(uuid, jsonb, integer)'::regprocedure),
  'attach_run_scale is SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
            where oid = 'public.attach_run_scale(uuid, jsonb, integer)'::regprocedure),
  'attach_run_scale has an empty search_path');
select is(has_function_privilege('service_role', 'public.attach_run_scale(uuid, jsonb, integer)', 'EXECUTE'),
  true, 'service_role can execute attach_run_scale');
select is(has_function_privilege('anon', 'public.attach_run_scale(uuid, jsonb, integer)', 'EXECUTE'),
  false, 'anon cannot execute attach_run_scale');
select is(has_function_privilege('authenticated', 'public.attach_run_scale(uuid, jsonb, integer)', 'EXECUTE'),
  false, 'authenticated cannot execute attach_run_scale');

set local role service_role;

-- TEST ONLY scale JSON builders: one valid scale, one with a reverse-keyed item, one with a bad dimension.
create temp table ids (k text primary key, v uuid);
grant all on ids to service_role;

insert into ids values ('first', public.attach_run_scale(
  '00000000-0000-0000-0000-000000000001',
  '{"name":"TEST ONLY scale","construct_name":"TEST ONLY construct",
    "items":[{"id":"it-1","text":"TEST ONLY item","dimension":"TEST ONLY Alpha","reverse_keyed":false,"origin":"ai_initial","indicator_id":"d1.i1"}],
    "dimensions":[{"name":"TEST ONLY Alpha","definition":"TEST ONLY","indicators":[]}],
    "response_format":{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY a"},{"value":2,"label":"TEST ONLY b"}]},
    "construct_framework":{"note":"TEST ONLY"}}'::jsonb,
  2));

select ok((select v from ids where k = 'first') is not null, 'first call returns an id');
select is((select count(*)::int from public.scales
            where pipeline_run_id = '00000000-0000-0000-0000-000000000001'
              and source_type = 'app_built' and status = 'draft'),
  1, 'one app_built draft scale exists for the run');
select is((select validity_tier from public.scales where id = (select v from ids where k = 'first')),
  2, 'validity_tier equals the argument');
select ok((select data_policy is null and status = 'draft' and hide_results = false
             from public.scales where id = (select v from ids where k = 'first')),
  'data_policy is null, status draft, hide_results false');
select ok((select creator_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and creator_role = 'business'
             from public.scales where id = (select v from ids where k = 'first')),
  'creator and role come from the run');
select is((select scale_id from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000001'),
  (select v from ids where k = 'first'), 'pipeline_runs.scale_id equals the new id');

select is(public.attach_run_scale(
  '00000000-0000-0000-0000-000000000001', '{"name":"TEST ONLY other"}'::jsonb, 1),
  (select v from ids where k = 'first'), 'a second call returns the same id');
select is((select count(*)::int from public.scales
            where pipeline_run_id = '00000000-0000-0000-0000-000000000001' and source_type = 'app_built'),
  1, 'a second call leaves one scale row');

select throws_ok(
  $$select public.attach_run_scale('00000000-0000-0000-0000-000000000002', '{"name":"TEST ONLY"}'::jsonb, 4)$$,
  '23514', 'attach_run_scale: tier 4 is above the human gate', 'tier 4 is refused');
select throws_ok(
  $$select public.attach_run_scale('99999999-9999-9999-9999-999999999999', '{"name":"TEST ONLY"}'::jsonb, 1)$$,
  'P0002', 'attach_run_scale: run not found', 'an unknown run is refused');
select throws_ok(
  $$select public.attach_run_scale('00000000-0000-0000-0000-000000000002', null, 1)$$,
  '22004', 'attach_run_scale: every argument is required', 'a null argument is refused');

-- A rejected insert aborts the call and leaves scale_id null.
select throws_ok(
  $$select public.attach_run_scale('00000000-0000-0000-0000-000000000003',
    '{"name":"TEST ONLY","construct_name":"TEST ONLY",
      "items":[{"id":"it-1","text":"TEST ONLY","dimension":"TEST ONLY Alpha","reverse_keyed":true}],
      "dimensions":[{"name":"TEST ONLY Alpha"}],
      "response_format":{"min_option":1,"max_option":2,"options":[{"value":1,"label":"a"},{"value":2,"label":"b"}]}}'::jsonb, 1)$$,
  null, null, 'a reverse-keyed item is refused');
select is((select scale_id from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000003'),
  null, 'the refused call left scale_id null');
select throws_ok(
  $$select public.attach_run_scale('00000000-0000-0000-0000-000000000004',
    '{"name":"TEST ONLY","construct_name":"TEST ONLY",
      "items":[{"id":"it-1","text":"TEST ONLY","dimension":"TEST ONLY Missing","reverse_keyed":false}],
      "dimensions":[{"name":"TEST ONLY Alpha"}],
      "response_format":{"min_option":1,"max_option":2,"options":[{"value":1,"label":"a"},{"value":2,"label":"b"}]}}'::jsonb, 1)$$,
  null, null, 'an item whose dimension is not a dimension name is refused');
select is((select scale_id from public.pipeline_runs where id = '00000000-0000-0000-0000-000000000004'),
  null, 'the second refused call left scale_id null');

-- The partial unique index.
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, creator_role, pipeline_run_id)
    values ('TEST ONLY dup', 'TEST ONLY', 'app_built', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business',
            '00000000-0000-0000-0000-000000000001')$$,
  '23505', 'duplicate key value violates unique constraint "scales_app_built_run_unique"',
  'a second app-built scale for one run is rejected');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, pipeline_run_id)
    values ('TEST ONLY external', 'TEST ONLY', 'external', '00000000-0000-0000-0000-000000000001')$$,
  'an external scale with the same pipeline_run_id is allowed');

select * from finish();
rollback;
