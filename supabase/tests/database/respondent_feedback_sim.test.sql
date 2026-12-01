-- ui-shell task 3.7: pgTAP property test for simulated-row isolation.
-- Feature: ui-shell, Property 8: Simulated rows never change the counts.
-- **Validates: Requirements 14.16, 14.17, 9.16**
--
-- For any human-response set and any additional rows in sim_* tables,
-- respondent_feedback returns the same total_response_count, comparison_count
-- and percentiles as without the simulated rows.
--
-- Generator: seeded with setseed(0.81). 150 cases. Each case is its own
-- synthetic published scale with 1 to 3 dimensions, 1 to 15 human responses
-- and one pipeline run linked to the scale. Human scores are drawn from
-- {0, 1/3, 2/3, ..., 4} as unrounded numerics; the submitted score is the
-- stored dimension_scores of one randomly chosen human row. The function is
-- called once before any simulated row exists (baseline). Then each case gets
-- 0 to 40 simulated sets (every 10th case gets 0): one sim_personas row, one
-- sim_responses row with dimension_scores on the scale's dimension names and
-- one sim_cfa_rehearsals row per set. Simulated scores are drawn from the same
-- range plus values below and above it, and every 3rd simulated response copies
-- the submitted score exactly, so any read of sim_responses would move the
-- counts, the Own_Response_Row match or the strictly-lower counts. The function
-- is then called again with the same inputs and the two results are compared.
-- p_min_n values are TEST ONLY fixture integers (0 to n + 2), so some cases
-- return percentiles and some return null; they are not owner decisions.
-- On failure the case inputs and both results are printed with diag().
begin;
select plan(9);

-- TEST ONLY: one synthetic Creator who owns the pipeline runs.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', 'creator-sim-feedback@example.invalid');

-- TEST ONLY: generated cases.
select setseed(0.81);
create temp table sim_cases as
  select g as case_id,
         ('00000000-0000-4000-8008-' || lpad(g::text, 12, '0'))::uuid as scale_id,
         ('00000000-0000-4000-8088-' || lpad(g::text, 12, '0'))::uuid as run_id,
         'tok-sim-feedback-' || g as token,
         1 + floor(random() * 3)::int as k,
         1 + floor(random() * 15)::int as n,
         random() as min_n_pick,               -- TEST ONLY fixture integer source
         random() as own_pick,
         case when g % 10 = 0 then 0 else 1 + floor(random() * 40)::int end as sim_sets
    from generate_series(1, 150) g;

-- Synthetic scales (TEST ONLY texts, labeled options), one share link each.
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
select c.scale_id, 'Synthetic sim feedback ' || c.case_id, 'synthetic construct', 'external', 'published', 'open',
       (select jsonb_agg(jsonb_build_object('id', 'i' || d, 'text', 'TEST ONLY item ' || d, 'dimension', 'd' || d))
          from generate_series(1, c.k) d),
       (select jsonb_agg(jsonb_build_object('name', 'd' || d)) from generate_series(1, c.k) d),
       jsonb_build_object('min_option', 0, 'max_option', 4,
         'options', (select jsonb_agg(jsonb_build_object('value', v, 'label', 'TEST ONLY ' || v))
                       from generate_series(0, 4) v))
  from sim_cases c;
insert into public.share_links (scale_id, token)
select scale_id, token from sim_cases;

-- One pipeline run per case, linked to the case's scale.
insert into public.pipeline_runs (id, creator_id, scale_id, creator_role)
select run_id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', scale_id, 'scientist'
  from sim_cases;

-- Synthetic human responses: n rows per case, k dimension scores per row.
-- (The "where r.r > 0" correlates the subquery so each row draws new scores.)
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select c.scale_id, '{}'::jsonb,
       (select jsonb_object_agg('d' || d, round((random() * 12)::numeric) / 3)
          from generate_series(1, c.k) d where r.r > 0),
       'research'
  from sim_cases c
  cross join lateral generate_series(1, c.n) r(r);

-- Submitted scores and the TEST ONLY p_min_n per case.
create temp table sim_inputs as
  select c.*,
         floor(c.min_n_pick * (c.n + 3))::int as min_n,   -- TEST ONLY fixture integer
         (select h.dimension_scores
            from public.human_responses h
           where h.scale_id = c.scale_id
           order by h.id
          offset floor(c.own_pick * c.n)::int limit 1) as p_scores
    from sim_cases c;

create temp table sim_results (case_id int, phase text, result jsonb, err text);
grant select on sim_inputs to service_role;
grant insert, select on sim_results to service_role;

-- Baseline: no simulated row exists yet.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  c record;
  v_res jsonb;
begin
  for c in select * from sim_inputs order by case_id loop
    begin
      v_res := public.respondent_feedback(c.token, c.p_scores, c.min_n);
      insert into sim_results values (c.case_id, 'before', v_res, null);
    exception when others then
      insert into sim_results values (c.case_id, 'before', null, sqlerrm);
    end;
  end loop;
end;
$$;
reset role;

-- Simulated sets: sim_sets per case, one persona, response and rehearsal each.
do $$
declare
  c record;
  i int;
  pid uuid;
  v_scores jsonb;
begin
  for c in select * from sim_inputs order by case_id loop
    for i in 1..c.sim_sets loop
      insert into public.sim_personas (run_id, latent_params, sampling_seed)
      values (c.run_id, jsonb_build_object('trait', random()), (random() * 1000000)::bigint)
      returning id into pid;
      if i % 3 = 0 then
        v_scores := c.p_scores;
      else
        -- -1 to 5 in thirds: below, inside and above the human score range.
        select jsonb_object_agg('d' || d, (round((random() * 18)::numeric) - 3) / 3)
          into v_scores
          from generate_series(1, c.k) d;
      end if;
      insert into public.sim_responses (run_id, persona_id, answers, dimension_scores)
      values (c.run_id, pid,
              (select jsonb_object_agg('i' || d, floor(random() * 5)::int) from generate_series(1, c.k) d),
              v_scores);
      insert into public.sim_cfa_rehearsals (run_id, label_text, results)
      values (c.run_id, 'TEST ONLY label', jsonb_build_object('x', random()));
    end loop;
  end loop;
end;
$$;

-- After: same inputs, simulated rows present.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  c record;
  v_res jsonb;
begin
  for c in select * from sim_inputs order by case_id loop
    begin
      v_res := public.respondent_feedback(c.token, c.p_scores, c.min_n);
      insert into sim_results values (c.case_id, 'after', v_res, null);
    exception when others then
      insert into sim_results values (c.case_id, 'after', null, sqlerrm);
    end;
  end loop;
end;
$$;
reset role;

create temp table sim_check as
  select i.case_id, i.k, i.n, i.min_n, i.sim_sets, i.p_scores,
         b.result as before_result, b.err as before_err,
         a.result as after_result, a.err as after_err
    from sim_inputs i
    join sim_results b on b.case_id = i.case_id and b.phase = 'before'
    join sim_results a on a.case_id = i.case_id and a.phase = 'after';

select is((select count(*)::int from sim_check), 150, 'fixture: 150 generated cases');
select ok((select count(*) from sim_check where sim_sets > 0) > 100
          and (select count(*) from sim_check where sim_sets = 0) > 0
          and (select count(*) from sim_check where before_result -> 'percentiles' <> 'null'::jsonb) > 50
          and (select count(*) from sim_check where before_result -> 'percentiles' = 'null'::jsonb) > 0,
  'fixture: cases with and without simulated rows, and with and without percentiles, are all generated');
select is((select count(*)::int from public.sim_responses r join sim_inputs i on i.run_id = r.run_id),
          (select sum(sim_sets)::int from sim_inputs),
  'fixture: every generated simulated response was inserted');

select diag(format('Property 8 counterexample: case=%s k=%s n=%s min_n=%s sim_sets=%s p_scores=%s before=%s before_error=%s after=%s after_error=%s',
                   case_id, k, n, min_n, sim_sets, p_scores, before_result, before_err, after_result, after_err))
  from sim_check
 where before_err is not null or after_err is not null
    or before_result is null or after_result is null
    or (after_result -> 'total_response_count') is distinct from (before_result -> 'total_response_count')
    or (after_result -> 'comparison_count') is distinct from (before_result -> 'comparison_count')
    or (after_result -> 'percentiles') is distinct from (before_result -> 'percentiles')
    or (before_result ->> 'total_response_count')::int is distinct from n;

select is((select count(*)::int from sim_check
            where before_err is null and after_err is null
              and before_result is not null and after_result is not null), 150,
  'P8: every case returns a result before and after the simulated rows');
select is((select count(*)::int from sim_check
            where (before_result ->> 'total_response_count')::int is distinct from n), 0,
  'P8: total_response_count equals the number of human responses (Req 9.16)');
select is((select count(*)::int from sim_check
            where (after_result -> 'total_response_count') is distinct from (before_result -> 'total_response_count')), 0,
  'P8: simulated rows leave total_response_count unchanged (Req 9.16)');
select is((select count(*)::int from sim_check
            where (after_result -> 'comparison_count') is distinct from (before_result -> 'comparison_count')), 0,
  'P8: simulated rows leave comparison_count unchanged');
select is((select count(*)::int from sim_check
            where (after_result -> 'percentiles') is distinct from (before_result -> 'percentiles')), 0,
  'P8: simulated rows leave every percentile unchanged');

-- Req 14.17: the function body names no sim_ table.
select is(
  (select count(*)::int
     from pg_catalog.pg_proc p
    where p.proname = 'respondent_feedback'
      and p.pronamespace = 'public'::regnamespace
      and p.prosrc ~* 'sim_'),
  0, 'P8: respondent_feedback reads no sim_ table (Req 14.17)');

select * from finish();
rollback;
