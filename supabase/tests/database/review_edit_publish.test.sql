-- report-and-review task 4.3 (FR-REV-06, FR-REV-10, FR-REV-12, FR-REV-19, FR-REV-21, FR-REV-28):
-- the review contract. It adds no migration. If an assertion fails, the database does
-- not enforce what the Review_Actions rely on: stop and report, change no migration.
-- Synthetic fixtures, TEST ONLY values, rolled back.
--
-- Limit: now() is constant inside one transaction, so `updated_at` cannot change
-- between two statements here. The concurrency-token assertion therefore uses a token
-- that differs from `updated_at` (the filter semantics), not a real second write.
begin;
select plan(25);

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid', '{"role":"scientist"}'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid', '{"role":"business"}');

insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'succeeded');

-- Drafts as the Draft_Scale lands: tier 2, data_policy null.
insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, validity_tier, pipeline_run_id)
values
  ('a0000000-0000-0000-0000-000000000001', 'TEST ONLY SA', 'TEST ONLY', 'app_built', 'draft',
   '[{"id":"it-1","text":"TEST ONLY one","dimension":"Alpha","reverse_keyed":false},{"id":"it-2","text":"TEST ONLY two","dimension":"Beta","reverse_keyed":false}]',
   '[{"name":"Alpha"},{"name":"Beta"}]',
   '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY a"},{"value":2,"label":"TEST ONLY b"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 2, '00000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000003', 'TEST ONLY SC', 'TEST ONLY', 'app_built', 'draft',
   '[{"id":"it-1","text":"TEST ONLY one","dimension":"Alpha","reverse_keyed":false}]',
   '[{"name":"Alpha"}]',
   '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY a"},{"value":2,"label":"TEST ONLY b"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 2, null),
  ('a0000000-0000-0000-0000-000000000004', 'TEST ONLY SD', 'TEST ONLY', 'app_built', 'draft',
   '[{"id":"it-1","text":"TEST ONLY one","dimension":"Alpha","reverse_keyed":false}]',
   '[{"name":"Alpha"}]',
   '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY a"},{"value":2,"label":"TEST ONLY b"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 2, null),
  ('b0000000-0000-0000-0000-000000000001', 'TEST ONLY SB', 'TEST ONLY', 'app_built', 'draft',
   '[{"id":"it-1","text":"TEST ONLY one","dimension":"Alpha","reverse_keyed":false}]',
   '[{"name":"Alpha"}]',
   '{"min_option":1,"max_option":2,"options":[{"value":1,"label":"TEST ONLY a"},{"value":2,"label":"TEST ONLY b"}]}',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'business', 2, null);

-- ===== Creator A edits an own draft =====
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok(
  $$update public.scales set items = '[{"id":"it-1","text":"TEST ONLY one edited","dimension":"Alpha","reverse_keyed":false},{"id":"it-2","text":"TEST ONLY two","dimension":"Beta","reverse_keyed":false}]'
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  'Creator A updates the text of one item on an own draft');
select is((select count(*)::int from public.item_edits
            where scale_id = 'a0000000-0000-0000-0000-000000000001' and edit_type = 'text_changed'
              and item_id = 'it-1' and previous_text = 'TEST ONLY one' and new_text = 'TEST ONLY one edited'),
  1, 'item_edits gets one text_changed row with previous_text and new_text');

select lives_ok(
  $$update public.scales set items = '[{"id":"it-1","text":"TEST ONLY one edited","dimension":"Alpha","reverse_keyed":false}]'
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  'Creator A removes an item');
select is((select count(*)::int from public.item_edits
            where scale_id = 'a0000000-0000-0000-0000-000000000001' and edit_type = 'removed' and item_id = 'it-2'),
  1, 'item_edits gets one removed row');

select lives_ok(
  $$update public.scales set items = '[{"id":"it-1","text":"TEST ONLY one edited","dimension":"Alpha","reverse_keyed":false},{"id":"it-9","text":"TEST ONLY nine","dimension":"Beta","reverse_keyed":false}]'
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  'Creator A adds an item');
select is((select count(*)::int from public.item_edits
            where scale_id = 'a0000000-0000-0000-0000-000000000001' and edit_type = 'added' and item_id = 'it-9'),
  1, 'item_edits gets one added row');

select is_empty(
  $$with u as (update public.scales set name = 'TEST ONLY stale'
               where id = 'a0000000-0000-0000-0000-000000000001' and updated_at = '2000-01-01T00:00:00Z'
               returning 1) select * from u$$,
  'an update whose token differs from updated_at changes zero rows');

select throws_ok(
  $$update public.scales set validity_tier = 3 where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'a Creator cannot update validity_tier');
select throws_ok(
  $$update public.scales set pipeline_run_id = null where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'a Creator cannot update pipeline_run_id');
select is_empty(
  $$with u as (update public.scales set name = 'TEST ONLY hijack'
               where id = 'b0000000-0000-0000-0000-000000000001' returning 1) select * from u$$,
  'another Creator''s scale updates zero rows');
select throws_ok(
  $$update public.scales set items = '[{"id":"it-1","text":"TEST ONLY one","dimension":"Alpha","reverse_keyed":true},{"id":"it-9","text":"TEST ONLY nine","dimension":"Beta","reverse_keyed":false}]'
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  null, null, 'an item with reverse_keyed true is rejected on UPDATE');

-- item_edits visibility
select ok((select count(*) from public.item_edits where scale_id = 'a0000000-0000-0000-0000-000000000001') >= 3,
  'a Creator reads the item_edits of an own scale');
select throws_ok(
  $$insert into public.item_edits (scale_id, item_id, edit_type) values ('a0000000-0000-0000-0000-000000000001', 'it-1', 'added')$$,
  '42501', null, 'a Creator cannot insert an item_edits row');

-- ===== Scientist publishes =====
select lives_ok(
  $$update public.scales set status = 'published', data_policy = 'research', hide_results = false
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  'a Scientist publishes with data_policy research');
select is((select status::text || ':' || data_policy::text from public.scales
            where id = 'a0000000-0000-0000-0000-000000000001'),
  'published:research', 'the scale is published with research');
-- share_links_select_own shows a Creator only purpose = 'share' rows, so count as the owner.
reset role;
select is((select count(*)::int from public.share_links
            where scale_id = 'a0000000-0000-0000-0000-000000000001' and purpose = 'catalog'),
  1, 'a catalog share link exists after the Scientist publish');
set local role authenticated;

select throws_ok(
  $$update public.scales set items = '[{"id":"it-1","text":"TEST ONLY late","dimension":"Alpha","reverse_keyed":false}]'
    where id = 'a0000000-0000-0000-0000-000000000001'$$,
  null, 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale',
  'items cannot change after publish');
select throws_ok(
  $$update public.scales set data_policy = 'private' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  null, 'data_policy cannot be changed on a published or archived scale',
  'data_policy cannot change after publish');
select throws_ok(
  $$update public.scales set status = 'draft' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  null, null, 'published to draft is rejected');

-- Scientist with research and hide_results true; publish without data_policy
select throws_ok(
  $$update public.scales set status = 'published', data_policy = 'research', hide_results = true
    where id = 'a0000000-0000-0000-0000-000000000003'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_hide_results_private_only"',
  'a Scientist with research and hide_results true is rejected');
select throws_ok(
  $$update public.scales set status = 'published' where id = 'a0000000-0000-0000-0000-000000000004'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_publish_completeness"',
  'publishing without data_policy is rejected');
reset role;

-- ===== Business Creator B =====
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;

select throws_ok(
  $$update public.scales set status = 'published', data_policy = 'research'
    where id = 'b0000000-0000-0000-0000-000000000001'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'a Business Creator publishing with research is rejected');
select lives_ok(
  $$update public.scales set status = 'published', data_policy = 'private', hide_results = true
    where id = 'b0000000-0000-0000-0000-000000000001'$$,
  'a Business Creator publishes with private and hide_results true');
reset role;
select is((select count(*)::int from public.share_links
            where scale_id = 'b0000000-0000-0000-0000-000000000001' and purpose = 'catalog'),
  0, 'no catalog link exists for the private Business scale');

-- Another Creator's item_edits are not readable.
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is_empty(
  $$select * from public.item_edits where scale_id = 'a0000000-0000-0000-0000-000000000001'$$,
  'a Creator cannot read the item_edits of another Creator');
reset role;

select * from finish();
rollback;
