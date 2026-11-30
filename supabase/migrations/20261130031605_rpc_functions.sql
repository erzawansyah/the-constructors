-- Task 5: RPC functions.
-- Spec: requirements 5.x, 6.6-6.10, 7.x, 9.5-9.7b, 10.8, 13.x, 15.3-15.5.
--
-- Every function except ping is SECURITY DEFINER with search_path = '' and
-- schema-qualified names. EXECUTE is revoked from public, anon and authenticated
-- first and granted back only to the roles named for each function.
-- Functions are owned by postgres (the migration role).

-- ---------------------------------------------------------------------------
-- 5.1 catalog_list(search_term)
-- Published scales with data_policy 'research' only, the allowed columns only,
-- plus the catalog link token. Never a creator id, construct framework,
-- pipeline data or a share-purpose token.
-- ---------------------------------------------------------------------------

create function public.catalog_list(search_term text default null)
returns table (
  id uuid,
  name text,
  construct_name text,
  source_type public.source_type,
  citation text,
  doi text,
  license_status public.license_status,
  verification_note text,
  dimensions jsonb,
  validity_tier integer,
  response_count integer,
  search_rank real,
  catalog_link_token text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_term text := nullif(btrim(search_term), '');
begin
  if v_term is null then
    return query
      select s.id, s.name, s.construct_name, s.source_type, s.citation, s.doi,
             s.license_status, s.verification_note, s.dimensions, s.validity_tier,
             s.response_count, null::real, l.token
        from public.scales s
        left join public.share_links l on l.scale_id = s.id and l.purpose = 'catalog'
       where s.status = 'published' and s.data_policy = 'research'
       order by s.name, s.id;
  else
    -- uses the GIN index on search_vector
    return query
      select s.id, s.name, s.construct_name, s.source_type, s.citation, s.doi,
             s.license_status, s.verification_note, s.dimensions, s.validity_tier,
             s.response_count,
             ts_rank(s.search_vector, plainto_tsquery('english', v_term)),
             l.token
        from public.scales s
        left join public.share_links l on l.scale_id = s.id and l.purpose = 'catalog'
       where s.status = 'published' and s.data_policy = 'research'
         and s.search_vector @@ plainto_tsquery('english', v_term)
       order by ts_rank(s.search_vector, plainto_tsquery('english', v_term)) desc, s.name, s.id;
  end if;
end;
$$;

revoke all on function public.catalog_list(text) from public, anon, authenticated;
grant execute on function public.catalog_list(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5.2 catalog_scale(p_scale_id): same columns and filters, one scale.
-- ---------------------------------------------------------------------------

create function public.catalog_scale(p_scale_id uuid)
returns table (
  id uuid,
  name text,
  construct_name text,
  source_type public.source_type,
  citation text,
  doi text,
  license_status public.license_status,
  verification_note text,
  dimensions jsonb,
  validity_tier integer,
  response_count integer,
  search_rank real,
  catalog_link_token text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.construct_name, s.source_type, s.citation, s.doi,
         s.license_status, s.verification_note, s.dimensions, s.validity_tier,
         s.response_count, null::real, l.token
    from public.scales s
    left join public.share_links l on l.scale_id = s.id and l.purpose = 'catalog'
   where s.id = p_scale_id
     and s.status = 'published'
     and s.data_policy = 'research';
$$;

revoke all on function public.catalog_scale(uuid) from public, anon, authenticated;
grant execute on function public.catalog_scale(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5.3 resolve_share_link(p_token)
-- Same result (no rows) for every failure. Does not touch use_count.
-- ---------------------------------------------------------------------------

create function public.resolve_share_link(p_token text)
returns table (
  scale_id uuid,
  name text,
  construct_name text,
  items jsonb,
  dimension_names jsonb,
  response_format jsonb,
  data_policy public.data_policy,
  hide_results boolean,
  validity_tier integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.name,
         s.construct_name,
         s.items,
         coalesce(
           (select jsonb_agg(d.e ->> 'name' order by d.ord)
              from jsonb_array_elements(s.dimensions) with ordinality as d(e, ord)),
           '[]'::jsonb),
         s.response_format,
         s.data_policy,
         s.hide_results,
         s.validity_tier
    from public.share_links l
    join public.scales s on s.id = l.scale_id
   where l.token = p_token
     and l.active
     and (l.expires_at is null or l.expires_at > now())
     and (l.max_uses is null or l.use_count < l.max_uses)
     and s.status = 'published';
$$;

revoke all on function public.resolve_share_link(text) from public, anon, authenticated;
grant execute on function public.resolve_share_link(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5.4 submit_response(p_token, p_answers, p_completion_time, p_user_agent)
--
-- The only way to create a human response. The caller supplies the token and the
-- answers. Data policy, scores and ids come from the stored scale.
--
-- Size bounds (documented in supabase/README.md):
--   p_answers        a JSON object with exactly one key per item of the scale
--                    (plus ignored reserved keys), so its size is bounded by the
--                    scale; every value must be a number among the response options.
--   p_completion_time null or >= 0 (integer seconds).
--   p_user_agent     null or at most 512 characters.
-- ---------------------------------------------------------------------------

create function public.submit_response(
  p_token text,
  p_answers jsonb,
  p_completion_time integer default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_unavailable constant text := 'share link is not available';
  -- keys a caller might inject; ignored, never stored, never trusted (Req 7.14)
  c_ignored_keys constant text[] := array['data_policy', 'scale_id', 'score', 'user_id'];
  v_link record;
  v_scale record;
  v_item jsonb;
  v_item_ids text[] := '{}';
  v_key text;
  v_val jsonb;
  v_num numeric;
  v_min numeric;
  v_max numeric;
  v_scores jsonb;
  v_stored jsonb := '{}'::jsonb;
begin
  -- 1. Lock the link row so concurrent submissions for the last use serialize.
  select l.id, l.scale_id, l.active, l.expires_at, l.max_uses, l.use_count
    into v_link
    from public.share_links l
   where l.token = p_token
     for update;

  if not found
     or not v_link.active
     or (v_link.expires_at is not null and v_link.expires_at <= now())
     or (v_link.max_uses is not null and v_link.use_count >= v_link.max_uses) then
    raise exception '%', c_unavailable;
  end if;

  select s.id, s.status, s.items, s.dimensions, s.response_format, s.data_policy, s.hide_results
    into v_scale
    from public.scales s
   where s.id = v_link.scale_id;

  if not found
     or v_scale.status is distinct from 'published'
     or v_scale.data_policy is null
     or v_scale.response_format is null
     or jsonb_array_length(v_scale.items) = 0 then
    raise exception '%', c_unavailable;
  end if;

  -- 2. Bounds on the optional fields.
  if p_completion_time is not null and p_completion_time < 0 then
    raise exception 'invalid submission: completion_time must not be negative';
  end if;
  if p_user_agent is not null and char_length(p_user_agent) > 512 then
    raise exception 'invalid submission: user_agent is longer than 512 characters';
  end if;

  -- 3. Validate the answers: exactly one non-null answer per item, no other key
  --    (except ignored reserved keys), every value one of the response options.
  if p_answers is null or jsonb_typeof(p_answers) is distinct from 'object' then
    raise exception 'invalid submission: answers must be a JSON object';
  end if;

  v_min := (v_scale.response_format ->> 'min_option')::numeric;
  v_max := (v_scale.response_format ->> 'max_option')::numeric;

  for v_item in select e from jsonb_array_elements(v_scale.items) as e loop
    v_item_ids := v_item_ids || (v_item ->> 'id');
  end loop;

  for v_key in select k from jsonb_object_keys(p_answers) as k loop
    if not (v_key = any (v_item_ids)) and not (v_key = any (c_ignored_keys)) then
      raise exception 'invalid submission: unknown item id %', v_key;
    end if;
  end loop;

  foreach v_key in array v_item_ids loop
    v_val := p_answers -> v_key;
    if v_val is null or jsonb_typeof(v_val) = 'null' then
      raise exception 'invalid submission: item % is not answered', v_key;
    end if;
    if jsonb_typeof(v_val) is distinct from 'number' then
      raise exception 'invalid submission: item % needs a numeric answer', v_key;
    end if;
    v_num := (p_answers ->> v_key)::numeric;
    if not exists (
      select 1
        from jsonb_array_elements(v_scale.response_format -> 'options') as o
       where (o ->> 'value')::numeric = v_num
    ) then
      raise exception 'invalid submission: item % has a value outside the response options', v_key;
    end if;
    v_stored := v_stored || jsonb_build_object(v_key, v_val);
  end loop;

  -- 4. Score on the server. scored = min + max - raw for a reverse-keyed item;
  --    dimension score = unrounded arithmetic mean of scored values.
  select jsonb_object_agg(t.dim, t.mean)
    into v_scores
    from (
      select i.dim,
             avg(case when i.rk then v_min + v_max - (p_answers ->> i.id)::numeric
                      else (p_answers ->> i.id)::numeric end) as mean
        from (
          select e ->> 'id' as id,
                 e ->> 'dimension' as dim,
                 coalesce((e ->> 'reverse_keyed')::boolean, false) as rk
            from jsonb_array_elements(v_scale.items) as e
        ) i
       group by i.dim
    ) t;

  -- 5. One transaction: store the response and bump use_count. response_count
  --    is written only by the trigger on human_responses.
  insert into public.human_responses
    (scale_id, answers, dimension_scores, data_policy, completion_time, user_agent)
  values
    (v_scale.id, v_stored, v_scores, v_scale.data_policy, p_completion_time, p_user_agent);

  update public.share_links set use_count = use_count + 1 where id = v_link.id;

  if v_scale.hide_results then
    return jsonb_build_object('status', 'ok');
  end if;
  return jsonb_build_object('status', 'ok', 'dimension_scores', v_scores);
end;
$$;

revoke all on function public.submit_response(text, jsonb, integer, text) from public, anon, authenticated;
grant execute on function public.submit_response(text, jsonb, integer, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5.5 response_summary(p_scale_id, p_min_n)  (service_role only)
-- p_min_n comes from app-config through server code; no number lives here.
-- Reads no sim_* table.
-- ---------------------------------------------------------------------------

create function public.response_summary(p_scale_id uuid, p_min_n integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scale record;
  v_dims jsonb;
begin
  if p_min_n is null then
    raise exception 'response_summary: parameter p_min_n is required and was null';
  end if;

  -- Catalog visibility and the stored data_policy decide, with no special case
  -- for external scales.
  select s.id, s.dimensions, s.response_count
    into v_scale
    from public.scales s
   where s.id = p_scale_id
     and s.status = 'published'
     and s.data_policy = 'research';

  if not found then
    return null;
  end if;

  if v_scale.response_count < p_min_n then
    return jsonb_build_object('response_count', v_scale.response_count);
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'name', d.e ->> 'name',
             'mean', st.mean,
             'stddev', st.stddev,
             'min', st.min,
             'max', st.max,
             'quartiles', jsonb_build_object('q1', st.q1, 'q2', st.q2, 'q3', st.q3)
           ) order by d.ord), '[]'::jsonb)
    into v_dims
    from jsonb_array_elements(v_scale.dimensions) with ordinality as d(e, ord)
   cross join lateral (
     select avg(x.v) as mean,
            stddev_samp(x.v) as stddev,
            min(x.v) as min,
            max(x.v) as max,
            percentile_cont(0.25) within group (order by x.v) as q1,
            percentile_cont(0.50) within group (order by x.v) as q2,
            percentile_cont(0.75) within group (order by x.v) as q3
       from (
         select (hr.dimension_scores ->> (d.e ->> 'name'))::numeric as v
           from public.human_responses hr
          where hr.scale_id = p_scale_id
       ) x
      where x.v is not null
   ) st;

  return jsonb_build_object('response_count', v_scale.response_count, 'dimensions', v_dims);
end;
$$;

revoke all on function public.response_summary(uuid, integer) from public, anon, authenticated;
grant execute on function public.response_summary(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 5.6 ping(): keep-alive. SECURITY INVOKER, reads nothing.
-- ---------------------------------------------------------------------------

create function public.ping()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select 'pong'::text;
$$;

revoke all on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to anon, authenticated, service_role;
