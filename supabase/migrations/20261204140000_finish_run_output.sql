-- reporter-output-not-persisted task 3.1: finish_run(p_output).
-- The reporter is the last stage and ends through finish_run, so its output
-- could not be stored. A succeeded attempt may now persist its stage output in
-- stage_results.metrics.output in the same call that sets the terminal status.
-- The existing stage_results RLS policy covers the key; no policy or table
-- grant changes.

-- Replace the 8-argument signature with a 9-argument one (p_output default null).
drop function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb);

create function public.finish_run(
  p_run_id uuid,
  p_worker_id text,
  p_attempt_id uuid,
  p_attempt_status text,
  p_error_message text,
  p_status text,
  p_failure_reason jsonb,
  p_early_end_outcome jsonb,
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

  if p_output is not null
     and (p_attempt_id is null or p_attempt_status is distinct from 'succeeded') then
    raise exception 'finish_run: p_output must be null unless attempt status is succeeded'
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
        error_message = p_error_message,
        metrics = case
          when p_attempt_status = 'succeeded' and p_output is not null
            then coalesce(metrics, '{}'::jsonb)
                 || pg_catalog.jsonb_build_object('output', p_output)
          else metrics
        end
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

revoke all on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)
  to service_role;
