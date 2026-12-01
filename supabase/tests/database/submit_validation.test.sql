-- Task 10.4 / Req 16.7, 16.7a: invalid answers reject the whole submission.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic published', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},
     {"id":"i2","text":"synthetic item 2","dimension":"d1"},
     {"id":"i3","text":"synthetic item 3","dimension":"d2"}]',
   '[{"name":"d1"},{"name":"d2"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token) values
  ('11111111-1111-1111-1111-111111111111', 'tok-ok');

set local role anon;

select throws_ok($$select public.submit_response('tok-ok', '{"i1":3,"i2":3}')$$,
  'P0001', 'invalid submission: item i3 is not answered', 'missing answer is rejected');
select throws_ok($$select public.submit_response('tok-ok', '{"i1":3,"i2":null,"i3":3}')$$,
  'P0001', 'invalid submission: item i2 is not answered', 'null answer is rejected');
select throws_ok($$select public.submit_response('tok-ok', '{"i1":3,"i2":3,"i3":3,"zz":1}')$$,
  'P0001', 'invalid submission: unknown item id zz', 'unknown item id is rejected');
select throws_ok($$select public.submit_response('tok-ok', '{"i1":3,"i2":9,"i3":3}')$$,
  'P0001', 'invalid submission: item i2 has a value outside the response options', 'out-of-range value is rejected');
select throws_ok($$select public.submit_response('tok-ok', '{}')$$,
  'P0001', 'invalid submission: item i1 is not answered', 'empty answers object is rejected');

reset role;
select is((select count(*)::int from public.human_responses), 0, 'no human_response row stored');
select is((select use_count from public.share_links where token = 'tok-ok'), 0, 'use_count unchanged');
select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 0,
  'response_count unchanged');

-- a valid submission still works afterwards
set local role anon;
select lives_ok($$select public.submit_response('tok-ok', '{"i1":3,"i2":4,"i3":5}')$$,
  'a valid submission is accepted after the rejected ones');
reset role;

select * from finish();
rollback;
