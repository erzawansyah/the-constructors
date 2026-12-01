-- Task 10.18 / Req 16.19, 16.19a-16.19i: external scale rules.
begin;
select plan(28);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

set local role service_role;

-- license and items
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, license_status, items, dimensions)
    values ('Synthetic closed', 'synthetic construct', 'external', 'closed',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_items_need_open_license"',
  'external with a closed license rejects non-empty items');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, items, dimensions)
    values ('Synthetic default license', 'synthetic construct', 'external',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_items_need_open_license"',
  'external without a license value (stored as unknown) rejects non-empty items');
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type)
    values ('e0000000-0000-0000-0000-000000000001', 'Synthetic ext 1', 'synthetic construct', 'external')$$,
  'external without a license_status or data_policy is accepted');
select is((select license_status::text from public.scales where id = 'e0000000-0000-0000-0000-000000000001'), 'unknown',
  'license_status defaults to unknown');
select is((select data_policy::text from public.scales where id = 'e0000000-0000-0000-0000-000000000001'), 'research',
  'an insert without data_policy stores research');

select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, data_policy)
    values ('e0000000-0000-0000-0000-000000000002', 'Synthetic ext 2', 'synthetic construct', 'external', null)$$,
  'external with an explicit null data_policy is accepted');
select is((select data_policy::text from public.scales where id = 'e0000000-0000-0000-0000-000000000002'), 'research',
  'an explicit null data_policy is stored as research');

-- policy
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, data_policy)
    values ('Synthetic ext private', 'synthetic construct', 'external', 'private')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_policy_research"',
  'INSERT external with data_policy private is rejected');
select throws_ok(
  $$update public.scales set data_policy = 'private' where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_policy_research"',
  'UPDATE external to private is rejected');
select throws_ok(
  $$update public.scales set data_policy = null where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_policy_research"',
  'UPDATE external to a null data_policy is rejected');

-- nullity of creator, role and tier
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id)
    values ('Synthetic ext creator', 'synthetic construct', 'external', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'INSERT external with a creator_id is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_role)
    values ('Synthetic ext role', 'synthetic construct', 'external', 'scientist')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'INSERT external with a creator_role is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, validity_tier)
    values ('Synthetic ext tier', 'synthetic construct', 'external', 2)$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'INSERT external with a validity_tier is rejected');
select throws_ok(
  $$update public.scales set creator_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'UPDATE external to a creator_id is rejected');
select throws_ok(
  $$update public.scales set creator_role = 'business' where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'UPDATE external to a creator_role is rejected');
select throws_ok(
  $$update public.scales set validity_tier = 1 where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'UPDATE external to a validity_tier is rejected');

-- source_type is immutable, also for service_role
insert into public.scales (id, name, construct_name, source_type)
values ('a0000000-0000-0000-0000-000000000001', 'Synthetic app built', 'synthetic construct', 'app_built');
select throws_ok(
  $$update public.scales set source_type = 'external' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '23514', 'scales.source_type cannot be changed after insert', 'service_role cannot change app_built to external');
select throws_ok(
  $$update public.scales set source_type = 'app_built' where id = 'e0000000-0000-0000-0000-000000000001'$$,
  '23514', 'scales.source_type cannot be changed after insert', 'service_role cannot change external to app_built');

-- published open external: answered by anon, stored as research
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
values
  ('e0000000-0000-0000-0000-000000000003', 'Synthetic ext open', 'synthetic construct', 'external', 'published', 'open',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}');
reset role;

select set_config('t.tok', (select token from public.share_links
  where scale_id = 'e0000000-0000-0000-0000-000000000003' and purpose = 'catalog'), true);
set local role anon;
select lives_ok($$select public.submit_response(current_setting('t.tok'), '{"i1":4}')$$,
  'anon submits to a published open external scale');
reset role;
select is((select data_policy::text from public.human_responses
            where scale_id = 'e0000000-0000-0000-0000-000000000003'), 'research',
  'the stored human_response has data_policy research');

-- Creator A
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select is_empty($$select * from public.human_responses$$, 'Creator A reads no human_response of an external scale');
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, creator_id)
    values ('a0000000-0000-0000-0000-000000000002', 'Synthetic A draft', 'synthetic construct', 'app_built',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  'Creator A inserts an app_built draft without a data_policy');
select is((select data_policy::text from public.scales where id = 'a0000000-0000-0000-0000-000000000002'), null,
  'the app_built data_policy is stored as null');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id)
    values ('Synthetic A external', 'synthetic construct', 'external', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_external_nullity"',
  'Creator A cannot insert an external scale (a creator_id is not allowed on it)');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type)
    values ('Synthetic A external 2', 'synthetic construct', 'external')$$,
  '42501', null, 'Creator A cannot insert an external scale without a creator_id either (RLS)');
select throws_ok(
  $$update public.scales set source_type = 'external' where id = 'a0000000-0000-0000-0000-000000000002'$$,
  '42501', null, 'Creator A cannot update source_type');
select is_empty($$select * from public.scales where source_type = 'external'$$,
  'Creator A reads no external scale directly');
reset role;

-- a closed-license external stored with citation fields only
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, license_status, citation, verification_note)
    values ('Synthetic closed ext', 'synthetic construct', 'external', 'closed', 'TEST ONLY citation', 'TEST ONLY note')$$,
  'a closed external scale is stored with citation fields and no items');

select * from finish();
rollback;
