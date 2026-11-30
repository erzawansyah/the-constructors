-- Task 10.15 / Req 16.17: a Creator reads own pipeline rows and answers own unanswered interrupts.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'creator-b@example.invalid');

insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input');
insert into public.stage_results (run_id, stage_name, status) values
  ('11111111-1111-1111-1111-111111111111', 'synthetic_stage', 'succeeded');
insert into public.agent_decisions (run_id, stage, decision, rationale) values
  ('11111111-1111-1111-1111-111111111111', 'synthetic_stage', 'synthetic decision', 'synthetic rationale');
insert into public.dropped_items (run_id, item_ref, stage, reason) values
  ('11111111-1111-1111-1111-111111111111', 'item-1', 'synthetic_stage', 'synthetic reason');
insert into public.interrupts (id, run_id, stage, target_role, question) values
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'synthetic_stage', 'scientist', 'synthetic question?');

-- Creator A
select set_config('request.jwt.claims',
  json_build_object('sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'role', 'authenticated')::text, true);
set local role authenticated;

select is((select count(*)::int from public.pipeline_runs), 1, 'Creator A reads the owned run');
select is((select count(*)::int from public.stage_results), 1, 'Creator A reads the stage results');
select is((select count(*)::int from public.agent_decisions), 1, 'Creator A reads the decisions');
select is((select count(*)::int from public.dropped_items), 1, 'Creator A reads the dropped items');
select is((select count(*)::int from public.interrupts), 1, 'Creator A reads the interrupts');

select throws_ok(
  $$update public.interrupts set question = 'changed' where id = '22222222-2222-2222-2222-222222222222'$$,
  '42501', null, 'Creator A cannot change any field except the answer fields');
select throws_ok(
  $$update public.interrupts set answer = '{"choice":"x"}' where id = '22222222-2222-2222-2222-222222222222'$$,
  '42501', null, 'an answer without answered_at is rejected');
select lives_ok(
  $$update public.interrupts set answer = '{"choice":"x"}', answered_at = now()
     where id = '22222222-2222-2222-2222-222222222222'$$,
  'Creator A answers the unanswered interrupt');
select is((select answer from public.interrupts where id = '22222222-2222-2222-2222-222222222222'),
  '{"choice":"x"}'::jsonb, 'the answer is stored');
select is_empty(
  $$with u as (update public.interrupts set answer = '{"choice":"y"}', answered_at = now()
                where id = '22222222-2222-2222-2222-222222222222' returning 1) select * from u$$,
  'a second answer to an answered interrupt changes no row');
select is((select answer from public.interrupts where id = '22222222-2222-2222-2222-222222222222'),
  '{"choice":"x"}'::jsonb, 'the first answer is unchanged');
select throws_ok(
  $$insert into public.dropped_items (run_id, item_ref, stage, reason)
    values ('11111111-1111-1111-1111-111111111111', 'item-2', 'synthetic_stage', 'x')$$,
  '42501', null, 'Creator A cannot write other traceability rows');
reset role;

-- Creator B
select set_config('request.jwt.claims',
  json_build_object('sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.pipeline_runs) + (select count(*)::int from public.stage_results)
        + (select count(*)::int from public.agent_decisions) + (select count(*)::int from public.dropped_items)
        + (select count(*)::int from public.interrupts), 0,
  'Creator B reads no row of Creator A''s run');
select is_empty(
  $$with u as (update public.interrupts set answer = '{"choice":"z"}', answered_at = now() returning 1) select * from u$$,
  'Creator B cannot answer an interrupt of Creator A');
reset role;

select * from finish();
rollback;
