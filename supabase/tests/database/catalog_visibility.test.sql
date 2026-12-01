-- Task 10.10 / Req 16.13, 16.13a-16.13c: the catalog lists published research and
-- external scales only, with catalog tokens only; anon has no direct column access.
begin;
select plan(16);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

-- Creator B owns the app_built scales. External scale has no creator.
insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
select v.id::uuid, v.name, 'synthetic construct', 'app_built', v.status::public.scale_status,
       '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]',
       '[{"name":"d1"}]',
       '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
       'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', v.role::public.creator_role, v.policy::public.data_policy
  from (values
    ('10000000-0000-0000-0000-000000000001', 'Synthetic research zorblax', 'published', 'scientist', 'research'),
    ('10000000-0000-0000-0000-000000000002', 'Synthetic private',          'published', 'business',  'private'),
    ('10000000-0000-0000-0000-000000000003', 'Synthetic draft',            'draft',     'scientist', 'research'),
    ('10000000-0000-0000-0000-000000000004', 'Synthetic archived',         'archived',  'scientist', 'research')
  ) as v(id, name, status, role, policy);

insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
values
  ('10000000-0000-0000-0000-000000000005', 'Synthetic external', 'synthetic construct', 'external', 'published', 'open',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}');

-- Creator share link on the private scale
insert into public.share_links (scale_id, token)
values ('10000000-0000-0000-0000-000000000002', 'tok-private-share');

select is(
  (select count(*)::int from public.share_links where purpose = 'catalog'), 2,
  'the trigger created a catalog link for the research scale and for the external scale (none by hand)');

-- anon
set local role anon;

select set_eq(
  $$select id from public.catalog_list()$$,
  $$values ('10000000-0000-0000-0000-000000000001'::uuid), ('10000000-0000-0000-0000-000000000005'::uuid)$$,
  'anon: catalog_list returns the published research and external scales only');

select is((select count(*)::int from public.catalog_list() where catalog_link_token is null), 0,
  'anon: every returned scale has a catalog link token');

select set_eq(
  $$select id from public.catalog_list('zorblax')$$,
  $$values ('10000000-0000-0000-0000-000000000001'::uuid)$$,
  'anon: a search term narrows the list through the search vector');

select is_empty($$select * from public.catalog_scale('10000000-0000-0000-0000-000000000002')$$,
  'anon: catalog_scale returns nothing for a private scale');
select is((select count(*)::int from public.catalog_scale('10000000-0000-0000-0000-000000000001')), 1,
  'anon: catalog_scale returns a research scale');

select throws_ok($$select creator_id from public.scales$$, '42501', null,
  'anon: direct SELECT of scales.creator_id is denied');
select throws_ok($$select construct_framework from public.scales$$, '42501', null,
  'anon: direct SELECT of scales.construct_framework is denied');

reset role;

select is(
  (select count(*)::int
     from public.catalog_list() c
     join public.share_links l on l.token = c.catalog_link_token
    where l.purpose <> 'catalog'),
  0, 'no share-purpose token appears in the catalog result');
select is(
  (select count(*)::int
     from public.catalog_list() c
     where c.catalog_link_token = 'tok-private-share'),
  0, 'the Creator share token is not in the catalog result');

select is(
  (select count(*)::int
     from pg_catalog.pg_proc p, pg_catalog.unnest(p.proargnames) as a
    where p.proname in ('catalog_list', 'catalog_scale') and p.pronamespace = 'public'::regnamespace
      and a in ('creator_id', 'construct_framework', 'items', 'hide_results', 'data_policy')),
  0, 'catalog functions expose no creator id, construct framework or items');

-- Creator A (owns nothing here)
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select is((select count(*)::int from public.scales), 0,
  'Creator A: direct SELECT on scales returns no scale of Creator B and no external scale');
select set_eq(
  $$select id from public.catalog_list()$$,
  $$values ('10000000-0000-0000-0000-000000000001'::uuid), ('10000000-0000-0000-0000-000000000005'::uuid)$$,
  'Creator A: catalog_list returns the research scale and the external scale');
select is((select count(*)::int from public.share_links), 0, 'Creator A: sees no share link of another Creator');

reset role;

-- Creator B sees own scales (all statuses) directly, including the private one.
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.scales), 4,
  'Creator B: reads all own scales in every status, and not the external scale');
select is((select count(*)::int from public.scales where construct_framework is null and creator_id is not null), 4,
  'Creator B: can read every column of own scales (creator_id, construct_framework)');
reset role;

select * from finish();
rollback;
