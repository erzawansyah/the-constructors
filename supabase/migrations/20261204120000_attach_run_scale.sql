-- report-and-review task 4.1 (SC-REP1): create the Draft_Scale of a run and link it, once.
create function public.attach_run_scale(p_run_id uuid, p_scale jsonb, p_validity_tier integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.pipeline_runs;
  v_scale_id uuid;
begin
  if p_run_id is null or p_scale is null or p_validity_tier is null then
    raise exception 'attach_run_scale: every argument is required' using errcode = '22004';
  end if;
  if pg_catalog.jsonb_typeof(p_scale) <> 'object' then
    raise exception 'attach_run_scale: p_scale must be a JSON object' using errcode = '22023';
  end if;

  select * into v_run from public.pipeline_runs where id = p_run_id for update;
  if not found then
    raise exception 'attach_run_scale: run not found' using errcode = 'P0002';
  end if;
  if v_run.scale_id is not null then
    return v_run.scale_id;                                   -- idempotent retry
  end if;

  -- Rungs 4 and 5 come from human data only (PRD section 8). This ceiling is the
  -- structure of the ladder, not a psychometric threshold.
  if p_validity_tier < 0 or p_validity_tier > 3 then
    raise exception 'attach_run_scale: tier % is above the human gate', p_validity_tier
      using errcode = '23514';
  end if;

  insert into public.scales (
    source_type, status, name, construct_name, items, dimensions, response_format,
    construct_framework, creator_id, creator_role, validity_tier, pipeline_run_id
  ) values (
    'app_built', 'draft', p_scale ->> 'name', p_scale ->> 'construct_name',
    p_scale -> 'items', p_scale -> 'dimensions', p_scale -> 'response_format',
    p_scale -> 'construct_framework', v_run.creator_id, v_run.creator_role,
    p_validity_tier, p_run_id
  ) returning id into v_scale_id;

  update public.pipeline_runs set scale_id = v_scale_id where id = p_run_id;
  return v_scale_id;
end;
$$;

revoke all on function public.attach_run_scale(uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.attach_run_scale(uuid, jsonb, integer) to service_role;

create unique index scales_app_built_run_unique
  on public.scales (pipeline_run_id)
  where source_type = 'app_built' and pipeline_run_id is not null;
