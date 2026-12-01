-- Task 10.13 / Req 16.15: hide_results returns no scores and is only allowed on private scales.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy, hide_results)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic hidden', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private', true),
  ('22222222-2222-2222-2222-222222222222', 'Synthetic shown', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private', false);

insert into public.share_links (scale_id, token) values
  ('11111111-1111-1111-1111-111111111111', 'tok-hidden'),
  ('22222222-2222-2222-2222-222222222222', 'tok-shown');

set local role anon;
select is(public.submit_response('tok-hidden', '{"i1":4}'), '{"status":"ok"}'::jsonb,
  'hide_results = true: returns a confirmation with no dimension scores');
select is(public.submit_response('tok-shown', '{"i1":4}'), '{"status":"ok","dimension_scores":{"d1":4}}'::jsonb,
  'hide_results = false: returns the dimension scores');
reset role;

select is((select dimension_scores from public.human_responses
            where scale_id = '11111111-1111-1111-1111-111111111111'), '{"d1":4}'::jsonb,
  'the hidden scale still stores the dimension scores');

select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, creator_role, data_policy, hide_results)
    values ('Synthetic research hide', 'synthetic construct', 'app_built',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research', true)$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_hide_results_private_only"',
  'hide_results = true on a research scale is rejected on insert');

insert into public.scales (id, name, construct_name, source_type, creator_id, creator_role, data_policy)
values ('33333333-3333-3333-3333-333333333333', 'Synthetic research draft', 'synthetic construct', 'app_built',
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

select throws_ok(
  $$update public.scales set hide_results = true where id = '33333333-3333-3333-3333-333333333333'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_hide_results_private_only"',
  'hide_results = true on a research scale is rejected on update');

select * from finish();
rollback;
