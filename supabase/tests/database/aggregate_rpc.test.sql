-- Task 10.17 / Req 16.18a-16.18c: response_summary is service_role only and takes its
-- minimum count as a parameter.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, dimensions, creator_id, creator_role, data_policy)
values
  ('11111111-1111-1111-1111-111111111111', 'Synthetic research', 'synthetic construct', 'app_built', 'published',
   '[{"name":"d1"},{"name":"d2"}]', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research'),
  ('22222222-2222-2222-2222-222222222222', 'Synthetic private', 'synthetic construct', 'app_built', 'published',
   '[{"name":"d1"}]', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'business', 'private'),
  ('33333333-3333-3333-3333-333333333333', 'Synthetic draft', 'synthetic construct', 'app_built', 'draft',
   '[{"name":"d1"}]', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

-- 10 synthetic responses: d1 = 1..10, d2 = 10..1
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select '11111111-1111-1111-1111-111111111111', '{}'::jsonb,
       jsonb_build_object('d1', g, 'd2', 11 - g), 'research'
  from generate_series(1, 10) g;
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
values ('22222222-2222-2222-2222-222222222222', '{}', '{"d1":3}', 'private');

select is((select response_count from public.scales where id = '11111111-1111-1111-1111-111111111111'), 10,
  'fixture: the trigger counted 10 responses');

-- anon
set local role anon;
select throws_ok($$select public.response_summary('11111111-1111-1111-1111-111111111111', 5)$$,
  '42501', null, 'anon: response_summary is denied');
reset role;

-- Creator A, owner of the scale
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$select public.response_summary('11111111-1111-1111-1111-111111111111', 5)$$,
  '42501', null, 'Creator A: response_summary is denied, also for an owned scale');
reset role;

-- service_role
set local role service_role;

select is((public.response_summary('11111111-1111-1111-1111-111111111111', 5) ->> 'response_count')::int, 10,
  'service_role: returns response_count 10 when count >= min_n');
select is(jsonb_array_length(public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions'), 2,
  'service_role: returns two dimension summaries');
select is(public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 ->> 'name', 'd1',
  'dimension summaries follow the dimension order');

-- d1 = 1..10: mean 5.5, min 1, max 10, sample stddev sqrt(82.5 / 9),
-- quartiles by linear interpolation at positions 0.25, 0.5, 0.75 of (n - 1) = 9: 3.25, 5.5, 7.75
select ok(abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 ->> 'mean')::numeric - 5.5) <= 1e-9,
  'd1 mean is 5.5');
select ok(abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 ->> 'stddev')::numeric - sqrt(82.5 / 9)) <= 1e-9,
  'd1 sample standard deviation is sqrt(82.5 / 9)');
select ok((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 ->> 'min')::numeric = 1
      and (public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 ->> 'max')::numeric = 10,
  'd1 min is 1 and max is 10');
select ok(abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 -> 'quartiles' ->> 'q1')::numeric - 3.25) <= 1e-9
      and abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 -> 'quartiles' ->> 'q2')::numeric - 5.5) <= 1e-9
      and abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 0 -> 'quartiles' ->> 'q3')::numeric - 7.75) <= 1e-9,
  'd1 quartiles are 3.25, 5.5, 7.75');
select ok(abs((public.response_summary('11111111-1111-1111-1111-111111111111', 5) -> 'dimensions' -> 1 ->> 'mean')::numeric - 5.5) <= 1e-9,
  'd2 mean is 5.5');

select is(public.response_summary('11111111-1111-1111-1111-111111111111', 20), '{"response_count":10}'::jsonb,
  'service_role: min_n above the count returns only response_count, no dimension summaries');
select is(public.response_summary('11111111-1111-1111-1111-111111111111', 10) ->> 'response_count', '10',
  'service_role: min_n equal to the count returns the summaries');

select is(public.response_summary('22222222-2222-2222-2222-222222222222', 1), null::jsonb,
  'service_role: a private scale returns no data');
select is(public.response_summary('33333333-3333-3333-3333-333333333333', 1), null::jsonb,
  'service_role: a draft scale returns no data');
select is(public.response_summary('99999999-9999-9999-9999-999999999999', 1), null::jsonb,
  'service_role: an unknown scale returns no data');

select throws_ok($$select public.response_summary('11111111-1111-1111-1111-111111111111', null)$$,
  'P0001', 'response_summary: parameter p_min_n is required and was null',
  'service_role: a null min_n raises an error naming the parameter');

reset role;
select * from finish();
rollback;
