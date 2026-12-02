-- Task 3.12 / Req 6.4, 6.11, 6.12, 6.13, 6.14, 16.8: answer_interrupt.
-- Synthetic fixtures only. interrupts.options is a nullable jsonb column (a JSON array of
-- allowed answers when set), so the option tests store options as a jsonb array.
begin;
-- TEST ONLY: the length limit passed as the third argument (100) is a test value, not an owner decision.
select plan(14);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

-- R1: awaiting, set options. R2: awaiting, free text. R3: running. R4: awaiting, interrupt already answered.
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input'),
  ('00000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input'),
  ('00000000-0000-0000-0000-0000000000a3', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000a4', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input');

insert into public.interrupts (id, run_id, stage, target_role, question, options) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'synthetic_stage', 'scientist', 'q1?', '["yes","no"]'::jsonb),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'synthetic_stage', 'scientist', 'q2?', null),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a3', 'synthetic_stage', 'scientist', 'q3?', null);
insert into public.interrupts (id, run_id, stage, target_role, question, options, answer, answered_at) values
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000a4', 'synthetic_stage', 'scientist', 'q4?', null,
   '"earlier"'::jsonb, '2026-01-01T00:00:00Z');

-- 1. anon is denied EXECUTE.
set local role anon;
select throws_ok(
  $$select public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"yes"'::jsonb, 100)$$,
  '42501', null, 'anon cannot call answer_interrupt');
reset role;

-- Creator B: not-awaiting result, nothing changes.
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"yes"'::jsonb, 100),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'Creator B gets the not-awaiting result for a foreign interrupt');
select is(public.answer_interrupt('99999999-9999-9999-9999-999999999999', '"yes"'::jsonb, 100),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'an unknown interrupt id gives the same result as Creator B''s call');
reset role;
select results_eq(
  $$select answer, answered_at, (select status::text from public.pipeline_runs where id = '00000000-0000-0000-0000-0000000000a1')
      from public.interrupts where id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values (null::jsonb, null::timestamptz, 'awaiting_input'::text)$$,
  'Creator B''s refused calls changed nothing');

-- Creator A refusals.
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b3', '"x"'::jsonb, 100),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'an answer on a run that is not awaiting_input is refused');
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b4', '"x"'::jsonb, 100),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'an answer on an already answered interrupt is refused');
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"maybe"'::jsonb, 100),
  '{"refusal":"answer_refused_invalid_option"}'::jsonb, 'an answer outside the set options is refused');
reset role;
select results_eq(
  $$select i.id::text, i.answer, i.answered_at is null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b3',
                    '00000000-0000-0000-0000-0000000000b4')
     order by i.id$$,
  $$values ('00000000-0000-0000-0000-0000000000b1'::text, null::jsonb, true, 'awaiting_input'::text),
           ('00000000-0000-0000-0000-0000000000b3'::text, null::jsonb, true, 'running'::text),
           ('00000000-0000-0000-0000-0000000000b4'::text, '"earlier"'::jsonb, false, 'awaiting_input'::text)$$,
  'every refusal by Creator A changed nothing');

-- Creator A success with a set option.
set local role authenticated;
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"yes"'::jsonb, 100),
  '{"result":"answered"}'::jsonb, 'Creator A answers an open interrupt with a listed option');
reset role;
select results_eq(
  $$select i.answer, i.answered_at is not null, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('"yes"'::jsonb, true, 'queued'::text)$$,
  'the answer and answered_at are stored and the run is queued');

-- A second answer to the same interrupt is refused and keeps the first answer.
set local role authenticated;
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b1', '"no"'::jsonb, 100),
  '{"refusal":"answer_refused_not_awaiting"}'::jsonb, 'a second answer to the same interrupt is refused');
reset role;
select is((select answer from public.interrupts where id = '00000000-0000-0000-0000-0000000000b1'),
  '"yes"'::jsonb, 'the first answer is kept');

-- Free text when options is null.
set local role authenticated;
select is(public.answer_interrupt('00000000-0000-0000-0000-0000000000b2', '"any free text"'::jsonb, 100),
  '{"result":"answered"}'::jsonb, 'a free-text answer is accepted when options is null');
reset role;
select results_eq(
  $$select i.answer, r.status::text
      from public.interrupts i join public.pipeline_runs r on r.id = i.run_id
     where i.id = '00000000-0000-0000-0000-0000000000b2'$$,
  $$values ('"any free text"'::jsonb, 'queued'::text)$$,
  'the free-text answer is stored and the run is queued');

select * from finish();
rollback;
