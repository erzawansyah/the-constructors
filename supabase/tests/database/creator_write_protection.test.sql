-- Task 10.14 / Req 16.16, 16.16a-16.16p: Creator isolation, write protection, lifecycle,
-- delete behavior and the role/policy constraints.
begin;
select plan(53);

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid', '{"role":"scientist"}'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid', '{"role":"business"}');

-- Rows of Creator A that Creator B must not see (created as postgres).
insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  ('a0000000-0000-0000-0000-000000000001', 'Synthetic A published', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');
insert into public.share_links (scale_id, token) values ('a0000000-0000-0000-0000-000000000001', 'tok-a');
select public.submit_response('tok-a', '{"i1":3}');
insert into public.pipeline_runs (creator_id, scale_id, creator_role)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a0000000-0000-0000-0000-000000000001', 'scientist');

-- ---------------------------------------------------------------------------
-- Creator B cannot see Creator A
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is_empty($$select * from public.scales$$, 'Creator B: no scale of Creator A');
select is_empty($$select * from public.human_responses$$, 'Creator B: no human_responses of Creator A');
select is_empty($$select * from public.share_links$$, 'Creator B: no share_links of Creator A');
select is_empty($$select * from public.pipeline_runs$$, 'Creator B: no pipeline_runs of Creator A');
select is_empty(
  $$with u as (update public.scales set name = 'hijack' returning 1) select * from u$$,
  'Creator B: cannot update a scale of Creator A');
reset role;

-- ---------------------------------------------------------------------------
-- Creator A: tier and count protection
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                               creator_id, creator_role, data_policy)
    values ('a0000000-0000-0000-0000-0000000000d1', 'Synthetic A draft 1', 'synthetic construct', 'app_built', 'draft',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
            '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research')$$,
  'Creator A inserts an owned draft with the defaults');
select is((select validity_tier from public.scales where id = 'a0000000-0000-0000-0000-0000000000d1'), 0,
  'an app_built insert with a null tier lands at tier 0');

select throws_ok(
  $$update public.scales set validity_tier = 3 where id = 'a0000000-0000-0000-0000-0000000000d1'$$,
  '42501', null, 'Creator A cannot UPDATE validity_tier on an owned draft');
select throws_ok(
  $$update public.scales set response_count = 9 where id = 'a0000000-0000-0000-0000-0000000000d1'$$,
  '42501', null, 'Creator A cannot UPDATE response_count on an owned draft');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, validity_tier)
    values ('Synthetic bad tier', 'synthetic construct', 'app_built', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 3)$$,
  '42501', 'a Creator cannot set validity_tier or response_count on insert',
  'Creator A cannot INSERT a scale with a non-default validity_tier');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, response_count)
    values ('Synthetic bad count', 'synthetic construct', 'app_built', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5)$$,
  '42501', 'a Creator cannot set validity_tier or response_count on insert',
  'Creator A cannot INSERT a scale with a non-default response_count');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, validity_tier, response_count)
    values ('Synthetic explicit defaults', 'synthetic construct', 'app_built', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 0, 0)$$,
  'Creator A can insert explicit default tier 0 and count 0');
reset role;

set local role service_role;
select lives_ok(
  $$update public.scales set validity_tier = 3 where id = 'a0000000-0000-0000-0000-0000000000d1'$$,
  'service_role can UPDATE validity_tier to 3');
reset role;
select is((select validity_tier from public.scales where id = 'a0000000-0000-0000-0000-0000000000d1'), 3,
  'validity_tier is now 3');

-- ---------------------------------------------------------------------------
-- Creator A: published scale, frozen fields and transitions
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                               creator_id, creator_role, data_policy)
    values ('a0000000-0000-0000-0000-0000000000b1', 'Synthetic A private', 'synthetic construct', 'app_built', 'draft',
            '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
            '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private')$$,
  'Creator A inserts a private draft');
select lives_ok(
  $$update public.scales set status = 'published' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  'Creator A publishes the private scale');

select throws_ok(
  $$update public.scales set items = '[{"id":"i9","text":"changed","dimension":"d1"}]'
     where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale',
  'published: items are frozen');
select throws_ok(
  $$update public.scales set dimensions = '[{"name":"d1"},{"name":"d2"}]'
     where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale',
  'published: dimensions are frozen');
select throws_ok(
  $$update public.scales set response_format = '{"min_option":1,"max_option":7,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":7,"label":"TEST ONLY 7"}]}'
     where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale',
  'published: response_format is frozen');
select throws_ok(
  $$update public.scales set hide_results = true where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale',
  'published private scale: hide_results is frozen');
select lives_ok(
  $$update public.scales set name = 'Synthetic A private renamed' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  'published: a non-frozen field can still change');

select throws_ok(
  $$update public.scales set status = 'draft' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'status transition published -> draft is not allowed (allowed: draft->published, published->archived, draft->archived)',
  'published -> draft is rejected');

-- archive: published -> archived and draft -> archived succeed; nothing leaves archived
select lives_ok(
  $$update public.scales set status = 'archived' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  'published -> archived is accepted');
select throws_ok(
  $$update public.scales set status = 'published' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'status transition archived -> published is not allowed (allowed: draft->published, published->archived, draft->archived)',
  'archived -> published is rejected');
select throws_ok(
  $$update public.scales set status = 'draft' where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '23514', 'status transition archived -> draft is not allowed (allowed: draft->published, published->archived, draft->archived)',
  'archived -> draft is rejected');
select lives_ok(
  $$update public.scales set status = 'archived' where id = 'a0000000-0000-0000-0000-0000000000d1'$$,
  'draft -> archived is accepted');

-- Creator A cannot delete in any status
select throws_ok($$delete from public.scales where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'Creator A cannot DELETE a published scale');
select throws_ok($$delete from public.scales where id = 'a0000000-0000-0000-0000-0000000000b1'$$,
  '42501', null, 'Creator A cannot DELETE an archived scale');
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type, creator_id)
    values ('a0000000-0000-0000-0000-0000000000d2', 'Synthetic A draft 2', 'synthetic construct', 'app_built',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  'Creator A inserts a draft with a null data_policy');
select throws_ok($$delete from public.scales where id = 'a0000000-0000-0000-0000-0000000000d2'$$,
  '42501', null, 'Creator A cannot DELETE an owned draft');

-- creator_role is frozen once published (Creator A)
select throws_ok(
  $$update public.scales set creator_role = 'business' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '23514', 'creator_role cannot be changed on a published or archived scale',
  'Creator A cannot change creator_role of a published scale');

-- INSERT status checks
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, status, creator_id, creator_role, data_policy)
    values ('Synthetic pub', 'synthetic construct', 'app_built', 'published',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research')$$,
  '42501', null, 'Creator A cannot INSERT a scale with status published');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, status, creator_id, creator_role, data_policy)
    values ('Synthetic arch', 'synthetic construct', 'app_built', 'archived',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research')$$,
  '42501', null, 'Creator A cannot INSERT a scale with status archived');
select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, status, creator_id)
    values ('Synthetic draft ok', 'synthetic construct', 'app_built', 'draft', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$,
  'Creator A can INSERT a draft');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id)
    values ('Synthetic other owner', 'synthetic construct', 'app_built', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')$$,
  '42501', null, 'Creator A cannot INSERT a scale owned by Creator B');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type) values ('Synthetic no owner', 'synthetic construct', 'app_built')$$,
  '42501', null, 'Creator A cannot INSERT a scale with a null creator_id');
reset role;

-- ---------------------------------------------------------------------------
-- service_role: creator_role freeze, role/policy constraints, deletes
-- ---------------------------------------------------------------------------
set local role service_role;

select throws_ok(
  $$update public.scales set creator_role = 'business' where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '23514', 'creator_role cannot be changed on a published or archived scale',
  'service_role cannot change creator_role of a published scale');

select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, creator_role, data_policy)
    values ('Synthetic bad pair 1', 'synthetic construct', 'app_built',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'research')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'INSERT business + research is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, creator_id, creator_role, data_policy)
    values ('Synthetic bad pair 2', 'synthetic construct', 'app_built',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'private')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'INSERT scientist + private is rejected');
select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, data_policy)
    values ('Synthetic policy no role', 'synthetic construct', 'app_built', 'research')$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'INSERT app_built with a data_policy and a null creator_role is rejected');
select lives_ok(
  $$insert into public.scales (id, name, construct_name, source_type)
    values ('a0000000-0000-0000-0000-0000000000d3', 'Synthetic null policy', 'synthetic construct', 'app_built')$$,
  'INSERT app_built draft with a null data_policy is accepted');

-- UPDATE variants on a draft with a role set
insert into public.scales (id, name, construct_name, source_type, creator_id, creator_role, data_policy)
values ('a0000000-0000-0000-0000-0000000000d4', 'Synthetic draft sci', 'synthetic construct', 'app_built',
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');
select throws_ok(
  $$update public.scales set creator_role = 'business' where id = 'a0000000-0000-0000-0000-0000000000d4'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'UPDATE to business while the policy is research is rejected');
select throws_ok(
  $$update public.scales set data_policy = 'private' where id = 'a0000000-0000-0000-0000-0000000000d4'$$,
  '23514', 'new row for relation "scales" violates check constraint "scales_app_built_role_policy_match"',
  'UPDATE to private while the role is scientist is rejected');

-- delete a scale with no responses: links removed, run kept with a null scale_id
insert into public.scales (id, name, construct_name, source_type, status, items, dimensions, response_format,
                           creator_id, creator_role, data_policy)
values ('a0000000-0000-0000-0000-0000000000e1', 'Synthetic deletable', 'synthetic construct', 'app_built', 'published',
        '[{"id":"i1","text":"synthetic item 1","dimension":"d1"}]', '[{"name":"d1"}]',
        '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');
insert into public.pipeline_runs (id, creator_id, scale_id, creator_role)
values ('e1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'a0000000-0000-0000-0000-0000000000e1', 'scientist');
select is((select count(*)::int from public.share_links where scale_id = 'a0000000-0000-0000-0000-0000000000e1'), 1,
  'the deletable scale has a catalog link before the delete');
select lives_ok($$delete from public.scales where id = 'a0000000-0000-0000-0000-0000000000e1'$$,
  'service_role deletes a scale with no human responses');
select is((select count(*)::int from public.share_links where scale_id = 'a0000000-0000-0000-0000-0000000000e1'), 0,
  'its share links are removed');
select is((select scale_id from public.pipeline_runs where id = 'e1000000-0000-0000-0000-000000000001'), null,
  'its pipeline run is kept with scale_id set to null');

-- scale with a response cannot be deleted
select throws_ok($$delete from public.scales where id = 'a0000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'service_role cannot delete a scale that has a human response');
reset role;
select is((select count(*)::int from public.scales where id = 'a0000000-0000-0000-0000-000000000001'), 1,
  'the scale with a response remains');
select is((select count(*)::int from public.human_responses where scale_id = 'a0000000-0000-0000-0000-000000000001'), 1,
  'its human response remains');

-- ---------------------------------------------------------------------------
-- Profile role change leaves existing scales alone
-- ---------------------------------------------------------------------------
select is((select role from public.user_profiles where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'scientist',
  'Creator A starts with the profile role scientist');
set local role service_role;
select lives_ok($$update public.user_profiles set role = 'business' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$,
  'the profile role changes to business');
reset role;
select is((select creator_role::text || '/' || data_policy::text from public.scales
            where id = 'a0000000-0000-0000-0000-000000000001'), 'scientist/research',
  'the existing scale keeps its creator_role and data_policy');

select * from finish();
rollback;
