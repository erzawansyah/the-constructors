-- interviewer-agent task 4.3: answer_interrupt(p_max_answer_chars).
-- Free-text answers are limited where they are stored (Requirement 8.4). The limit is
-- a parameter read from runs.max_answer_chars by application code; the SQL holds no
-- number (the start_run p_max_active pattern). Same refusal codes, lock order,
-- security mode and grants as the two-parameter function it replaces.

drop function public.answer_interrupt(uuid, jsonb);

create function public.answer_interrupt(
  p_interrupt_id uuid,
  p_answer jsonb,
  p_max_answer_chars integer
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
  -- A null limit must never bypass the check (Requirement 8.9).
  if p_max_answer_chars is null then
    raise exception 'answer_interrupt: p_max_answer_chars must not be null'
      using errcode = '22004';
  end if;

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

  if v_options is not null then
    -- Option question: the option check only, no length check (Requirement 8.6).
    if pg_catalog.jsonb_typeof(v_options) <> 'array'
       or not exists (
         select 1
         from pg_catalog.jsonb_array_elements(v_options) as o(value)
         where o.value = p_answer
       ) then
      return jsonb_build_object('refusal', 'answer_refused_invalid_option');
    end if;
  else
    -- Free text: a JSON string within the limit, counted in characters (Requirements 8.5, 8.10).
    if pg_catalog.jsonb_typeof(p_answer) <> 'string' then
      return jsonb_build_object('refusal', 'answer_refused_invalid_option');
    end if;
    if pg_catalog.char_length(p_answer #>> '{}') > p_max_answer_chars then
      return jsonb_build_object('refusal', 'answer_refused_too_long');
    end if;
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

revoke all on function public.answer_interrupt(uuid, jsonb, integer)
  from public, anon, authenticated;

grant execute on function public.answer_interrupt(uuid, jsonb, integer) to authenticated;
