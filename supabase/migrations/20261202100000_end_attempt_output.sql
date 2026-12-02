-- interviewer-agent task 4.2: end_attempt(p_output).
-- A succeeded attempt may persist its stage output in stage_results.metrics.output
-- (Requirement 7.7). The existing stage_results RLS policy covers the new key
-- (Requirement 7.9); no policy or table grant changes.

-- Replace the 7-argument signature with an 8-argument one (p_output default null).
drop function public.end_attempt(uuid, text, uuid, text, text, jsonb, text);

create function public.end_attempt(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_status text,
  p_error_message text,
  p_resume_state jsonb,
  p_loop_reason text,
  p_output jsonb default null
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

  if p_output is not null and p_status <> 'succeeded' then
    raise exception 'end_attempt: p_output must be null unless status is succeeded'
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
        when p_status = 'succeeded' and p_output is not null
          then coalesce(metrics, '{}'::jsonb)
               || pg_catalog.jsonb_build_object('output', p_output)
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

revoke all on function public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.end_attempt(uuid, text, uuid, text, text, jsonb, text, jsonb)
  to service_role;
