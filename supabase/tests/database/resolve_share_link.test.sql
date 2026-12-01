-- Task 10.9 / Req 16.12: resolve_share_link returns the respondent columns for a valid
-- link and the same empty result for every failure.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy, hide_results)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic published', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d2"}]',
   '[{"name":"d1"},{"name":"d2"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private', true),
  ('22222222-2222-2222-2222-222222222222', 'Synthetic draft', 'synthetic construct', 'app_built', 'draft',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private', false);

insert into public.share_links (scale_id, token, active, expires_at, max_uses, use_count) values
  ('11111111-1111-1111-1111-111111111111', 'tok-ok',        true,  null, null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-inactive',  false, null, null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-expired',   true,  now() - interval '1 day', null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-limit',     true,  null, 1, 1),
  ('22222222-2222-2222-2222-222222222222', 'tok-draft',     true,  null, null, 0);

set local role anon;

select is(
  (select proargnames from pg_catalog.pg_proc
    where proname = 'resolve_share_link' and pronamespace = 'public'::regnamespace),
  array['p_token','scale_id','name','construct_name','items','dimension_names',
        'response_format','data_policy','hide_results','validity_tier'],
  'result columns are exactly the respondent columns');

select is((select count(*)::int from public.resolve_share_link('tok-ok')), 1, 'valid token returns one row');
select is((select scale_id from public.resolve_share_link('tok-ok')), '11111111-1111-1111-1111-111111111111'::uuid, 'scale_id');
select is((select name from public.resolve_share_link('tok-ok')), 'Synthetic published', 'name');
select is((select dimension_names from public.resolve_share_link('tok-ok')), '["d1","d2"]'::jsonb, 'dimension_names');
select is((select data_policy::text from public.resolve_share_link('tok-ok')), 'private', 'data_policy');
select is((select hide_results from public.resolve_share_link('tok-ok')), true, 'hide_results');

select is_empty($$select * from public.resolve_share_link('tok-unknown')$$,  'unknown token: empty');
select is_empty($$select * from public.resolve_share_link('tok-inactive')$$, 'inactive: empty');
select is_empty($$select * from public.resolve_share_link('tok-expired')$$,  'expired: empty');
select is_empty($$select * from public.resolve_share_link('tok-limit')$$,    'at use limit: empty');
select is_empty($$select * from public.resolve_share_link('tok-draft')$$,    'draft scale: empty');

reset role;
select is((select use_count from public.share_links where token = 'tok-ok'), 0, 'resolve does not change use_count');

select * from finish();
rollback;
