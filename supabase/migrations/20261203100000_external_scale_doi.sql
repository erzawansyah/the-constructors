-- literature-agent task 5.2 (SC-L2; LD2, LD3, LD5): external scale DOI rules and upsert_external_scale.

-- Every external DOI is stored in Normalized_DOI form (literature-agent design LD3).
alter table public.scales add constraint scales_external_doi_normalized check (
  source_type <> 'external'
  or doi is null
  or (doi = btrim(doi) and doi !~ '[A-Z]' and doi ~ '^10\.[0-9]+(\.[0-9]+)*/[^[:space:]]+$')
);

create unique index scales_external_doi_unique
  on public.scales (doi) where source_type = 'external' and doi is not null;

create function public.upsert_external_scale(
  p_run_id uuid,
  p_name text,
  p_construct_name text,
  p_citation text,
  p_doi text,
  p_verified_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_run_id is null or p_name is null or p_construct_name is null
     or p_citation is null or p_doi is null or p_verified_at is null then
    raise exception 'upsert_external_scale: every parameter is required' using errcode = '22004';
  end if;
  insert into public.scales (
    source_type, status, name, construct_name, data_policy, items,
    citation, doi, license_status, verification_note, pipeline_run_id
  ) values (
    'external', 'draft', p_name, p_construct_name, 'research', '[]'::jsonb,
    p_citation, p_doi, 'unknown',
    jsonb_build_object(
      'kind', 'doi_verification',
      'source', 'crossref',
      'doi', p_doi,
      'verified_at', to_char(p_verified_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'run_id', p_run_id
    )::text,
    p_run_id
  )
  on conflict (doi) where source_type = 'external' and doi is not null do nothing
  returning id into v_id;
  if v_id is null then
    select s.id into v_id from public.scales s
    where s.source_type = 'external' and s.doi = p_doi;
  end if;
  return v_id;
end;
$$;

revoke all on function public.upsert_external_scale(uuid, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.upsert_external_scale(uuid, text, text, text, text, timestamptz)
  to service_role;
