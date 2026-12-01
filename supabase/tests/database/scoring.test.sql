-- Task 10.6 / Req 16.9, 16.9a-16.9f
-- Property 1: Reverse scoring involution. Property 2: Dimension score is arithmetic mean.
-- Feature: supabase-schema, Property 1 and Property 2.
--
-- Both properties run through the real submit_response code path. Reverse-keyed
-- items exist only on external scales with an open license, so the fixtures are
-- synthetic external scales. The response format is 0..10 (not starting at 1).
-- The generator is seeded with setseed(0.42); on failure the counterexamples are
-- printed with diag(). Tolerance for mean comparisons: abs(a - b) <= 1e-9.
begin;
select plan(16);

-- Synthetic fixtures (TEST ONLY).
-- Property 1 scale: one dimension, one reverse-keyed item, so score = rev(answer).
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
values
  ('00000001-0000-0000-0000-000000000001', 'Synthetic P1', 'synthetic construct', 'external', 'published', 'open',
   '[{"id":"r1","text":"synthetic reverse item","dimension":"only","reverse_keyed":true}]',
   '[{"name":"only"}]',
   jsonb_build_object('min_option', 0, 'max_option', 10,
     'options', (select jsonb_agg(jsonb_build_object('value', g, 'label', 'TEST ONLY ' || g)) from generate_series(0, 10) g)));

-- Property 2 scale: two dimensions, unequal items per dimension (3 and 2), mixed keying.
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
values
  ('00000002-0000-0000-0000-000000000002', 'Synthetic P2', 'synthetic construct', 'external', 'published', 'open',
   '[{"id":"a1","text":"synthetic a1","dimension":"d1","reverse_keyed":false},
     {"id":"a2","text":"synthetic a2","dimension":"d1","reverse_keyed":true},
     {"id":"a3","text":"synthetic a3","dimension":"d1","reverse_keyed":false},
     {"id":"b1","text":"synthetic b1","dimension":"d2","reverse_keyed":true},
     {"id":"b2","text":"synthetic b2","dimension":"d2","reverse_keyed":false}]',
   '[{"name":"d1"},{"name":"d2"}]',
   jsonb_build_object('min_option', 0, 'max_option', 10,
     'options', (select jsonb_agg(jsonb_build_object('value', g, 'label', 'TEST ONLY ' || g)) from generate_series(0, 10) g)));

select set_config('t.tok1', (select token from public.share_links
  where scale_id = '00000001-0000-0000-0000-000000000001' and purpose = 'catalog'), true);
select set_config('t.tok2', (select token from public.share_links
  where scale_id = '00000002-0000-0000-0000-000000000002' and purpose = 'catalog'), true);

select isnt(current_setting('t.tok1'), '', 'P1 scale has a catalog link');

-- ---------------------------------------------------------------------------
-- Property 1: rev(a) = min + max - a is an involution that swaps the endpoints.
-- Answer 0 (min) and 10 (max) are always included; 98 more are generated.
-- ---------------------------------------------------------------------------
select setseed(0.42);
create temp table p1 as
  select g as n,
         case when g = 1 then 0 when g = 2 then 10 else floor(random() * 11)::int end as a
    from generate_series(1, 100) g;

create temp table p1_once as
  select n, a,
         (public.submit_response(current_setting('t.tok1'), jsonb_build_object('r1', a))
            -> 'dimension_scores' ->> 'only')::numeric as s1
    from p1;

create temp table p1_twice as
  select n, a, s1,
         (public.submit_response(current_setting('t.tok1'), jsonb_build_object('r1', s1))
            -> 'dimension_scores' ->> 'only')::numeric as s2
    from p1_once;

select diag(format('Property 1 counterexample: n=%s answer=%s rev=%s rev(rev)=%s', n, a, s1, s2))
  from p1_twice
 where s2 <> a or s1 <> 10 - a or s1 < 0 or s1 > 10;

select is((select count(*)::int from p1_twice), 100, 'P1: 100 generated answers scored');
select is((select count(*)::int from p1_twice where s2 <> a), 0, 'P1: rev(rev(a)) = a for every answer');
select is((select count(*)::int from p1_twice where s1 <> 10 - a), 0,
  'P1: rev(a) = min_option + max_option - a (range from response_format, not 1..5)');
select is((select s1 from p1_twice where n = 1), 10::numeric, 'P1: rev(min_option) = max_option');
select is((select s1 from p1_twice where n = 2), 0::numeric, 'P1: rev(max_option) = min_option');
select is((select count(*)::int from p1_twice where s1 < 0 or s1 > 10), 0, 'P1: rev(a) stays in range');

-- ---------------------------------------------------------------------------
-- Property 2: each stored dimension score is the unrounded arithmetic mean of the
-- scored values, and lies in [min_option, max_option].
-- d1 = mean(a1, 10 - a2, a3); d2 = mean(10 - b1, b2)
-- ---------------------------------------------------------------------------
select setseed(0.42);
create temp table p2 as
  select g as n,
         floor(random() * 11)::int as a1, floor(random() * 11)::int as a2, floor(random() * 11)::int as a3,
         floor(random() * 11)::int as b1, floor(random() * 11)::int as b2
    from generate_series(1, 100) g;

create temp table p2_run as
  select p.*,
         jsonb_build_object('a1', a1, 'a2', a2, 'a3', a3, 'b1', b1, 'b2', b2) as submitted,
         public.submit_response(current_setting('t.tok2'),
           jsonb_build_object('a1', a1, 'a2', a2, 'a3', a3, 'b1', b1, 'b2', b2)) as result
    from p2 p;

-- stored row for each submission: same raw answers and the returned scores
create temp table p2_check as
  select r.n, r.a1, r.a2, r.a3, r.b1, r.b2, r.submitted,
         (hr.dimension_scores ->> 'd1')::numeric as d1,
         (hr.dimension_scores ->> 'd2')::numeric as d2,
         ((r.a1 + (10 - r.a2) + r.a3)::numeric / 3) as e1,
         (((10 - r.b1) + r.b2)::numeric / 2) as e2,
         hr.answers as stored_answers,
         (r.result -> 'dimension_scores') = hr.dimension_scores as returned_equals_stored
    from p2_run r
    left join public.human_responses hr
      on hr.scale_id = '00000002-0000-0000-0000-000000000002'
     and hr.answers = r.submitted;

select diag(format('Property 2 counterexample: n=%s answers=%s stored d1=%s d2=%s expected d1=%s d2=%s',
                   n, submitted, d1, d2, e1, e2))
  from p2_check
 where d1 is null or abs(d1 - e1) > 1e-9 or abs(d2 - e2) > 1e-9
    or d1 < 0 or d1 > 10 or d2 < 0 or d2 > 10;

select is((select count(*)::int from public.human_responses
            where scale_id = '00000002-0000-0000-0000-000000000002'), 100,
  'P2: 100 generated complete answer sets stored');
select is((select count(*)::int from p2_check where d1 is null or abs(d1 - e1) > 1e-9 or abs(d2 - e2) > 1e-9), 0,
  'P2: every stored dimension score equals the arithmetic mean of scored values');
select is((select count(*)::int from p2_check where d1 < 0 or d1 > 10 or d2 < 0 or d2 > 10), 0,
  'P2: every dimension score lies in [min_option, max_option]');
select is((select count(*)::int from p2_check where stored_answers <> submitted), 0,
  'stored answers equal the submitted raw answers (before reverse scoring)');
select is((select count(*)::int from p2_check where not returned_equals_stored), 0,
  'returned scores equal stored scores');

-- ---------------------------------------------------------------------------
-- Examples: reverse_keyed defaults and the app_built / external rules
-- ---------------------------------------------------------------------------
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions)
values
  ('00000003-0000-0000-0000-000000000003', 'Synthetic default key', 'synthetic construct', 'external', 'draft', 'open',
   '[{"id":"x1","text":"synthetic x1","dimension":"d1"}]', '[{"name":"d1"}]');
select is((select items -> 0 ->> 'reverse_keyed' from public.scales
            where id = '00000003-0000-0000-0000-000000000003'), 'false',
  'an item stored without reverse_keyed gets reverse_keyed = false');

select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, items, dimensions)
    values ('Synthetic app built', 'synthetic construct', 'app_built',
            '[{"id":"x1","text":"synthetic x1","dimension":"d1","reverse_keyed":true}]', '[{"name":"d1"}]')$$,
  '23514', 'item x1 is reverse keyed; app_built scales allow no reverse-keyed item',
  'an app_built scale rejects a reverse-keyed item');

select lives_ok(
  $$insert into public.scales (name, construct_name, source_type, license_status, items, dimensions)
    values ('Synthetic external open', 'synthetic construct', 'external', 'open',
            '[{"id":"x1","text":"synthetic x1","dimension":"d1","reverse_keyed":true}]', '[{"name":"d1"}]')$$,
  'an external scale with an open license accepts a reverse-keyed item');

select throws_ok(
  $$insert into public.scales (name, construct_name, source_type, license_status, items, dimensions)
    values ('Synthetic bad flag', 'synthetic construct', 'external', 'open',
            '[{"id":"x1","text":"synthetic x1","dimension":"d1","reverse_keyed":"yes"}]', '[{"name":"d1"}]')$$,
  '23514', 'item x1 has a reverse_keyed value that is not a boolean',
  'a non-boolean reverse_keyed is rejected');

select * from finish();
rollback;
