-- Task 10.2 / Req 16.5: the anon role has no direct table access.
begin;
select plan(5);

set local role anon;

select throws_ok(
  $$insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
    values (gen_random_uuid(), '{}', '{}', 'research')$$,
  '42501', null,
  'anon: direct INSERT into human_responses is denied');

select throws_ok(
  $$select * from public.share_links$$,
  '42501', null,
  'anon: direct SELECT on share_links is denied');

select throws_ok(
  $$select * from public.scales$$,
  '42501', null,
  'anon: direct SELECT on scales is denied');

select throws_ok(
  $$select id from public.scales where status = 'published' and data_policy = 'research'$$,
  '42501', null,
  'anon: direct SELECT on scales with a WHERE clause is denied');

select throws_ok(
  $$select * from public.human_responses$$,
  '42501', null,
  'anon: direct SELECT on human_responses is denied');

reset role;
select * from finish();
rollback;
