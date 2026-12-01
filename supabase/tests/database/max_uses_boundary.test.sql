-- Task 10.8 / Req 16.11: max_uses is never exceeded.
-- Sequential submissions; the FOR UPDATE row lock that serializes concurrent
-- submissions is not exercised by a single-session test.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic one', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token, max_uses) values
  ('11111111-1111-1111-1111-111111111111', 'tok-two', 2);

set local role anon;
select lives_ok($$select public.submit_response('tok-two', '{"i1":1}')$$, 'submission 1 accepted');
select lives_ok($$select public.submit_response('tok-two', '{"i1":2}')$$, 'submission 2 accepted');
select throws_ok($$select public.submit_response('tok-two', '{"i1":3}')$$,
  'P0001', 'share link is not available', 'submission 3 rejected');
reset role;

select is((select use_count from public.share_links where token = 'tok-two'), 2, 'use_count stops at max_uses');
select is((select count(*)::int from public.human_responses), 2, 'exactly 2 responses stored');
select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 2,
  'response_count is 2');

select * from finish();
rollback;
