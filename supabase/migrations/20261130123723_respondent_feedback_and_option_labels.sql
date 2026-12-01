-- ui-shell task 3.1: the Feedback_Migration.
-- Spec: .kiro/specs/ui-shell/ requirements 14.1-14.17, 15.1-15.3, 15.6, and the
-- design section "Database design - the Feedback_Migration".
--
-- 1. public.respondent_feedback(p_token, p_scores, p_min_n): SECURITY DEFINER,
--    service_role only. Compares a just-submitted score with the other human
--    responses of the scale. Reads public.share_links, public.scales and
--    public.human_responses only; no sim_* table.
-- 2. CREATE OR REPLACE of public.validate_and_normalize_scale_insert(): every
--    existing check unchanged, plus a required non-empty string label on each
--    response option. The trigger binding scales_00_validate_and_normalize, the
--    owner and the revoked privileges stay as they are. No stored row is changed.
--
-- No psychometric number is in this file: the minimum comparison size arrives
-- as p_min_n from application code (feedback_tiers.tier2_min).

-- ---------------------------------------------------------------------------
-- 1. respondent_feedback(p_token, p_scores, p_min_n)
--
-- Returns null (no result) for an unknown token or a scale that is not
-- published, the same for both. Otherwise a JSON object:
--   total_response_count  N, human_responses rows of the scale (own row included)
--   comparison_count      N - 1 (exactly one Own_Response_Row removed by row id)
--   percentiles           {dimension: integer 0..100} or null
--   share_token_usable    p_token passes every resolve_share_link condition
--   catalog_link_token    the scale's catalog token when usable, else null
--
-- The link's active flag, expires_at and max_uses are not checked for
-- returning a result: the respondent's own submission may have closed the link.
--
-- Validation order. p_min_n and the shape of p_scores (a JSON object whose
-- values are numbers) are checked before the link lookup. Whether each key is a
-- dimension name of the scale can only be checked once the scale is known, so
-- that check runs right after the link resolves to a published scale; an
-- unknown token and an unpublished scale therefore still return the same
-- empty result.
--
-- Score comparison is done in double precision. dimension_scores holds the
-- unrounded numeric mean (for example 3.3333333333333333); the app receives it
-- as a JSON number in JavaScript (an IEEE double) and passes it back in
-- p_scores. Casting both sides to float8 makes the stored value and the
-- round-tripped value the same number, so the Own_Response_Row match is exact
-- equality of doubles, and a stored tie with the submitted score is never
-- counted as strictly lower. No tolerance is applied.
-- ---------------------------------------------------------------------------

create function public.respondent_feedback(p_token text, p_scores jsonb, p_min_n integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link record;
  v_scale record;
  v_dim_names text[] := '{}';
  v_key text;
  v_val jsonb;
  v_total integer;
  v_comparison integer;
  v_own_id uuid;
  v_lower integer;
  v_percentiles jsonb;
  v_usable boolean;
  v_catalog_token text;
begin
  -- 1. Req 14.4: the minimum comparison size is an owner decision passed in.
  if p_min_n is null then
    raise exception 'p_min_n is null; pass feedback_tiers.tier2_min from the procedure config';
  end if;

  -- 2. Req 14.16 (shape): p_scores is a JSON object of numbers.
  if p_scores is null or jsonb_typeof(p_scores) is distinct from 'object' then
    raise exception 'p_scores must be a JSON object';
  end if;
  for v_key, v_val in select e.key, e.value from jsonb_each(p_scores) as e loop
    if jsonb_typeof(v_val) is distinct from 'number' then
      raise exception 'p_scores key % needs a numeric value', v_key;
    end if;
  end loop;

  -- 3. Req 14.5, 14.6: resolve the link. Unknown token or unpublished scale
  --    returns no result; active, expires_at and max_uses are not checked here.
  select l.active, l.expires_at, l.max_uses, l.use_count, l.scale_id
    into v_link
    from public.share_links l
   where l.token = p_token;
  if not found then
    return null;
  end if;
  select s.id, s.status, s.dimensions
    into v_scale
    from public.scales s
   where s.id = v_link.scale_id;
  if not found or v_scale.status is distinct from 'published' then
    return null;
  end if;

  -- Req 14.16 (keys): every key of p_scores is a dimension name of the scale.
  select coalesce(array_agg(d.e ->> 'name'), '{}')
    into v_dim_names
    from jsonb_array_elements(v_scale.dimensions) as d(e);
  for v_key in select k from jsonb_object_keys(p_scores) as k loop
    if not (v_key = any (v_dim_names)) then
      raise exception 'p_scores key % is not a dimension name of the scale', v_key;
    end if;
  end loop;

  -- 4. Req 14.7, 14.17: total count from human_responses only.
  select count(*)::integer
    into v_total
    from public.human_responses r
   where r.scale_id = v_scale.id;

  -- 5. Req 14.10: one Own_Response_Row, equal to p_scores on every key of
  --    p_scores (any one row of the scale when p_scores is the empty object).
  select r.id
    into v_own_id
    from public.human_responses r
   where r.scale_id = v_scale.id
     and not exists (
       select 1
         from jsonb_each(p_scores) as e
        where jsonb_typeof(r.dimension_scores -> e.key) is distinct from 'number'
           or (r.dimension_scores ->> e.key)::float8 <> (e.value #>> '{}')::float8
     )
   limit 1;
  if v_own_id is null then
    raise exception 'p_scores matches no human response of the scale';
  end if;

  -- 6. Req 14.7: the comparison group is every other row.
  v_comparison := v_total - 1;

  -- 7. Req 14.11-14.15: percentiles only when the comparison group is large
  --    enough and not empty. floor(100 * strictly-lower / comparison_count);
  --    integer division of non-negative integers is the floor. A tie is not lower.
  if v_comparison >= p_min_n and v_comparison >= 1 then
    v_percentiles := '{}'::jsonb;
    for v_key, v_val in select e.key, e.value from jsonb_each(p_scores) as e loop
      select count(*)::integer
        into v_lower
        from public.human_responses r
       where r.scale_id = v_scale.id
         and r.id <> v_own_id
         and jsonb_typeof(r.dimension_scores -> v_key) = 'number'
         and (r.dimension_scores ->> v_key)::float8 < (v_val #>> '{}')::float8;
      v_percentiles := v_percentiles
        || jsonb_build_object(v_key, (100 * v_lower) / v_comparison);
    end loop;
  else
    v_percentiles := null;
  end if;

  -- 8. Req 14.8: Usable_Link = every resolve_share_link condition holds
  --    (the scale is already known to be published).
  v_usable := v_link.active
    and (v_link.expires_at is null or v_link.expires_at > now())
    and (v_link.max_uses is null or v_link.use_count < v_link.max_uses);

  -- 9. Req 14.9: the scale's catalog token when it is a Usable_Link, else null.
  select l.token
    into v_catalog_token
    from public.share_links l
   where l.scale_id = v_scale.id
     and l.purpose = 'catalog'
     and l.active
     and (l.expires_at is null or l.expires_at > now())
     and (l.max_uses is null or l.use_count < l.max_uses);

  return jsonb_build_object(
    'total_response_count', v_total,
    'comparison_count', v_comparison,
    'percentiles', v_percentiles,
    'share_token_usable', v_usable,
    'catalog_link_token', v_catalog_token
  );
end;
$$;

alter function public.respondent_feedback(text, jsonb, integer) owner to postgres;
revoke all on function public.respondent_feedback(text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.respondent_feedback(text, jsonb, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. validate_and_normalize_scale_insert (SECURITY INVOKER), replaced.
--
-- Body copied from 20261130031306_trigger_functions.sql with every check
-- unchanged. One rule added in the options loop (Req 15.2): each response
-- option needs a non-empty string label. CREATE OR REPLACE keeps the owner,
-- the revoked privileges and the trigger scales_00_validate_and_normalize.
-- ---------------------------------------------------------------------------

create or replace function public.validate_and_normalize_scale_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_dim jsonb;
  v_dim_name text;
  v_dim_names text[] := '{}';
  v_item jsonb;
  v_item_id text;
  v_item_ids text[] := '{}';
  v_items jsonb := '[]'::jsonb;
  v_min numeric;
  v_max numeric;
  v_opt jsonb;
  v_opt_min numeric;
  v_opt_max numeric;
  v_opt_count integer := 0;
begin
  -- Insert-only normalization and checks.
  if tg_op = 'INSERT' then
    if new.source_type = 'external' then
      -- Req 2.5, 2.7b, 2.7c
      new.data_policy := coalesce(new.data_policy, 'research'::public.data_policy);
      new.license_status := coalesce(new.license_status, 'unknown'::public.license_status);
    elsif new.validity_tier is null then
      -- Req 3.2: app_built starts at tier 0; external stays null.
      new.validity_tier := 0;
    end if;

    -- Req 3.4a: a Creator insert leaves tier and count at their defaults.
    if current_user = 'authenticated' and (
      (new.source_type = 'app_built' and new.validity_tier is distinct from 0)
      or new.response_count is distinct from 0
    ) then
      raise exception 'a Creator cannot set validity_tier or response_count on insert'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  -- Dimensions: array of objects with a unique string name.
  for v_dim in select e from jsonb_array_elements(new.dimensions) as e loop
    if jsonb_typeof(v_dim) is distinct from 'object'
       or jsonb_typeof(v_dim -> 'name') is distinct from 'string' then
      raise exception 'each dimension must be an object with a string name'
        using errcode = 'check_violation';
    end if;
    v_dim_name := v_dim ->> 'name';
    if v_dim_name = any (v_dim_names) then
      raise exception 'dimension name % is not unique within the scale', v_dim_name
        using errcode = 'check_violation';
    end if;
    v_dim_names := v_dim_names || v_dim_name;
  end loop;

  -- Items (Req 2.12-2.15, 2.17, 2.18).
  for v_item in select e from jsonb_array_elements(new.items) as e loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'each item must be an object' using errcode = 'check_violation';
    end if;
    if jsonb_typeof(v_item -> 'id') is distinct from 'string'
       or (v_item ->> 'id') = '' then
      raise exception 'each item needs a non-empty string id' using errcode = 'check_violation';
    end if;
    v_item_id := v_item ->> 'id';
    if v_item_id = any (v_item_ids) then
      raise exception 'item id % is not unique within the scale', v_item_id
        using errcode = 'check_violation';
    end if;
    v_item_ids := v_item_ids || v_item_id;

    if jsonb_typeof(v_item -> 'text') is distinct from 'string' then
      raise exception 'item % needs a string text', v_item_id using errcode = 'check_violation';
    end if;

    -- Req 2.15: the dimension must exist in the scale's dimensions.
    if jsonb_typeof(v_item -> 'dimension') is distinct from 'string'
       or not ((v_item ->> 'dimension') = any (v_dim_names)) then
      raise exception 'item % names a dimension that is not in the scale dimensions', v_item_id
        using errcode = 'check_violation';
    end if;

    -- Req 2.13, 2.14: reverse_keyed defaults to false; a non-boolean is rejected.
    if v_item ? 'reverse_keyed' then
      if jsonb_typeof(v_item -> 'reverse_keyed') is distinct from 'boolean' then
        raise exception 'item % has a reverse_keyed value that is not a boolean', v_item_id
          using errcode = 'check_violation';
      end if;
    else
      v_item := v_item || jsonb_build_object('reverse_keyed', false);
    end if;

    -- Req 2.17: an app_built scale has no reverse-keyed item. Req 2.18: an
    -- external scale (open license, the only one with items) may.
    if new.source_type = 'app_built' and (v_item ->> 'reverse_keyed')::boolean then
      raise exception 'item % is reverse keyed; app_built scales allow no reverse-keyed item', v_item_id
        using errcode = 'check_violation';
    end if;

    v_items := v_items || jsonb_build_array(v_item);
  end loop;
  new.items := v_items;

  -- Response format (Req 2.10, 2.16): {min_option, max_option, options:[{value,label,...}]}.
  -- min_option and max_option are the smallest and largest option value, so the
  -- Response_Option_Range comes from the stored format and never from a constant.
  if new.response_format is not null then
    if jsonb_typeof(new.response_format) is distinct from 'object'
       or jsonb_typeof(new.response_format -> 'min_option') is distinct from 'number'
       or jsonb_typeof(new.response_format -> 'max_option') is distinct from 'number'
       or jsonb_typeof(new.response_format -> 'options') is distinct from 'array' then
      raise exception 'response_format must be an object with numeric min_option, numeric max_option and an options array'
        using errcode = 'check_violation';
    end if;
    v_min := (new.response_format ->> 'min_option')::numeric;
    v_max := (new.response_format ->> 'max_option')::numeric;
    for v_opt in select e from jsonb_array_elements(new.response_format -> 'options') as e loop
      if jsonb_typeof(v_opt) is distinct from 'object'
         or jsonb_typeof(v_opt -> 'value') is distinct from 'number' then
        raise exception 'each response option must be an object with a numeric value'
          using errcode = 'check_violation';
      end if;
      -- ui-shell Req 15.2: a missing, non-string or empty-string label is rejected.
      if jsonb_typeof(v_opt -> 'label') is distinct from 'string'
         or (v_opt ->> 'label') = '' then
        raise exception 'each response option needs a non-empty string label'
          using errcode = 'check_violation';
      end if;
      v_opt_count := v_opt_count + 1;
      v_opt_min := least(coalesce(v_opt_min, (v_opt ->> 'value')::numeric), (v_opt ->> 'value')::numeric);
      v_opt_max := greatest(coalesce(v_opt_max, (v_opt ->> 'value')::numeric), (v_opt ->> 'value')::numeric);
    end loop;
    if v_opt_count < 2 or v_opt_min is distinct from v_min or v_opt_max is distinct from v_max
       or v_min >= v_max then
      raise exception 'response_format needs at least two options, and min_option and max_option must equal the smallest and largest option value'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;
