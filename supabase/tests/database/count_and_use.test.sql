-- Task 10.7 / Req 16.10, 8.2a: an accepted submission raises response_count and use_count by 1,
-- for anon and for a signed-in Creator.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic one', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research'),
  ('22222222-2222-2222-2222-222222222222', 'Synthetic owned', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token) values
  ('11111111-1111-1111-1111-111111111111', 'tok-anon'),
  ('22222222-2222-2222-2222-222222222222', 'tok-creator');

select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 0, 'start: response_count 0');
select is((select use_count from public.share_links where token = 'tok-anon'), 0, 'start: use_count 0');

-- anon submission
set local role anon;
select lives_ok($$select public.submit_response('tok-anon', '{"i1":3,"i2":4}')$$, 'anon submission accepted');
reset role;
select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 1,
  'anon submission: response_count +1 (definer trigger)');
select is((select use_count from public.share_links where token = 'tok-anon'), 1, 'anon submission: use_count +1');

-- signed-in Creator A submits through the RPC
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok($$select public.submit_response('tok-creator', '{"i1":5,"i2":5}')$$, 'Creator A submission accepted');
reset role;
select is((select response_count from public.scales where id = '22222222-2222-2222-2222-222222222222'), 1,
  'Creator submission: response_count +1 exactly');

select * from finish();
rollback;
