-- Task 10.12 / Req 16.14g-16.14i, 6.1l: respondents start catalog scales through the
-- catalog link; the trigger creates the link at publish and at seed.
begin;
select plan(19);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- published external scale (open license, items): link created by the trigger
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic external', 'synthetic construct', 'external', 'published', 'open',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}');

-- published app_built research scale
insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('22222222-2222-2222-2222-222222222222', 'Synthetic app built', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

select is((select count(*)::int from public.share_links
            where scale_id = '11111111-1111-1111-1111-111111111111' and purpose = 'catalog'), 1,
  'external scale: catalog link created by the trigger');
select is((select count(*)::int from public.share_links
            where scale_id = '22222222-2222-2222-2222-222222222222' and purpose = 'catalog'), 1,
  'app_built scale: catalog link created by the trigger');

-- external scale through the catalog link, as anon
select set_config('t.tok', (select token from public.share_links
  where scale_id = '11111111-1111-1111-1111-111111111111' and purpose = 'catalog'), true);
set local role anon;
select is((select count(*)::int from public.resolve_share_link(current_setting('t.tok'))), 1,
  'external: resolve_share_link works with the catalog token');
select is((select dimension_names from public.resolve_share_link(current_setting('t.tok'))), '["d1"]'::jsonb,
  'external: resolve returns the respondent columns');
select lives_ok($$select public.submit_response(current_setting('t.tok'), '{"i1":2,"i2":4}')$$,
  'external: submit through the catalog link succeeds');
reset role;
select is((select data_policy::text from public.human_responses
            where scale_id = '11111111-1111-1111-1111-111111111111'), 'research',
  'external: stored data_policy is research');
select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 1,
  'external: response_count +1');
select is((select use_count from public.share_links
            where scale_id = '11111111-1111-1111-1111-111111111111' and purpose = 'catalog'), 1,
  'external: catalog link use_count +1');

-- app_built scale through the catalog link
select set_config('t.tok', (select token from public.share_links
  where scale_id = '22222222-2222-2222-2222-222222222222' and purpose = 'catalog'), true);
set local role anon;
select is((select count(*)::int from public.resolve_share_link(current_setting('t.tok'))), 1,
  'app_built: resolve_share_link works with the catalog token');
select lives_ok($$select public.submit_response(current_setting('t.tok'), '{"i1":1,"i2":5}')$$,
  'app_built: submit through the catalog link succeeds');
reset role;
select is((select data_policy::text from public.human_responses
            where scale_id = '22222222-2222-2222-2222-222222222222'), 'research',
  'app_built: stored data_policy is research');
select is((select response_count from public.scales where id = '22222222-2222-2222-2222-222222222222'), 1,
  'app_built: response_count +1');
select is((select use_count from public.share_links
            where scale_id = '22222222-2222-2222-2222-222222222222' and purpose = 'catalog'), 1,
  'app_built: catalog link use_count +1');

-- Creator A publishes an owned draft through the authenticated role
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                               creator_id, creator_role, data_policy)
    values ('33333333-3333-3333-3333-333333333333', 'Synthetic owned draft', 'synthetic construct', 'app_built', 'draft',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
            '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research')$$,
  'Creator A inserts an owned research draft');
select is((select count(*)::int from public.share_links where scale_id = '33333333-3333-3333-3333-333333333333'), 0,
  'a draft has no link');
select lives_ok(
  $$update public.scales set status = 'published' where id = '33333333-3333-3333-3333-333333333333'$$,
  'Creator A publishes the draft');
reset role;
select is((select count(*)::int from public.share_links
            where scale_id = '33333333-3333-3333-3333-333333333333' and purpose = 'catalog'), 1,
  'publish by a Creator: exactly one catalog link');

-- a second update of the published scale does not add a link
update public.scales set name = 'Synthetic owned draft renamed' where id = '33333333-3333-3333-3333-333333333333';
select is((select count(*)::int from public.share_links
            where scale_id = '33333333-3333-3333-3333-333333333333' and purpose = 'catalog'), 1,
  'a later update keeps exactly one catalog link');

-- a published scale without items has no link
insert into public.scales (name, construct_name, source_type, status, license_status)
values ('Synthetic no items', 'synthetic construct', 'external', 'published', 'unknown');
select is((select count(*)::int from public.share_links where purpose = 'catalog'), 3,
  'an external scale without items gets no catalog link');

select * from finish();
rollback;
