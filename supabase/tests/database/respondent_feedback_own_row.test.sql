-- ui-shell task 3.6: pgTAP property test for own-response exclusion.
-- Feature: ui-shell, Property 7: Own response excluded from comparison.
-- **Validates: Requirements 14.7, 14.10**
--
-- For any set of human responses of a scale and a submitted score that matches
-- one stored row, respondent_feedback returns comparison_count = N - 1, where N
-- is total_response_count (exactly one Own_Response_Row removed). A submitted
-- score that matches no stored row raises the error that names p_scores.
--
-- Generator: seeded with setseed(0.37). 150 cases. Each case is its own
-- synthetic published scale with 1 to 3 dimensions and 0 to 12 human responses.
-- Scores are drawn from {0, 1/3, 2/3, ..., 4} as unrounded numerics (for example
-- 0.33333333333333333333), so ties with the own row are frequent and the stored
-- value is a non-terminating decimal. The submitted score is the stored
-- dimension_scores of one randomly chosen row. Every 10th case with N > 0
-- submits the empty object (any row is the own row, Glossary Own_Response_Row).
-- The non-matching score sets the first dimension to 99.5, outside the generated
-- range. Cases with N = 0 have no own row and must raise the error.
-- p_min_n values are TEST ONLY fixture integers (0 to 15), not owner decisions.
-- On failure the case inputs and the returned result are printed with diag().
begin;
select plan(7);

-- TEST ONLY: generated cases.
select setseed(0.37);
create temp table own_cases as
  select g as case_id,
         ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as scale_id,
         'tok-own-row-' || g as token,
         1 + floor(random() * 3)::int as k,
         floor(random() * 13)::int as n,
         floor(random() * 16)::int as min_n,   -- TEST ONLY fixture integer
         random() as own_pick
    from generate_series(1, 150) g;

-- Synthetic scales (TEST ONLY texts, labeled options), one share link each.
insert into public.scales
  (id, name, construct_name, source_type, status, license_status, items, dimensions, response_format)
select c.scale_id, 'Synthetic own-row ' || c.case_id, 'synthetic construct', 'external', 'published', 'open',
       (select jsonb_agg(jsonb_build_object('id', 'i' || d, 'text', 'TEST ONLY item ' || d, 'dimension', 'd' || d))
          from generate_series(1, c.k) d),
       (select jsonb_agg(jsonb_build_object('name', 'd' || d)) from generate_series(1, c.k) d),
       jsonb_build_object('min_option', 0, 'max_option', 4,
         'options', (select jsonb_agg(jsonb_build_object('value', v, 'label', 'TEST ONLY ' || v))
                       from generate_series(0, 4) v))
  from own_cases c;
insert into public.share_links (scale_id, token)
select scale_id, token from own_cases;

-- Synthetic human responses: n rows per case, k dimension scores per row.
insert into public.human_responses (scale_id, answers, dimension_scores, data_policy)
select c.scale_id, '{}'::jsonb,
       (select jsonb_object_agg('d' || d, round((random() * 12)::numeric) / 3)
          from generate_series(1, c.k) d where r.r > 0),
       'research'
  from own_cases c
  cross join lateral generate_series(1, c.n) r(r);

-- Submitted scores: the stored dimension_scores of one random row.
create temp table own_inputs as
  select c.*,
         case
           when c.n = 0 then (select jsonb_object_agg('d' || d, 1) from generate_series(1, c.k) d)
           when c.case_id % 10 = 0 then '{}'::jsonb
           else (select h.dimension_scores
                   from public.human_responses h
                  where h.scale_id = c.scale_id
                  order by h.id
                 offset floor(c.own_pick * c.n)::int limit 1)
         end as own_scores
    from own_cases c;
alter table own_inputs add column miss_scores jsonb;
update own_inputs
   set miss_scores = own_scores || jsonb_build_object('d1', 99.5);

select is((select count(*)::int from own_inputs), 150, 'fixture: 150 generated cases');
select ok((select count(*) from own_inputs where n = 0) > 0 and (select count(*) from own_inputs where n > 1) > 100,
  'fixture: cases with no responses and with several responses are both generated');

create temp table own_results (case_id int, kind text, result jsonb, err text);
grant select on own_inputs to service_role;
grant insert, select on own_results to service_role;

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  c record;
  v_res jsonb;
begin
  for c in select * from own_inputs order by case_id loop
    begin
      v_res := public.respondent_feedback(c.token, c.own_scores, c.min_n);
      insert into own_results values (c.case_id, 'own', v_res, null);
    exception when others then
      insert into own_results values (c.case_id, 'own', null, sqlerrm);
    end;
    begin
      v_res := public.respondent_feedback(c.token, c.miss_scores, c.min_n);
      insert into own_results values (c.case_id, 'miss', v_res, null);
    exception when others then
      insert into own_results values (c.case_id, 'miss', null, sqlerrm);
    end;
  end loop;
end;
$$;
reset role;

create temp table own_check as
  select i.case_id, i.k, i.n, i.min_n, i.own_scores, i.miss_scores,
         o.result as own_result, o.err as own_err,
         m.result as miss_result, m.err as miss_err
    from own_inputs i
    join own_results o on o.case_id = i.case_id and o.kind = 'own'
    join own_results m on m.case_id = i.case_id and m.kind = 'miss';

-- Property 7, Req 14.7: matching score, N > 0.
select diag(format('Property 7 counterexample (own row): case=%s k=%s n=%s min_n=%s p_scores=%s result=%s error=%s',
                   case_id, k, n, min_n, own_scores, own_result, own_err))
  from own_check
 where n > 0
   and (own_err is not null
        or (own_result ->> 'total_response_count')::int is distinct from n
        or (own_result ->> 'comparison_count')::int is distinct from n - 1);

select is((select count(*)::int from own_check where n > 0 and own_err is null), (select count(*)::int from own_check where n > 0),
  'P7: every matching score returns a result');
select is((select count(*)::int from own_check
            where n > 0 and (own_result ->> 'total_response_count')::int is distinct from n), 0,
  'P7: total_response_count equals the number of human responses of the scale');
select is((select count(*)::int from own_check
            where n > 0 and (own_result ->> 'comparison_count')::int
                            is distinct from (own_result ->> 'total_response_count')::int - 1), 0,
  'P7: comparison_count equals total_response_count - 1 (exactly one own row removed)');

-- Property 7, Req 14.10: no Own_Response_Row raises the error naming p_scores.
select diag(format('Property 7 counterexample (no own row): case=%s k=%s n=%s p_scores=%s result=%s error=%s',
                   case_id, k, n, p_scores, result, err))
  from (select case_id, k, n, miss_scores as p_scores, miss_result as result, miss_err as err from own_check
        union all
        select case_id, k, n, own_scores, own_result, own_err from own_check where n = 0) x
 where err is distinct from 'p_scores matches no human response of the scale';

select is((select count(*)::int from own_check
            where miss_err is distinct from 'p_scores matches no human response of the scale'), 0,
  'P7: a score matching no stored row raises the error naming p_scores');
select is((select count(*)::int from own_check
            where n = 0 and own_err is distinct from 'p_scores matches no human response of the scale'), 0,
  'P7: a scale with no human responses has no own row and raises the error naming p_scores');

select * from finish();
rollback;
