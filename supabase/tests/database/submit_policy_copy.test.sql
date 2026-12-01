-- Task 10.5 / Req 16.8: data_policy is copied from the scale; injected fields are ignored.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic published', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token) values
  ('11111111-1111-1111-1111-111111111111', 'tok-ok');

set local role anon;
select lives_ok(
  $$select public.submit_response('tok-ok',
      '{"i1":2,"i2":4,"data_policy":"private","scale_id":"00000000-0000-0000-0000-000000000000","score":99,"user_id":"x"}')$$,
  'answers with embedded data_policy, scale_id, score and user_id are accepted and the extras ignored');
reset role;

select is((select data_policy::text from public.human_responses), 'research',
  'stored data_policy is the scale value, not the injected "private"');
select is((select scale_id from public.human_responses), '11111111-1111-1111-1111-111111111111'::uuid,
  'stored scale_id is the link scale, not the injected value');
select is((select answers from public.human_responses), '{"i1":2,"i2":4}'::jsonb,
  'stored answers contain only the real item keys, as submitted');
select is((select dimension_scores from public.human_responses), '{"d1":3}'::jsonb,
  'dimension score ignores the injected score');

select * from finish();
rollback;
