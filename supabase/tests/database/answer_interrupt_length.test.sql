-- interviewer-agent task 4.3 / Req 8.4-8.10, 8.12: answer_interrupt length limit (examples).
-- Synthetic fixtures only. TEST ONLY: the limit 5 passed below is a test value, never an owner
-- decision; the SQL holds no number. interrupts.options is a nullable jsonb array.
begin;
select plan(20);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

-- Runs a1..a7 are awaiting_input, one per case (a successful answer queues its run).
insert into public.pipeline_runs (id, creator_id, creator_role, status)
select ('00000000-0000-0000-0000-0000000000a' || n)::uuid, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input'
  from generate_series(1, 7) as n;

-- b1 at limit, b2 over limit, b3 non-string, b4 option question with a long option,
-- b5 multibyte at limit, b6 null limit, b7 option question with a refused option.
insert into public.interrupts (id, run_id, stage, target_role, question, options)
select ('00000000-0000-0000-0000-0000000000b' || n)::uuid, ('00000000-0000-0000-0000-0000000000a' || n)::uuid,
       'synthetic_stage', 'scientist', 'q' || n || '?',
       case n when 4 then '["a long option text well over the limit"]'::jsonb
              when 7 then '["yes","no"]'::jsonb
              else null end
  from generate_series(1, 7) as n;

-- The old two-parameter signature no longer exists (Req 8.4).
select hasnt_function('public', 'answer_interrupt', array['uuid', 'jsonb'], 'the old answer_interrupt(uuid, jsonb) is gone');

select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

-- At the limit (5 characters) is stored (Req 8.5).
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"abcde"'::jsonb, 5),
  '{"result":"answered"}'::jsonb, 'a free-text answer at the limit is accepted');

-- One character over the limit is refused (Req 8.5, 8.7).
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b2', '"abcdef"'::jsonb, 5),
  '{"refusal":"answer_refused_too_long"}'::jsonb, 'a free-text answer one character over the limit is refused');

-- Non-string free text is refused with the existing code (Req 8.8).
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b3', '42'::jsonb, 5),
  '{"refusal":"answer_refused_invalid_option"}'::jsonb, 'a number as free-text answer is refused as invalid');
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b3', '{"a":"b"}'::jsonb, 5),
  '{"refusal":"answer_refused_invalid_option"}'::jsonb, 'an object as free-text answer is refused as invalid');

-- A null limit raises and stores nothing (Req 8.9).
select throws_ok(
  $$select public.answer_interrupt('00000000-0000-0000-0000-0000000000b6', '"abc"'::jsonb, null)$$,
  '22004', null, 'a null limit raises 22004');

-- Option question: a long option is accepted, no length check (Req 8.6).
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b4', '"a long option text well over the limit"'::jsonb, 5),
  '{"result":"answered"}'::jsonb, 'an option longer than the limit is accepted for an option question');

-- Characters, not bytes (Req 8.10): five two-byte characters.
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b5', to_jsonb(repeat(chr(233), 5)), 5),
  '{"result":"answered"}'::jsonb, 'the limit counts characters, not bytes');

-- Existing refusal codes are unchanged (Req 8.12).
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b7', '"maybe"'::jsonb, 5),
  '{"refusal":"answer_refused_invalid_option"}'::jsonb, 'an answer outside the set options still gives invalid_option');
select is(public.answer_interrupt('99999999-9999-9999-9999-999999999999', '"abc"'::jsonb, 5),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'an unknown interrupt still gives not_awaiting');
reset role;

-- State after each case: a refused answer stores nothing and leaves the run awaiting_input.
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('"abcde"'::jsonb, true, 'queued'::text)$$,
  'the answer at the limit is stored and the run is queued');
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b2'$$,
  $$values (null::jsonb, false, 'awaiting_input'::text)$$,
  'the over-long answer stored nothing and the run stays awaiting_input');
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b3'$$,
  $$values (null::jsonb, false, 'awaiting_input'::text)$$,
  'the non-string answers stored nothing and the run stays awaiting_input');
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b6'$$,
  $$values (null::jsonb, false, 'awaiting_input'::text)$$,
  'the null-limit call stored nothing and the run stays awaiting_input');
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b7'$$,
  $$values (null::jsonb, false, 'awaiting_input'::text)$$,
  'the refused option stored nothing and the run stays awaiting_input');

-- Property 11 (Req 8.5, 8.10, 8.14): a free-text answer is stored exactly when char_length <= limit.
-- TEST ONLY: seed 0.42 and the limits 1..20 are test values, not owner decisions. The loop is fixed by
-- setseed(), so a failure reproduces; every failing case is printed with its answer, limit and result.
-- Strings mix ASCII with 2-, 3- and 4-byte characters; lengths run from limit-3 to limit+3 so each
-- case sits at or next to the boundary.
select setseed(0.42);

create temp table prop_cases (
  n int primary key, run_id uuid, interrupt_id uuid, answer text, lim int, result jsonb);
grant all on prop_cases to authenticated;

insert into prop_cases (n, run_id, interrupt_id, lim, answer)
select n,
       ('00000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid,
       ('00000000-0000-0000-0002-' || lpad(n::text, 12, '0'))::uuid,
       lim,
       coalesce((select string_agg((array['a', 'b', ' ', chr(233), chr(8364), chr(128512), chr(20013)])[1 + floor(random() * 7)::int], '')
                   from generate_series(1, greatest(0, lim + off))), '')
  from (select n, 1 + floor(random() * 20)::int as lim, floor(random() * 7)::int - 3 as off
          from generate_series(1, 300) as n) g;

insert into public.pipeline_runs (id, creator_id, creator_role, status)
select run_id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input' from prop_cases;
insert into public.interrupts (id, run_id, stage, target_role, question, options)
select interrupt_id, run_id, 'synthetic_stage', 'scientist', 'q?', null from prop_cases;

select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
update prop_cases set result = public.answer_interrupt(interrupt_id, to_jsonb(answer), lim);
reset role;

select ok((select count(*) from prop_cases where char_length(answer) <= lim) > 20
      and (select count(*) from prop_cases where char_length(answer) > lim) > 20,
  'the loop covers both accepted and refused answers');
select ok((select count(*) from prop_cases where octet_length(answer) > lim and char_length(answer) <= lim) > 0,
  'the loop includes multibyte answers whose bytes exceed the limit but whose characters do not');
select ok((select count(*) from prop_cases where char_length(answer) = lim) > 0
      and (select count(*) from prop_cases where char_length(answer) = lim + 1) > 0,
  'the loop hits the boundary on both sides');

select is_empty(
  $$select n, answer, lim, char_length(answer) as chars, result from prop_cases
     where result is distinct from case when char_length(answer) <= lim
             then '{"result":"answered"}'::jsonb
             else '{"refusal":"answer_refused_too_long"}'::jsonb end$$,
  'property: the result is answered exactly when char_length <= limit');

select is_empty(
  $$select p.n, p.answer, p.lim, i.answer as stored, r.status::text as run_status
      from prop_cases p
      join public.interrupts i on i.id = p.interrupt_id
      join public.pipeline_runs r on r.id = p.run_id
     where not (case when char_length(p.answer) <= p.lim
                  then i.answer = to_jsonb(p.answer) and i.answered_at is not null and r.status::text = 'queued'
                  else i.answer is null and i.answered_at is null and r.status::text = 'awaiting_input' end)$$,
  'property: the answer is stored exactly when within the limit, otherwise nothing is stored and the run stays awaiting_input');

select * from finish();
rollback;
