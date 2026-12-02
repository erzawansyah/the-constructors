-- interviewer-agent task 4.1: interrupts.purpose and open_interrupt(p_purpose).
-- The purpose is a machine-readable tag of a Stage_Question (Requirement 2.8).
-- Nullable: rows written by stub stages and earlier runs keep a null purpose.

alter table public.interrupts add column purpose text;

-- Replace the 7-argument signature with an 8-argument one (p_purpose default null).
drop function public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb);

create function public.open_interrupt(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_stage text,
  p_question text,
  p_options jsonb,
  p_resume_state jsonb,
  p_purpose text default null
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

  insert into public.interrupts (run_id, stage, target_role, question, options, purpose)
  values (p_run_id, p_stage, v_role, p_question, p_options, p_purpose)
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

revoke all on function public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.open_interrupt(uuid, text, uuid, text, text, jsonb, jsonb, text)
  to service_role;
