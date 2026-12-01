-- ui-shell task 3.5: pgTAP property test for the percentile formula.
-- Feature: ui-shell, Property 6: Percentile formula.
-- **Validates: Requirements 14.12, 14.14, 14.15, 9.12**
--
-- For all comparison groups and submitted scores with comparison_count >= p_min_n
-- and comparison_count >= 1, respondent_feedback returns, per key of p_scores,
-- an integer floor(100 * strictly-lower count / comparison_count) in 0..100,
-- counting a tied score as not lower (the tied row stays in comparison_count).
--
-- Generator: seeded with setseed(0.66). 200 cases. Each case is its own
-- synthetic published scale with 1 to 3 dimensions and 2 to 25 human responses,
-- so the comparison group has 1 to 24 rows. Scores are drawn from
-- {0, 1/3, 2/3, ..., 4} as unrounded numerics, so ties with the submitted score
-- are frequent and stored values are non-terminating decimals. The submitted
-- score is the stored dimension_scores of one randomly chosen row. Every 8th
-- case adds one row scoring 4.5 on every dimension (above the generated range)
-- and submits it, so every other row is strictly lower and the expected
-- percentile is 100 (Req 14.14, 9.12). Every 5th case with more than one
-- dimension submits only the first dimension (one percentile per p_scores key).
-- p_min_n values are TEST ONLY fixture integers from 0 to comparison_count, so
-- every case returns percentiles; they are not owner decisions.
--
-- The oracle counts every stored row of the scale with a lower numeric score.
-- The Own_Response_Row equals the submitted score on every p_scores key, so it
-- is never strictly lower and the count over all rows equals the count over the
-- comparison group, whichever matching row the function removed.
-- On failure the case inputs, the expected and the returned result are printed
-- with diag().
begin;
select plan(9);

-- TEST ONLY: generated cases.
select setseed(0.66);
create temp table pct_cases as
  select g as case_id,
         ('00000000-0000-4000-8006-' || lpad(g::text, 12, '0'))::uuid as scale_id,
         'tok-pct-' || g as token,
         1 + floor(random() * 3)::int as k,
         2 + floor(random() * 24)::int as n_generated,
         (g % 8 = 0) as top_case,
         random() as min_n_pick,               -- TEST ONLY fixture integer source
         random() as own_pick
    from generate_series(1, 200) g;

-- Synthetic scales (TEST ONLY texts, labeled options), one share link each.
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
select c.scale_id, 'Synthetic percentile ' || c.case_id, 'synthetic construct', 'external', 'published', 'open',
       (select jsonb_agg(jsonb_build_object('id', 'i' || d, 'text', 'TEST ONLY item ' || d, 'dimension', 'd' || d))
          from generate_series(1, c.k) d),
       (select jsonb_agg(jsonb_build_object('name', 'd' || d)) from generate_series(1, c.k) d),
       jsonb_build_object('min_option', 0, 'max_option', 4,
         'options', (select jsonb_agg(jsonb_build_object('value', v, 'label', 'TEST ONLY ' || v))
                       from generate_series(0, 4) v))
  from pct_cases c;
insert into public.share_links (scale_id, token)
select scale_id, token from pct_cases;

-- Synthetic human responses: n_generated rows per case, k dimension scores per row.
-- (The "where r.r > 0" correlates the subquery so each row draws new scores.)
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select c.scale_id, '{}'::jsonb,
       (select jsonb_object_agg('d' || d, round((random() * 12)::numeric) / 3)
          from generate_series(1, c.k) d where r.r > 0),
       'research'
  from pct_cases c
  cross join lateral generate_series(1, c.n_generated) r(r);

-- Top cases: one extra row above the generated range on every dimension.
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select c.scale_id, '{}'::jsonb,
       (select jsonb_object_agg('d' || d, 4.5) from generate_series(1, c.k) d),
       'research'
  from pct_cases c
 where c.top_case;

-- Submitted scores and the TEST ONLY p_min_n per case.
create temp table pct_inputs as
  select c.*,
         c.n_generated + (case when c.top_case then 1 else 0 end) as n,
         floor(c.min_n_pick * (c.n_generated + (case when c.top_case then 1 else 0 end)))::int as min_n,
         case
           when c.top_case then (select jsonb_object_agg('d' || d, 4.5) from generate_series(1, c.k) d)
           else (select h.dimension_scores
                   from public.human_responses h
                  where h.scale_id = c.scale_id
                  order by h.id
                 offset floor(c.own_pick * c.n_generated)::int limit 1)
         end as full_scores
    from pct_cases c;
alter table pct_inputs add column p_scores jsonb;
update pct_inputs
   set p_scores = case when case_id % 5 = 0 and k > 1
                       then jsonb_build_object('d1', full_scores -> 'd1')
                       else full_scores end;

-- Oracle: per p_scores key, strictly-lower count, tie count and expected percentile.
create temp table pct_expected as
  select i.case_id, e.key as dim,
         (select count(*)::int from public.human_responses h
           where h.scale_id = i.scale_id
             and (h.dimension_scores ->> e.key)::numeric < (e.value #>> '{}')::numeric) as lower_count,
         (select count(*)::int from public.human_responses h
           where h.scale_id = i.scale_id
             and (h.dimension_scores ->> e.key)::numeric = (e.value #>> '{}')::numeric) - 1 as tie_count,
         i.n - 1 as comparison
    from pct_inputs i
    cross join lateral jsonb_each(i.p_scores) e;
alter table pct_expected add column expected int;
update pct_expected set expected = floor(100.0 * lower_count / comparison)::int;

select is((select count(*)::int from pct_inputs), 200, 'fixture: 200 generated cases');
select ok((select count(*) from pct_expected where tie_count > 0) > 50
          and (select count(*) from pct_expected where expected = 0) > 0
          and (select count(*) from pct_expected where expected = 100) > 0
          and (select count(*) from pct_expected where expected between 1 and 99) > 50,
  'fixture: ties, percentile 0, percentile 100 and values in between are all generated');

create temp table pct_results (case_id int, result jsonb, err text);
grant select on pct_inputs to service_role;
grant insert, select on pct_results to service_role;

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  c record;
  v_res jsonb;
begin
  for c in select * from pct_inputs order by case_id loop
    begin
      v_res := public.respondent_feedback(c.token, c.p_scores, c.min_n);
      insert into pct_results values (c.case_id, v_res, null);
    exception when others then
      insert into pct_results values (c.case_id, null, sqlerrm);
    end;
  end loop;
end;
$$;
reset role;

create temp table pct_check as
  select x.case_id, x.dim, x.lower_count, x.tie_count, x.comparison, x.expected,
         i.k, i.n, i.min_n, i.p_scores, r.result, r.err,
         r.result -> 'percentiles' -> x.dim as got
    from pct_expected x
    join pct_inputs i on i.case_id = x.case_id
    join pct_results r on r.case_id = x.case_id;

select diag(format('Property 6 counterexample: case=%s k=%s n=%s min_n=%s p_scores=%s dim=%s lower=%s ties=%s comparison=%s expected=%s got=%s result=%s error=%s',
                   case_id, k, n, min_n, p_scores, dim, lower_count, tie_count, comparison, expected, got, result, err))
  from pct_check
 where err is not null
    or jsonb_typeof(got) is distinct from 'number'
    or (got #>> '{}')::numeric is distinct from expected::numeric
    or (result ->> 'comparison_count')::int is distinct from comparison;

select is((select count(*)::int from pct_results where err is null and result is not null), 200,
  'P6: every case returns a result');
select is((select count(*)::int from pct_inputs i join pct_results r using (case_id)
            where (select array_agg(k order by k) from jsonb_object_keys(r.result -> 'percentiles') k)
                  is distinct from (select array_agg(k order by k) from jsonb_object_keys(i.p_scores) k)), 0,
  'P6: one percentile per p_scores key, no other key (Req 14.12)');
select is((select count(*)::int from pct_check
            where jsonb_typeof(got) is distinct from 'number'
               or (got #>> '{}')::numeric <> floor((got #>> '{}')::numeric)
               or (got #>> '{}')::numeric < 0 or (got #>> '{}')::numeric > 100), 0,
  'P6: every percentile is an integer from 0 to 100 (Req 14.14)');
select is((select count(*)::int from pct_check
            where (got #>> '{}')::numeric is distinct from expected::numeric), 0,
  'P6: every percentile equals floor(100 * strictly-lower / comparison_count) (Req 14.14)');
select is((select count(*)::int from pct_check
            where tie_count > 0 and (result ->> 'comparison_count')::int is distinct from comparison), 0,
  'P6: tied rows stay in comparison_count (Req 14.15)');
select is((select count(*)::int from pct_check
            where tie_count > 0 and (got #>> '{}')::numeric is distinct from expected::numeric), 0,
  'P6: tied rows are left out of the strictly-lower count (Req 14.15)');
select is((select count(*)::int from pct_check c join pct_inputs i using (case_id)
            where i.top_case and (c.got #>> '{}')::numeric is distinct from 100), 0,
  'P6: a score above every other row returns percentile 100 as an integer (Req 14.14, 9.12)');

select * from finish();
rollback;
