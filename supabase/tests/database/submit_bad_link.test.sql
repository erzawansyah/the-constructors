-- Task 10.3 / Req 16.6: every bad link gives the same generic error.
begin;
select plan(6);

-- Synthetic fixtures (TEST ONLY), created as postgres.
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
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research'),
  ('22222222-2222-2222-2222-222222222222', 'Synthetic draft', 'synthetic construct', 'app_built', 'draft',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"},{"id":"i2","text":"synthetic item 2","dimension":"d1"}]',
   '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token, active, expires_at, max_uses, use_count) values
  ('11111111-1111-1111-1111-111111111111', 'tok-inactive',  false, null, null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-expired',   true, now() - interval '1 day', null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-exhausted', true, null, 1, 1),
  ('22222222-2222-2222-2222-222222222222', 'tok-draft',     true, null, null, 0);

set local role anon;

select throws_ok($$select public.submit_response('tok-unknown',   '{"i1":3,"i2":3}')$$,
  'P0001', 'share link is not available', 'unknown token: generic error');
select throws_ok($$select public.submit_response('tok-inactive',  '{"i1":3,"i2":3}')$$,
  'P0001', 'share link is not available', 'inactive link: generic error');
select throws_ok($$select public.submit_response('tok-expired',   '{"i1":3,"i2":3}')$$,
  'P0001', 'share link is not available', 'expired link: generic error');
select throws_ok($$select public.submit_response('tok-exhausted', '{"i1":3,"i2":3}')$$,
  'P0001', 'share link is not available', 'exhausted link: generic error');
select throws_ok($$select public.submit_response('tok-draft',     '{"i1":3,"i2":3}')$$,
  'P0001', 'share link is not available', 'draft scale: generic error');

reset role;
select is((select count(*)::int from public.human_responses), 0, 'no response stored by any bad submission');

select * from finish();
rollback;
