-- ui-shell task 3.3 / Req 14.18 (with 14.4-14.11, 14.13, 14.16): respondent_feedback
-- is service_role only, compares a submitted score with the other human responses
-- of a published scale, and ignores sim_* rows.
--
-- Every p_min_n value in this file is a TEST ONLY fixture integer chosen to sit
-- just below, at or above the fixture's Comparison_Count. None of them is a
-- psychometric decision; the real value is feedback_tiers.tier2_min in
-- app-config/psychometric-procedure.yaml, passed in by application code.
begin;
select plan(18);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

insert into public.scales
  (id, name, construct_name, source_type, status, items, dimensions, response_format,
   creator_id, creator_role, data_policy)
values
  -- Published scale with the tie fixture.
  ('11111111-1111-1111-1111-111111111111', 'Synthetic feedback', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"TEST ONLY item 1","dimension":"d1"},{"id":"i2","text":"TEST ONLY item 2","dimension":"d2"}]',
   '[{"name":"d1"},{"name":"d2"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research'),
  -- Draft scale: not published.
  ('22222222-2222-2222-2222-222222222222', 'Synthetic draft', 'synthetic construct', 'app_built', 'draft',
   '[{"id":"i1","text":"TEST ONLY item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research'),
  -- Published scale with one human response only (Comparison_Count 0).
  ('33333333-3333-3333-3333-333333333333', 'Synthetic single', 'synthetic construct', 'app_built', 'published',
   '[{"id":"i1","text":"TEST ONLY item 1","dimension":"d1"}]', '[{"name":"d1"}]',
   '{"min_option":1,"max_option":5,"options":[{"value":1,"label":"TEST ONLY 1"},{"value":2,"label":"TEST ONLY 2"},{"value":3,"label":"TEST ONLY 3"},{"value":4,"label":"TEST ONLY 4"},{"value":5,"label":"TEST ONLY 5"}]}',
   'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'research');

insert into public.share_links (scale_id, token, active, expires_at, max_uses, use_count) values
  ('11111111-1111-1111-1111-111111111111', 'tok-ok', true, null, null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-inactive', false, null, null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-expired', true, now() - interval '1 day', null, 0),
  ('11111111-1111-1111-1111-111111111111', 'tok-used', true, null, 1, 1),
  ('22222222-2222-2222-2222-222222222222', 'tok-draft', true, null, null, 0),
  ('33333333-3333-3333-3333-333333333333', 'tok-single', true, null, null, 0);

-- Tie fixture, 8 human rows. The first row is the Own_Response_Row (d1 = 3, d2 = 10/3,
-- stored as the unrounded numeric 3.3333333333333333). The other 7 rows:
--   d1: 1, 2, 2, 3, 3, 4, 5        -> 3 strictly lower, two ties at 3
--   d2: 2, 10/3, 4, 3, 5, 4.5, 5   -> 2 strictly lower, one tie at 10/3
-- p_scores passes d2 as 3.3333333333333335, the form JavaScript prints for 10/3.
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select '11111111-1111-1111-1111-111111111111', '{}'::jsonb,
       jsonb_build_object('d1', v.d1, 'd2', v.d2), 'research'
  from (values (3::numeric, 10::numeric / 3), (1, 2), (2, 10::numeric / 3), (2, 4),
               (3, 3), (3, 5), (4, 4.5), (5, 5)) as v(d1, d2);
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
values ('33333333-3333-3333-3333-333333333333', '{}', '{"d1":2}', 'research');

-- Pipeline run for the sim_* rows added later.
insert into public.pipeline_runs (id, creator_id, scale_id, creator_role) values
  ('44444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   '11111111-1111-1111-1111-111111111111', 'scientist');

-- Req 14.3: anon and authenticated are denied EXECUTE.
set local role anon;
select throws_ok($$select public.respondent_feedback('tok-ok', '{"d1":3}', 1)$$,
  '42501', null, 'anon: respondent_feedback is denied');
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$select public.respondent_feedback('tok-ok', '{"d1":3}', 1)$$,
  '42501', null, 'Creator A: respondent_feedback is denied, also for an owned scale');
reset role;

set local role service_role;

-- Req 14.7: counts. TEST ONLY p_min_n 7 = the Comparison_Count.
select is((public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7)
           ->> 'total_response_count')::int, 8,
  'total_response_count is 8, own row included');
select is((public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7)
           ->> 'comparison_count')::int, 7,
  'comparison_count is total - 1: the Own_Response_Row is excluded');

-- Req 14.12, 14.15: known percentiles, taken from a real run of the function on this
-- fixture: d1 = floor(100 * 3 / 7) = 42, d2 = floor(100 * 2 / 7) = 28. Ties are not lower.
select is(public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7) -> 'percentiles',
  '{"d1":42,"d2":28}'::jsonb,
  'percentiles on the tie fixture are d1 42, d2 28 (ties not counted as lower)');

-- Req 14.11: TEST ONLY p_min_n 8 is one above the Comparison_Count.
select is(public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 8) -> 'percentiles',
  'null'::jsonb,
  'comparison_count below p_min_n returns null percentiles');

-- Req 14.8: the open link is a Usable_Link.
select is(public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7) -> 'share_token_usable',
  'true'::jsonb, 'an active, unexpired, not used-up link is reported usable');

-- Req 14.17: sim_* rows leave counts and percentiles unchanged. The baseline is kept
-- in a transaction-local setting; the sim rows include one equal to the own scores
-- and several strictly lower, so any read of sim_* would change the result.
select set_config('test.feedback_baseline',
  public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7)::text, true);
reset role;
with p as (
  insert into public.sim_personas (run_id, latent_params, sampling_seed)
  select '44444444-4444-4444-4444-444444444444', jsonb_build_object('trait', g), g
    from generate_series(1, 5) g
  returning id, sampling_seed
)
insert into public.sim_responses (run_id, persona_id, answers, dimension_scores)
select '44444444-4444-4444-4444-444444444444', p.id, '{"i1":1,"i2":1}',
       case when p.sampling_seed = 1 then jsonb_build_object('d1', 3, 'd2', 10::numeric / 3)
            else '{"d1":0,"d2":0}'::jsonb end
  from p;
set local role service_role;
select is(public.respondent_feedback('tok-ok', '{"d1":3,"d2":3.3333333333333335}', 7),
  current_setting('test.feedback_baseline')::jsonb,
  'sim_* rows leave the counts and percentiles unchanged');

-- Req 14.5: unknown token and unpublished scale return no result.
select is(public.respondent_feedback('tok-unknown', '{"d1":3}', 1), null::jsonb,
  'an unknown token returns no result');
select is(public.respondent_feedback('tok-draft', '{"d1":3}', 1), null::jsonb,
  'a token of an unpublished scale returns no result');

-- Req 14.6, 14.8: closed links of a published scale still return a result, not usable.
select is(public.respondent_feedback('tok-inactive', '{"d1":3,"d2":3.3333333333333335}', 7) -> 'share_token_usable',
  'false'::jsonb, 'an inactive link returns a result with share_token_usable = false');
select is(public.respondent_feedback('tok-expired', '{"d1":3,"d2":3.3333333333333335}', 7) -> 'share_token_usable',
  'false'::jsonb, 'an expired link returns a result with share_token_usable = false');
select is(public.respondent_feedback('tok-used', '{"d1":3,"d2":3.3333333333333335}', 7) -> 'share_token_usable',
  'false'::jsonb, 'a used-up link returns a result with share_token_usable = false');

-- Req 14.4: null p_min_n.
select throws_like($$select public.respondent_feedback('tok-ok', '{"d1":3}', null)$$,
  '%p_min_n%', 'a null p_min_n raises an error naming p_min_n');

-- Req 14.13: Comparison_Count 0. TEST ONLY p_min_n 0, so only the zero-count rule applies.
select is(public.respondent_feedback('tok-single', '{"d1":2}', 0)
          - 'catalog_link_token' - 'share_token_usable',
  '{"total_response_count":1,"comparison_count":0,"percentiles":null}'::jsonb,
  'comparison_count 0 returns null percentiles');

-- Req 14.10: no Own_Response_Row.
select throws_like($$select public.respondent_feedback('tok-ok', '{"d1":2.5}', 1)$$,
  '%p_scores%', 'scores matching no human response raise an error naming p_scores');

-- Req 14.16: bad p_scores names the offending key.
select throws_like($$select public.respondent_feedback('tok-ok', '{"dX":3}', 1)$$,
  '%dX%', 'a key that is not a dimension name raises an error naming the key');
select throws_like($$select public.respondent_feedback('tok-ok', '{"d1":"3"}', 1)$$,
  '%d1%', 'a non-numeric value raises an error naming the key');

reset role;
select * from finish();
rollback;
