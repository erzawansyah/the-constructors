-- Task 10.11 / Req 16.14, 16.14a-16.14f: share link rules for Creators, the single
-- catalog link, its shape, and the data_policy freeze.
begin;
select plan(24);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- Creator A acts through the authenticated role.
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

-- private scale (business), draft
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                               creator_id, creator_role, data_policy)
    values ('11111111-1111-1111-1111-111111111111', 'Synthetic private', 'synthetic construct', 'app_built', 'draft',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
            '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private')$$,
  'Creator A inserts an owned private draft scale');

select lives_ok(
  $$insert into public.share_links (scale_id) values ('11111111-1111-1111-1111-111111111111')$$,
  'Creator A inserts a share link without a purpose and without a token');
select is((select purpose::text from public.share_links where scale_id = '11111111-1111-1111-1111-111111111111'), 'share',
  'the purpose defaults to share');

select matches((select token from public.share_links where scale_id = '11111111-1111-1111-1111-111111111111'),
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  'a Creator insert without a token gets a token in UUID format');
select throws_ok(
  $$insert into public.share_links (scale_id, token)
    values ('11111111-1111-1111-1111-111111111111', 'tok-chosen')$$,
  '42501', null, 'a Creator insert that names a token is denied');
select throws_ok(
  $$insert into public.share_links (scale_id, purpose)
    values ('11111111-1111-1111-1111-111111111111', 'catalog')$$,
  '42501', null, 'Creator A cannot INSERT a catalog link');

select throws_ok(
  $$update public.share_links set purpose = 'catalog' where scale_id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', 'share_links.purpose cannot be changed', 'Creator A cannot change the purpose of an owned share link');

select throws_ok(
  $$update public.share_links set use_count = 5 where scale_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'Creator A cannot change use_count');
select throws_ok(
  $$update public.share_links set token = 'tok-other' where scale_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'Creator A cannot change the token');

-- owned research scale, published by the Creator through an UPDATE
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                               creator_id, creator_role, data_policy)
    values ('22222222-2222-2222-2222-222222222222', 'Synthetic research', 'synthetic construct', 'app_built', 'draft',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
            '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research')$$,
  'Creator A inserts an owned research draft scale');
select lives_ok(
  $$update public.scales set status = 'published' where id = '22222222-2222-2222-2222-222222222222'$$,
  'Creator A publishes the research scale');

select is_empty(
  $$with u as (update public.share_links set active = false
                where scale_id = '22222222-2222-2222-2222-222222222222' returning 1) select * from u$$,
  'Creator A: UPDATE of the catalog link changes no row');
select is_empty(
  $$with d as (delete from public.share_links
                where scale_id = '22222222-2222-2222-2222-222222222222' returning 1) select * from d$$,
  'Creator A: DELETE of the catalog link removes no row');
select is_empty(
  $$select * from public.share_links where scale_id = '22222222-2222-2222-2222-222222222222'$$,
  'Creator A cannot read the catalog link');

reset role;

select is(
  (select count(*)::int from public.share_links
    where scale_id = '22222222-2222-2222-2222-222222222222' and purpose = 'catalog' and active),
  1, 'exactly one active catalog link exists after the publish, created by the definer trigger');

-- Service_Role
set local role service_role;

select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose)
    values ('22222222-2222-2222-2222-222222222222', 'tok-second', 'catalog')$$,
  '23505', null, 'service_role: a second catalog link for the same scale is rejected');
select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose, expires_at)
    values ('22222222-2222-2222-2222-222222222222', 'tok-shape-1', 'catalog', now() + interval '1 day')$$,
  '23514', null, 'service_role: catalog link with expires_at is rejected');
select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose, max_uses)
    values ('22222222-2222-2222-2222-222222222222', 'tok-shape-2', 'catalog', 3)$$,
  '23514', null, 'service_role: catalog link with max_uses is rejected');
select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose, active)
    values ('22222222-2222-2222-2222-222222222222', 'tok-shape-3', 'catalog', false)$$,
  '23514', null, 'service_role: inactive catalog link is rejected');

-- private scale, unknown-license external scale without items
select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose)
    values ('11111111-1111-1111-1111-111111111111', 'tok-cat-private', 'catalog')$$,
  '23514', 'a catalog link needs a published research scale with items (and an open license if external)',
  'service_role: catalog link on a private scale is rejected');

insert into public.scales (id, name, construct_name, source_type, status, license_status)
values ('33333333-3333-3333-3333-333333333333', 'Synthetic closed external', 'synthetic construct',
        'external', 'published', 'unknown');
select throws_ok(
  $$insert into public.share_links (scale_id, token, purpose)
    values ('33333333-3333-3333-3333-333333333333', 'tok-cat-unknown', 'catalog')$$,
  '23514', 'a catalog link needs a published research scale with items (and an open license if external)',
  'service_role: catalog link on an external scale with unknown license and no items is rejected');

-- a scale with a catalog link cannot become private (data_policy freeze)
select throws_ok(
  $$update public.scales set data_policy = 'private' where id = '22222222-2222-2222-2222-222222222222'$$,
  '23514', 'data_policy cannot be changed on a published or archived scale',
  'service_role: a scale with a catalog link cannot be updated to private');
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$update public.scales set data_policy = 'private' where id = '22222222-2222-2222-2222-222222222222'$$,
  '23514', 'data_policy cannot be changed on a published or archived scale',
  'Creator A: a scale with a catalog link cannot be updated to private');
reset role;

select is(
  (select count(*)::int from public.share_links where purpose = 'catalog'), 1,
  'still exactly one catalog link after all the rejected writes');

select * from finish();
rollback;
