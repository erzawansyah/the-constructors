-- literature-agent task 5.2 (SC-L2; Req 7.5, 9.1, 9.3-9.7, 15.6, 16.2):
-- scales_external_doi_normalized, scales_external_doi_unique, upsert_external_scale.
-- All DOIs below are fake (TEST ONLY) and everything is rolled back.
begin;
select plan(39);

select has_index('public', 'scales', 'scales_external_doi_unique', 'partial unique index on external DOIs exists');
select is((select count(*)::int from pg_constraint
            where conrelid = 'public.scales'::regclass and conname = 'scales_external_doi_normalized'),
  1, 'CHECK scales_external_doi_normalized exists');

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');

set local role service_role;

-- the CHECK
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY upper', 'TEST ONLY construct', 'external', '10.0000/TEST-ONLY-Upper')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_doi_normalized"',
  'CHECK rejects an external DOI with upper case');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY prefix', 'TEST ONLY construct', 'external', 'https://doi.org/10.0000/test-only-prefix')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_doi_normalized"',
  'CHECK rejects an external DOI with a resolver prefix');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY space', 'TEST ONLY construct', 'external', ' 10.0000/test-only-space ')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_doi_normalized"',
  'CHECK rejects an external DOI with surrounding space');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY lower', 'TEST ONLY construct', 'external', '10.0000/test-only-lower')$$,
  'CHECK accepts a normalized external DOI');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY no doi', 'TEST ONLY construct', 'external', null)$$,
  'CHECK accepts an external scale without a DOI');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY app 1', 'TEST ONLY construct', 'app_built', ' 10.0000/TEST-ONLY-App ')$$,
  'CHECK leaves an app-built row with an unnormalized DOI unaffected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY dup', 'TEST ONLY construct', 'external', '10.0000/test-only-lower')$$,
  '23505', 'duplicate key value violates unique constraint "scales_external_doi_unique"',
  'a second external scale with the same DOI is refused');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, doi)
    values ('TEST ONLY app 2', 'TEST ONLY construct', 'app_built', ' 10.0000/TEST-ONLY-App ')$$,
  'the unique index does not apply to app-built rows');

-- upsert_external_scale: first call
select lives_ok(
  $$select set_config('t.id', public.upsert_external_scale(
      '11111111-1111-1111-1111-111111111111', 'TEST ONLY scale', 'TEST ONLY construct',
      'TEST ONLY citation', '10.0000/test-only-upsert', '2026-01-02 03:04:05.678+00')::text, true)$$,
  'upsert_external_scale inserts a new external scale');
select is((select source_type::text || '/' || status::text from public.scales where id = current_setting('t.id')::uuid),
  'external/draft', 'the row is an external draft');
select is((select items from public.scales where id = current_setting('t.id')::uuid),
  '[]'::jsonb, 'items is an empty array');
select is((select license_status::text from public.scales where id = current_setting('t.id')::uuid),
  'unknown', 'license_status is unknown');
select is((select data_policy::text from public.scales where id = current_setting('t.id')::uuid),
  'research', 'data_policy is research');
select ok((select creator_id is null and creator_role is null and validity_tier is null
             from public.scales where id = current_setting('t.id')::uuid),
  'creator_id, creator_role and validity_tier are null');
select is((select pipeline_run_id from public.scales where id = current_setting('t.id')::uuid),
  '11111111-1111-1111-1111-111111111111'::uuid, 'pipeline_run_id is the run id');
select is((select name || '|' || construct_name || '|' || citation || '|' || doi
             from public.scales where id = current_setting('t.id')::uuid),
  'TEST ONLY scale|TEST ONLY construct|TEST ONLY citation|10.0000/test-only-upsert',
  'name, construct name, citation and DOI are stored as given');
select is((select array_agg(k order by k) from public.scales s,
            jsonb_object_keys(s.verification_note::jsonb) k where s.id = current_setting('t.id')::uuid),
  array['doi', 'kind', 'run_id', 'source', 'verified_at'],
  'verification_note parses as a JSON object with exactly the five keys');
select is((select verification_note::jsonb from public.scales where id = current_setting('t.id')::uuid),
  jsonb_build_object('kind', 'doi_verification', 'source', 'crossref', 'doi', '10.0000/test-only-upsert',
    'verified_at', '2026-01-02T03:04:05.678Z', 'run_id', '11111111-1111-1111-1111-111111111111'),
  'verification_note holds the expected values');

-- second call with the same DOI: same id, no column changes
select set_config('t.before',
  (select to_jsonb(s)::text from public.scales s where id = current_setting('t.id')::uuid), true);
select is(
  public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'TEST ONLY other name',
    'TEST ONLY other construct', 'TEST ONLY other citation', '10.0000/test-only-upsert',
    '2027-05-06 07:08:09+00'),
  current_setting('t.id')::uuid, 'a second call with the same DOI returns the same id');
select is(
  (select to_jsonb(s)::text from public.scales s where id = current_setting('t.id')::uuid),
  current_setting('t.before'), 'the second call changes no column');
select is((select count(*)::int from public.scales where doi = '10.0000/test-only-upsert'),
  1, 'one row holds the DOI');

-- null guard
select throws_ok(
  $$select public.upsert_external_scale(null, 'n', 'c', 'TEST ONLY', '10.0000/test-only-n1', now())$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_run_id raises 22004');
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', null, 'c', 'TEST ONLY', '10.0000/test-only-n2', now())$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_name raises 22004');
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', null, 'TEST ONLY', '10.0000/test-only-n3', now())$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_construct_name raises 22004');
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', 'c', null, '10.0000/test-only-n4', now())$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_citation raises 22004');
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', 'c', 'TEST ONLY', null, now())$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_doi raises 22004');
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', 'c', 'TEST ONLY', '10.0000/test-only-n6', null)$$,
  '22004', 'upsert_external_scale: every parameter is required', 'null p_verified_at raises 22004');

-- privileges
select is(has_function_privilege('service_role',
  'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)', 'EXECUTE'),
  true, 'service_role can execute upsert_external_scale');
select is(has_function_privilege('anon',
  'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)', 'EXECUTE'),
  false, 'anon cannot execute upsert_external_scale');
select is(has_function_privilege('authenticated',
  'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)', 'EXECUTE'),
  false, 'authenticated cannot execute upsert_external_scale');
select is(has_function_privilege('public',
  'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)', 'EXECUTE'),
  false, 'public cannot execute upsert_external_scale');

reset role;
set local role anon;
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', 'c', 'TEST ONLY', '10.0000/test-only-anon', now())$$,
  '42501', null, 'anon call is refused');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.upsert_external_scale('11111111-1111-1111-1111-111111111111', 'n', 'c', 'TEST ONLY', '10.0000/test-only-auth', now())$$,
  '42501', null, 'authenticated call is refused');
reset role;

-- security attributes and unchanged column list
select ok((select prosecdef from pg_proc
            where oid = 'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)'::regprocedure),
  'upsert_external_scale is SECURITY DEFINER');
select ok((select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
            where oid = 'public.upsert_external_scale(uuid, text, text, text, text, timestamptz)'::regprocedure),
  'upsert_external_scale has an empty search_path');
select columns_are('public', 'scales', array[
  'id', 'created_at', 'updated_at', 'name', 'construct_name', 'source_type', 'status', 'items', 'dimensions',
  'response_format', 'construct_framework', 'creator_id', 'creator_role', 'data_policy', 'hide_results',
  'validity_tier', 'response_count', 'citation', 'doi', 'verification_note', 'license_status',
  'pipeline_run_id', 'search_vector'
], 'public.scales has the same columns as before');

-- the draft row is not catalog-visible
set local role anon;
select is((select count(*)::int from public.catalog_list() where id = current_setting('t.id')::uuid),
  0, 'the draft external scale is not returned by catalog_list');
reset role;

select * from finish();
rollback;
