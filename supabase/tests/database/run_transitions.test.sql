-- pipeline-skeleton task 3.11: status-transition trigger on pipeline_runs.
-- Synthetic fixtures, TEST ONLY values. Runs as service_role inside a
-- rolled-back transaction.
--
-- How the cause setting's scope is checked: set_config(..., is_local = true)
-- lasts until the end of the transaction, and pgTAP runs the whole file in one
-- transaction. A savepoint cannot be used because rolling it back would also
-- discard pgTAP's own result rows. So each cause-gated RPC runs inside a DO
-- block whose inner BEGIN ... EXCEPTION block is a subtransaction: it calls
-- the RPC, records what it saw, and raises a sentinel error. The rollback of
-- the subtransaction ends the scope of the transaction-local setting, and the
-- value is read again after it. Observations go to a temp table, written
-- after the rollback.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'creator-a@example.invalid');

create temp table grid (from_status text, to_status text, outcome text);
create temp table obs (k text primary key, v text);
grant all on grid to service_role;
grant all on obs to service_role;

set local role service_role;

-- ===== A. Every (from, to) pair by plain UPDATE =====
-- outcome 'ok' = accepted, otherwise the SQLSTATE of the rejection.
do $$
declare
  v_statuses text[] := array['queued','running','awaiting_input','succeeded','failed','cancelled'];
  v_from text;
  v_to text;
  v_id uuid;
  v_outcome text;
begin
  foreach v_from in array v_statuses loop
    foreach v_to in array v_statuses loop
      insert into public.pipeline_runs (creator_id, creator_role, status)
      values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', v_from::public.pipeline_status)
      returning id into v_id;
      begin
        update public.pipeline_runs set status = v_to::public.pipeline_status where id = v_id;
        v_outcome := 'ok';
      exception when others then
        v_outcome := sqlstate;
      end;
      insert into grid values (v_from, v_to, v_outcome);
    end loop;
  end loop;
end;
$$;

select is((select count(*)::int from grid), 36, 'the grid covers all 36 status pairs');

-- Expected table typed from Requirement 2.1. Cause-gated pairs
-- (running -> queued, awaiting_input -> queued) are rejected by a plain UPDATE.
-- An unchanged status is not a transition and is accepted.
select results_eq(
  $$select from_status, to_status, outcome from grid order by from_status, to_status$$,
  $$select s.f, s.t,
           case when s.f = s.t
                  or (s.f, s.t) in (
                    ('queued','running'), ('queued','cancelled'),
                    ('running','awaiting_input'), ('running','succeeded'),
                    ('running','failed'), ('running','cancelled'),
                    ('awaiting_input','cancelled'))
                then 'ok' else '23514' end
      from (select a.f, b.t
              from unnest(array['queued','running','awaiting_input','succeeded','failed','cancelled']) as a(f)
              cross join unnest(array['queued','running','awaiting_input','succeeded','failed','cancelled']) as b(t)) s
     order by s.f, s.t$$,
  'plain UPDATE accepts exactly the Requirement 2.1 transitions; every other pair, including any change out of a terminal status, raises 23514');

-- ===== B. Cause-gated transitions by plain UPDATE =====
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running'),
  ('00000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input');

select throws_ok(
  $$update public.pipeline_runs set status = 'queued' where id = '00000000-0000-0000-0000-0000000000a1'$$,
  '23514', 'transition running -> queued requires cause abandon',
  'running -> queued by plain UPDATE raises');
select throws_ok(
  $$update public.pipeline_runs set status = 'queued' where id = '00000000-0000-0000-0000-0000000000a2'$$,
  '23514', 'transition awaiting_input -> queued requires cause answer',
  'awaiting_input -> queued by plain UPDATE raises');

-- ===== C. running -> queued through abandon_run =====
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000b1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'running');
insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
values ('00000000-0000-0000-0000-0000000000b1', 'w1', null, now());

do $$
declare
  v_ret boolean;
  v_status text;
  v_in text;
  v_out text;
begin
  begin
    select public.abandon_run('00000000-0000-0000-0000-0000000000b1', 'w1', null,
      '{"nextStage":"interviewer"}'::jsonb) into v_ret;
    select status::text into v_status from public.pipeline_runs
      where id = '00000000-0000-0000-0000-0000000000b1';
    v_in := coalesce(nullif(current_setting('pipeline.transition_cause', true), ''), 'unset');
    raise exception 'rollback' using errcode = 'P9999';
  exception when sqlstate 'P9999' then
    null;
  end;
  v_out := coalesce(nullif(current_setting('pipeline.transition_cause', true), ''), 'unset');
  insert into obs values
    ('abandon_ret', v_ret::text), ('abandon_status', v_status),
    ('abandon_cause_in', v_in), ('abandon_cause_out', v_out);
end;
$$;

select is((select v from obs where k = 'abandon_ret'), 'true', 'abandon_run returned true');
select is((select v from obs where k = 'abandon_status'), 'queued', 'abandon_run moved running -> queued');
select is((select v from obs where k = 'abandon_cause_in'), 'abandon',
  'abandon_run set the transition cause to abandon');
select is((select v from obs where k = 'abandon_cause_out'), 'unset',
  'the transition cause is unset again once the transaction scope ends');

-- ===== D. awaiting_input -> queued through answer_interrupt =====
insert into public.pipeline_runs (id, creator_id, creator_role, status) values
  ('00000000-0000-0000-0000-0000000000c1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'scientist', 'awaiting_input');
insert into public.interrupts (id, run_id, stage, target_role, question, options) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1',
   'stage_x', 'scientist', 'Q?', '["continue"]'::jsonb);

do $$
declare
  v_ret jsonb;
  v_status text;
  v_in text;
  v_out text;
begin
  begin
    set local role authenticated;
    perform set_config('request.jwt.claims',
      '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
    select public.answer_interrupt('00000000-0000-0000-0000-0000000000c2', '"continue"'::jsonb, 100)
      into v_ret;
    select status::text into v_status from public.pipeline_runs
      where id = '00000000-0000-0000-0000-0000000000c1';
    v_in := coalesce(nullif(current_setting('pipeline.transition_cause', true), ''), 'unset');
    raise exception 'rollback' using errcode = 'P9999';
  exception when sqlstate 'P9999' then
    null;
  end;
  v_out := coalesce(nullif(current_setting('pipeline.transition_cause', true), ''), 'unset');
  insert into obs values
    ('answer_ret', v_ret ->> 'result'), ('answer_status', v_status),
    ('answer_cause_in', v_in), ('answer_cause_out', v_out);
end;
$$;

select is((select v from obs where k = 'answer_ret'), 'answered', 'answer_interrupt returned answered');
select is((select v from obs where k = 'answer_status'), 'queued', 'answer_interrupt moved awaiting_input -> queued');
select is((select v from obs where k = 'answer_cause_in'), 'answer',
  'answer_interrupt set the transition cause to answer');
select is((select v from obs where k = 'answer_cause_out'), 'unset',
  'the transition cause is unset again once the transaction scope ends (answer)');

select finish();
rollback;
