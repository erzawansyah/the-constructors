-- pipeline-skeleton, tasks 3.1 to 3.4: one migration file.
-- Spec: .kiro/specs/pipeline-skeleton/ (design "New migration").
-- Adds columns only; no existing column changes. No number or threshold in SQL.
-- Task 3.1: columns, CHECKs, worker_state, interrupts privilege change,
-- status-transition trigger. RPCs follow in the sections added by 3.2 to 3.4.

-- ---------------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------------

alter table public.pipeline_runs
  add column request_text text,
  add column early_end_outcome jsonb,
  add column failure_reason jsonb;

alter table public.stage_results
  add column is_stub boolean not null default false,
  add column loop_round integer not null default 0,
  add constraint stage_results_loop_round_check check (loop_round >= 0),
  add constraint stage_results_status_check check (
    status in (
      'running', 'succeeded', 'failed', 'asked',
      'ended_early', 'looped_back', 'abandoned', 'cancelled'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. worker_state side table (service_role only)
-- ---------------------------------------------------------------------------

create table public.worker_state (
  run_id uuid primary key references public.pipeline_runs (id) on delete cascade,
  -- claiming worker identity; null when unclaimed
  worker_id text,
  heartbeat_at timestamptz,
  cancel_requested boolean not null default false,
  claimed_at timestamptz
);

alter table public.worker_state enable row level security;
-- No policy: authenticated and anon can neither read nor write. service_role
-- bypasses RLS.

revoke all on public.worker_state from public, anon, authenticated;
grant select, insert, update, delete on public.worker_state to service_role;

-- ---------------------------------------------------------------------------
-- 3. interrupts: Creators no longer update directly (Requirement 6.15).
--    Answers go through the answer_interrupt RPC (task 3.4).
-- ---------------------------------------------------------------------------

revoke update (answer, answered_at) on public.interrupts from authenticated;
drop policy interrupts_answer_own_run on public.interrupts;
-- interrupts_select_own_run stays.

-- ---------------------------------------------------------------------------
-- 4. Status-transition trigger (SECURITY INVOKER, roles by current_user)
-- ---------------------------------------------------------------------------
-- Allowed (Requirement 2.1):
--   queued -> running | cancelled
--   running -> awaiting_input | succeeded | failed | cancelled | queued
--   awaiting_input -> queued | cancelled
-- running -> queued needs pipeline.transition_cause = 'abandon';
-- awaiting_input -> queued needs pipeline.transition_cause = 'answer'.
-- Only abandon_run and answer_interrupt set that transaction-local value.

create function public.enforce_pipeline_run_transition()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cause text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  -- Creator and anon sessions never change a status directly.
  if current_user in ('authenticated', 'anon') then
    raise exception 'pipeline run status cannot be changed by role %', current_user
      using errcode = '42501';
  end if;

  if old.status in ('succeeded', 'failed', 'cancelled') then
    raise exception 'pipeline run status % is final', old.status
      using errcode = '23514';
  end if;

  if not (
    (old.status = 'queued' and new.status in ('running', 'cancelled'))
    or (old.status = 'running' and new.status in
        ('awaiting_input', 'succeeded', 'failed', 'cancelled', 'queued'))
    or (old.status = 'awaiting_input' and new.status in ('queued', 'cancelled'))
  ) then
    raise exception 'pipeline run transition % -> % is not allowed',
      old.status, new.status
      using errcode = '23514';
  end if;

  v_cause := nullif(current_setting('pipeline.transition_cause', true), '');

  if old.status = 'running' and new.status = 'queued'
     and v_cause is distinct from 'abandon' then
    raise exception 'transition running -> queued requires cause abandon'
      using errcode = '23514';
  end if;

  if old.status = 'awaiting_input' and new.status = 'queued'
     and v_cause is distinct from 'answer' then
    raise exception 'transition awaiting_input -> queued requires cause answer'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_pipeline_run_transition()
  from public, anon, authenticated;

create trigger pipeline_runs_status_transition
  before update on public.pipeline_runs
  for each row execute function public.enforce_pipeline_run_transition();

-- ---------------------------------------------------------------------------
-- 5. Task 3.2: start_run, claim_next_run, sweep_stale_runs
-- ---------------------------------------------------------------------------
-- All SECURITY DEFINER, empty search_path, schema-qualified names. EXECUTE for
-- service_role only. No number in the SQL: limits and the timeout are parameters.

-- start_run: refusals return {"refusal": "<code>"} and write nothing.
create function public.start_run(
  p_creator_id uuid,
  p_request_text text,
  p_creator_role text,
  p_max_active integer,
  p_max_chars integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text;
  v_active integer;
  v_run_id uuid;
begin
  -- Guard against a caller bug; the action reads both limits through the
  -- config loader, which throws first. This is not a default.
  if p_max_active is null or p_max_chars is null then
    raise exception 'start_run: p_max_active and p_max_chars must not be null'
      using errcode = '22004';
  end if;
  if p_creator_id is null then
    raise exception 'start_run: p_creator_id must not be null'
      using errcode = '22004';
  end if;

  v_text := btrim(coalesce(p_request_text, ''), E' \t\r\n');

  if v_text = '' then
    return jsonb_build_object('refusal', 'empty');
  end if;

  if p_creator_role is null or p_creator_role not in ('scientist', 'business') then
    return jsonb_build_object('refusal', 'invalid_role');
  end if;

  if char_length(v_text) > p_max_chars then
    return jsonb_build_object('refusal', 'too_long');
  end if;

  -- Serialize concurrent starts by the same Creator; released at transaction end.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_creator_id::text, 0)
  );

  select count(*) into v_active
  from public.pipeline_runs r
  where r.creator_id = p_creator_id
    and r.status in ('queued', 'running', 'awaiting_input');

  if v_active >= p_max_active then
    return jsonb_build_object('refusal', 'active_limit');
  end if;

  insert into public.pipeline_runs (creator_id, creator_role, status, request_text)
  values (p_creator_id, p_creator_role::public.creator_role, 'queued', v_text)
  returning id into v_run_id;

  insert into public.worker_state (run_id) values (v_run_id);

  return jsonb_build_object('run_id', v_run_id);
end;
$$;

-- claim_next_run: oldest queued run, exactly one claimer under concurrency.
create function public.claim_next_run(p_worker_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
begin
  if p_worker_id is null or p_worker_id = '' then
    raise exception 'claim_next_run: p_worker_id must not be empty'
      using errcode = '22004';
  end if;

  select r.id into v_run_id
  from public.pipeline_runs r
  where r.status = 'queued'
  order by r.created_at, r.id
  limit 1
  for update skip locked;

  if v_run_id is null then
    return null;
  end if;

  update public.pipeline_runs
  set status = 'running',
      started_at = coalesce(started_at, now())
  where id = v_run_id;

  insert into public.worker_state (run_id, worker_id, heartbeat_at, claimed_at)
  values (v_run_id, p_worker_id, now(), now())
  on conflict (run_id) do update
    set worker_id = excluded.worker_id,
        heartbeat_at = excluded.heartbeat_at,
        claimed_at = excluded.claimed_at;

  return v_run_id;
end;
$$;

-- sweep_stale_runs: running runs with an old heartbeat become failed, or
-- cancelled when a Cancel_Request is recorded. Clears the worker identity so
-- the former worker's guarded RPCs become no-ops.
create function public.sweep_stale_runs(p_timeout_seconds integer)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_cancel boolean;
begin
  if p_timeout_seconds is null then
    raise exception 'sweep_stale_runs: p_timeout_seconds must not be null'
      using errcode = '22004';
  end if;

  -- Lock worker_state first, the same order the guarded worker RPCs use.
  for v_row in
    select ws.run_id, ws.cancel_requested, r.current_stage
    from public.worker_state ws
    join public.pipeline_runs r on r.id = ws.run_id
    where r.status = 'running'
      and ws.heartbeat_at < now() - pg_catalog.make_interval(secs => p_timeout_seconds)
    order by ws.run_id
    for update of ws skip locked
  loop
    v_cancel := v_row.cancel_requested;

    if v_cancel then
      update public.pipeline_runs
      set status = 'cancelled', finished_at = now()
      where id = v_row.run_id and status = 'running';
    else
      update public.pipeline_runs
      set status = 'failed',
          finished_at = now(),
          failure_reason = jsonb_build_object(
            'code', 'stale_heartbeat',
            'copy_key', 'pipeline_run.failed_stale',
            'stage', v_row.current_stage
          )
      where id = v_row.run_id and status = 'running';
    end if;

    if found then
      update public.stage_results
      set status = case when v_cancel then 'cancelled' else 'failed' end,
          finished_at = now()
      where run_id = v_row.run_id and status = 'running';

      update public.worker_state
      set worker_id = null
      where run_id = v_row.run_id;

      return next v_row.run_id;
    end if;
  end loop;

  return;
end;
$$;

revoke all on function public.start_run(uuid, text, text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.claim_next_run(text)
  from public, anon, authenticated;
revoke all on function public.sweep_stale_runs(integer)
  from public, anon, authenticated;

grant execute on function public.start_run(uuid, text, text, integer, integer)
  to service_role;
grant execute on function public.claim_next_run(text) to service_role;
grant execute on function public.sweep_stale_runs(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Task 3.3: guarded worker RPCs
-- ---------------------------------------------------------------------------
-- start_attempt, end_attempt, open_interrupt, abandon_run, finish_run,
-- append_config_snapshot. All SECURITY DEFINER, empty search_path,
-- schema-qualified names, EXECUTE for service_role only.
--
-- Worker guard: each function first locks the run's worker_state row
-- (for update), then requires worker_id = p_worker_id and run status
-- 'running'. When the check fails nothing changes and the function returns
-- false (start_attempt returns null). Lock order is worker_state, then
-- pipeline_runs, the same order sweep_stale_runs uses.
-- Argument validation runs before the guard, so a caller bug raises and
-- changes nothing.

-- start_attempt: insert the running stage_results row; null when the guard fails.
create function public.start_attempt(
  p_run_id uuid,
  p_worker_id text,
  p_stage text,
  p_attempt integer,
  p_loop_round integer,
  p_is_stub boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
  v_attempt_id uuid;
begin
  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status into v_status
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return null;
  end if;

  insert into public.stage_results (run_id, stage_name, status, attempt, loop_round, is_stub, started_at)
  values (p_run_id, p_stage, 'running', p_attempt, p_loop_round, coalesce(p_is_stub, false), now())
  returning id into v_attempt_id;

  return v_attempt_id;
end;
$$;

-- end_attempt: set the attempt's final status; optionally write resume_state
-- and current_stage on the run. Never changes the run status.
create function public.end_attempt(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_status text,
  p_error_message text,
  p_resume_state jsonb,
  p_loop_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
begin
  if p_status is null or p_status not in (
    'succeeded', 'failed', 'asked', 'ended_early',
    'looped_back', 'abandoned', 'cancelled'
  ) then
    raise exception 'end_attempt: invalid attempt status %', p_status
      using errcode = '22023';
  end if;

  if p_status = 'looped_back' then
    if p_loop_reason is null or p_loop_reason not in ('panel_revision', 'too_few_items') then
      raise exception 'end_attempt: looped_back needs p_loop_reason panel_revision or too_few_items'
        using errcode = '22023';
    end if;
  elsif p_loop_reason is not null then
    raise exception 'end_attempt: p_loop_reason must be null unless status is looped_back'
      using errcode = '22023';
  end if;

  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status into v_status
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return false;
  end if;

  update public.stage_results
  set status = p_status,
      finished_at = now(),
      error_message = p_error_message,
      metrics = case
        when p_status = 'looped_back'
          then coalesce(metrics, '{}'::jsonb)
               || pg_catalog.jsonb_build_object('loop_reason', p_loop_reason)
        else metrics
      end
  where id = p_attempt_id
    and run_id = p_run_id
    and status = 'running';

  if not found then
    raise exception 'end_attempt: no running attempt % for run %', p_attempt_id, p_run_id
      using errcode = 'P0002';
  end if;

  if p_resume_state is not null then
    update public.pipeline_runs
    set resume_state = p_resume_state,
        current_stage = p_resume_state ->> 'nextStage'
    where id = p_run_id;
  end if;

  return true;
end;
$$;

-- open_interrupt: ask. End the attempt 'asked', insert the question, store
-- resume_state with pendingInterruptId, set awaiting_input, clear the worker.
create function public.open_interrupt(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_stage text,
  p_question text,
  p_options jsonb,
  p_resume_state jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
  v_role public.creator_role;
  v_interrupt_id uuid;
begin
  if p_resume_state is null then
    raise exception 'open_interrupt: p_resume_state must not be null'
      using errcode = '22004';
  end if;

  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status, r.creator_role into v_status, v_role
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return false;
  end if;

  update public.stage_results
  set status = 'asked', finished_at = now()
  where id = p_attempt_id and run_id = p_run_id and status = 'running';

  if not found then
    raise exception 'open_interrupt: no running attempt % for run %', p_attempt_id, p_run_id
      using errcode = 'P0002';
  end if;

  insert into public.interrupts (run_id, stage, target_role, question, options)
  values (p_run_id, p_stage, v_role, p_question, p_options)
  returning id into v_interrupt_id;

  update public.pipeline_runs
  set status = 'awaiting_input',
      current_stage = p_stage,
      resume_state = pg_catalog.jsonb_set(
        p_resume_state, '{pendingInterruptId}', pg_catalog.to_jsonb(v_interrupt_id)
      )
  where id = p_run_id;

  update public.worker_state
  set worker_id = null
  where run_id = p_run_id;

  return true;
end;
$$;

-- abandon_run: clean shutdown. End the attempt 'abandoned', store resume_state,
-- set running -> queued (cause 'abandon'), clear the worker.
create function public.abandon_run(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_resume_state jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
begin
  if p_resume_state is null then
    raise exception 'abandon_run: p_resume_state must not be null'
      using errcode = '22004';
  end if;

  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status into v_status
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return false;
  end if;

  if p_attempt_id is not null then
    update public.stage_results
    set status = 'abandoned', finished_at = now()
    where id = p_attempt_id and run_id = p_run_id and status = 'running';

    if not found then
      raise exception 'abandon_run: no running attempt % for run %', p_attempt_id, p_run_id
        using errcode = 'P0002';
    end if;
  end if;

  perform pg_catalog.set_config('pipeline.transition_cause', 'abandon', true);

  update public.pipeline_runs
  set status = 'queued',
      resume_state = p_resume_state,
      current_stage = p_resume_state ->> 'nextStage'
  where id = p_run_id;

  update public.worker_state
  set worker_id = null
  where run_id = p_run_id;

  return true;
end;
$$;

-- finish_run: terminal status. End the last attempt (when given), write the
-- status, finished_at, failure_reason or early_end_outcome, clear the worker.
create function public.finish_run(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_attempt_status text,
  p_error_message text,
  p_status text,
  p_failure_reason jsonb,
  p_early_end_outcome jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
begin
  if p_status is null or p_status not in ('succeeded', 'failed', 'cancelled') then
    raise exception 'finish_run: invalid terminal status %', p_status
      using errcode = '22023';
  end if;

  if p_attempt_id is not null and (
    p_attempt_status is null or p_attempt_status not in (
      'succeeded', 'failed', 'ended_early', 'cancelled'
    )
  ) then
    raise exception 'finish_run: invalid attempt status %', p_attempt_status
      using errcode = '22023';
  end if;

  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status into v_status
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return false;
  end if;

  if p_attempt_id is not null then
    update public.stage_results
    set status = p_attempt_status,
        finished_at = now(),
        error_message = p_error_message
    where id = p_attempt_id and run_id = p_run_id and status = 'running';

    if not found then
      raise exception 'finish_run: no running attempt % for run %', p_attempt_id, p_run_id
        using errcode = 'P0002';
    end if;
  end if;

  update public.pipeline_runs
  set status = p_status::public.pipeline_status,
      finished_at = now(),
      failure_reason = p_failure_reason,
      early_end_outcome = p_early_end_outcome
  where id = p_run_id;

  update public.worker_state
  set worker_id = null
  where run_id = p_run_id;

  return true;
end;
$$;

-- append_config_snapshot: server-side JSON concatenation; earlier entries are
-- never rewritten.
create function public.append_config_snapshot(
  p_run_id uuid,
  p_worker_id text,
  p_hash_entry jsonb,
  p_value_entries jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker text;
  v_status public.pipeline_status;
  v_snapshot jsonb;
  v_entries jsonb;
  v_values jsonb;
begin
  if p_value_entries is not null
     and pg_catalog.jsonb_typeof(p_value_entries) <> 'array' then
    raise exception 'append_config_snapshot: p_value_entries must be a JSON array'
      using errcode = '22023';
  end if;

  select ws.worker_id into v_worker
  from public.worker_state ws
  where ws.run_id = p_run_id
  for update;

  select r.status, r.config_snapshot into v_status, v_snapshot
  from public.pipeline_runs r
  where r.id = p_run_id;

  if v_worker is null or v_worker <> p_worker_id or v_status is distinct from 'running' then
    return false;
  end if;

  v_snapshot := coalesce(v_snapshot, '{}'::jsonb);
  v_entries := coalesce(v_snapshot -> 'entries', '[]'::jsonb);
  v_values := coalesce(v_snapshot -> 'values', '[]'::jsonb);

  if p_hash_entry is not null then
    v_entries := v_entries || pg_catalog.jsonb_build_array(p_hash_entry);
  end if;
  if p_value_entries is not null then
    v_values := v_values || p_value_entries;
  end if;

  update public.pipeline_runs
  set config_snapshot = v_snapshot
    || pg_catalog.jsonb_build_object('entries', v_entries, 'values', v_values)
  where id = p_run_id;

  return true;
end;
$$;

revoke all on function public.start_attempt(uuid, text, text, integer, integer, boolean)
  from public, anon, authenticated;
revoke all on function public.end_attempt(uuid, text, uuid, text, text, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;
revoke all on function public.abandon_run(uuid, text, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb)
  from public, anon, authenticated;
revoke all on function public.append_config_snapshot(uuid, text, jsonb, jsonb)
  from public, anon, authenticated;

grant execute on function public.start_attempt(uuid, text, text, integer, integer, boolean)
  to service_role;
grant execute on function public.end_attempt(uuid, text, uuid, text, text, jsonb, text)
  to service_role;
grant execute on function public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb)
  to service_role;
grant execute on function public.abandon_run(uuid, text, uuid, jsonb)
  to service_role;
grant execute on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb)
  to service_role;
grant execute on function public.append_config_snapshot(uuid, text, jsonb, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 7. Task 3.4: answer_interrupt (the only Creator answer path, Requirement 6.15)
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER, empty search_path, schema-qualified names. EXECUTE for
-- authenticated only. The caller id comes from auth.uid(). Returns machine
-- codes only: {"result": "answered"} or {"refusal": "<code>"}; the server
-- wrapper maps them to pipeline_run copy keys. A refusal changes nothing.
-- Unknown interrupt, another Creator's run, run not awaiting_input and an
-- already answered interrupt all return the same 'answer_refused_not_awaiting'.
-- p_answer is a JSON value; when the interrupt has options (a JSON array),
-- it must equal one element. No worker id: an awaiting_input run has no worker.

create function public.answer_interrupt(
  p_interrupt_id uuid,
  p_answer jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_run_id uuid;
  v_options jsonb;
  v_answered_at timestamptz;
  v_creator uuid;
  v_status public.pipeline_status;
begin
  v_uid := auth.uid();
  if v_uid is null then
    return jsonb_build_object('refusal', 'answer_refused_not_awaiting');
  end if;

  select i.run_id into v_run_id
  from public.interrupts i
  where i.id = p_interrupt_id;

  if v_run_id is null then
    return jsonb_build_object('refusal', 'answer_refused_not_awaiting');
  end if;

  -- Lock order matches the worker RPCs: worker_state, then pipeline_runs,
  -- then the interrupt row.
  perform 1
  from public.worker_state ws
  where ws.run_id = v_run_id
  for update;

  select r.creator_id, r.status into v_creator, v_status
  from public.pipeline_runs r
  where r.id = v_run_id
  for update;

  if v_creator is distinct from v_uid then
    return jsonb_build_object('refusal', 'answer_refused_not_awaiting');
  end if;

  select i.options, i.answered_at into v_options, v_answered_at
  from public.interrupts i
  where i.id = p_interrupt_id
  for update;

  if v_status is distinct from 'awaiting_input' or v_answered_at is not null then
    return jsonb_build_object('refusal', 'answer_refused_not_awaiting');
  end if;

  if p_answer is null then
    return jsonb_build_object('refusal', 'answer_refused_invalid_option');
  end if;

  if v_options is not null and (
    pg_catalog.jsonb_typeof(v_options) <> 'array'
    or not exists (
      select 1
      from pg_catalog.jsonb_array_elements(v_options) as o(value)
      where o.value = p_answer
    )
  ) then
    return jsonb_build_object('refusal', 'answer_refused_invalid_option');
  end if;

  perform pg_catalog.set_config('pipeline.transition_cause', 'answer', true);

  update public.interrupts
  set answer = p_answer,
      answered_at = now()
  where id = p_interrupt_id;

  update public.pipeline_runs
  set status = 'queued'
  where id = v_run_id;

  return jsonb_build_object('result', 'answered');
end;
$$;

revoke all on function public.answer_interrupt(uuid, jsonb)
  from public, anon, authenticated;

grant execute on function public.answer_interrupt(uuid, jsonb) to authenticated;
