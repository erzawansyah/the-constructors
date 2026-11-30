-- Task 4: trigger functions and triggers.
-- Spec: requirements 2.x, 3.4, 4.1a-4.1c, 4.6, 6.1g-6.1l, 6.4a-6.5, 8.x, 11.12,
-- 15.7, 15.7a, and design decision D-OWN-ROLE.
--
-- Two kinds of trigger function:
--
--   CHECK triggers are SECURITY INVOKER (the default). They classify the write
--   by current_user, never by auth.role(): 'authenticated' = Creator write,
--   'anon' = anonymous write, 'service_role' = Service_Role write, and the
--   function owner ('postgres') = code running inside a SECURITY DEFINER
--   function, which is neither a Creator nor an anonymous write. A definer check
--   trigger would always see the owner and let every Creator write through.
--     set_updated_at, enforce_scale_lifecycle,
--     validate_and_normalize_scale_insert, validate_share_link
--
--   PRIVILEGED-WRITE triggers are SECURITY DEFINER, owned by postgres, with a
--   fixed empty search_path. They never classify the caller.
--     create_catalog_link, maintain_response_count, track_item_edits,
--     handle_new_user
--
-- Every function sets search_path = '' and uses schema-qualified names.
-- BEFORE triggers on scales fire in name order, so the names carry a number:
-- normalization (00) runs before the lifecycle checks (10), so the frozen-field
-- comparison sees the normalized items.

-- ---------------------------------------------------------------------------
-- 4.1 set_updated_at (SECURITY INVOKER)
-- ---------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger scales_90_set_updated_at
  before update on public.scales
  for each row execute function public.set_updated_at();

create trigger user_profiles_90_set_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4.2 enforce_scale_lifecycle (SECURITY INVOKER, BEFORE UPDATE on scales)
-- ---------------------------------------------------------------------------

create function public.enforce_scale_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Req 2.1a: source_type never changes, for every role.
  if new.source_type is distinct from old.source_type then
    raise exception 'scales.source_type cannot be changed after insert'
      using errcode = 'check_violation';
  end if;

  -- Req 2.11a-2.11c: allowed status transitions, for every role.
  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status = 'published')
      or (old.status = 'published' and new.status = 'archived')
      or (old.status = 'draft' and new.status = 'archived')
    ) then
      raise exception 'status transition % -> % is not allowed (allowed: draft->published, published->archived, draft->archived)',
        old.status, new.status
        using errcode = 'check_violation';
    end if;
  end if;

  -- Req 2.6f: creator_role is frozen once published or archived, for every role.
  if old.status in ('published', 'archived')
     and new.creator_role is distinct from old.creator_role then
    raise exception 'creator_role cannot be changed on a published or archived scale'
      using errcode = 'check_violation';
  end if;

  -- Req 3.4b, 9.8: data_policy is frozen once published or archived, for every
  -- role. This check stands on its own. It is also what guarantees that a scale
  -- with a catalog link can never become private.
  if old.status in ('published', 'archived')
     and new.data_policy is distinct from old.data_policy then
    raise exception 'data_policy cannot be changed on a published or archived scale'
      using errcode = 'check_violation';
  end if;

  -- Creator-only rules (current_user = 'authenticated').
  if current_user = 'authenticated' then
    -- Req 2.11d: Frozen_Fields on published or archived scales.
    if old.status in ('published', 'archived') and (
      new.items is distinct from old.items
      or new.dimensions is distinct from old.dimensions
      or new.response_format is distinct from old.response_format
      or new.hide_results is distinct from old.hide_results
    ) then
      raise exception 'items, dimensions, response_format and hide_results cannot be changed on a published or archived scale'
        using errcode = 'check_violation';
    end if;

    -- Req 3.4: validity_tier and response_count are never written by a Creator.
    if new.validity_tier is distinct from old.validity_tier
       or new.response_count is distinct from old.response_count then
      raise exception 'validity_tier and response_count cannot be changed by a Creator'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end;
$$;

create trigger scales_10_enforce_lifecycle
  before update on public.scales
  for each row execute function public.enforce_scale_lifecycle();

-- ---------------------------------------------------------------------------
-- 4.3 validate_and_normalize_scale_insert (SECURITY INVOKER)
--
-- Fires BEFORE INSERT OR UPDATE. The task text lists INSERT only; item integrity
-- also runs on UPDATE so that a draft cannot be edited into an invalid state
-- (for example a reverse-keyed item on an app_built scale) and published. The
-- insert-only parts are gated by TG_OP. The name is kept from the task list.
-- ---------------------------------------------------------------------------

create function public.validate_and_normalize_scale_insert()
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

  -- Response format (Req 2.10, 2.16): {min_option, max_option, options:[{value,...}]}.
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

create trigger scales_00_validate_and_normalize
  before insert or update on public.scales
  for each row execute function public.validate_and_normalize_scale_insert();

-- ---------------------------------------------------------------------------
-- 4.4 validate_share_link (SECURITY INVOKER, BEFORE INSERT OR UPDATE on share_links)
-- ---------------------------------------------------------------------------

create function public.validate_share_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_scale record;
begin
  if tg_op = 'UPDATE' then
    -- Req 6.4b: purpose is immutable, for every role.
    if new.purpose is distinct from old.purpose then
      raise exception 'share_links.purpose cannot be changed'
        using errcode = 'check_violation';
    end if;
    -- Req 6.5: a Creator cannot change the token or use_count.
    if current_user = 'authenticated'
       and (new.token is distinct from old.token or new.use_count is distinct from old.use_count) then
      raise exception 'a Creator cannot change the token or use_count of a share link'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  if new.purpose = 'catalog' then
    -- Req 6.4a: a Creator never writes a catalog link.
    if current_user = 'authenticated' then
      raise exception 'a Creator cannot write a catalog link'
        using errcode = 'insufficient_privilege';
    end if;

    -- Req 6.1g, 6.1h: the scale must be catalog-visible and takeable. Checked
    -- when the link is written to a scale (insert, or the scale changes). A later
    -- archive of the scale does not block bookkeeping updates on the link.
    if tg_op = 'INSERT' or new.scale_id is distinct from old.scale_id then
      select s.status, s.data_policy, s.source_type, s.license_status, s.items
        into v_scale
        from public.scales s
       where s.id = new.scale_id;

      if not found
         or v_scale.status is distinct from 'published'
         or v_scale.data_policy is distinct from 'research'
         or jsonb_array_length(v_scale.items) = 0
         or (v_scale.source_type = 'external' and v_scale.license_status is distinct from 'open') then
        raise exception 'a catalog link needs a published research scale with items (and an open license if external)'
          using errcode = 'check_violation';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create trigger share_links_10_validate
  before insert or update on public.share_links
  for each row execute function public.validate_share_link();

-- ---------------------------------------------------------------------------
-- 4.5 create_catalog_link (SECURITY DEFINER, AFTER INSERT OR UPDATE on scales)
-- Creates the one catalog link when a scale becomes catalog-visible and takeable.
-- Runs for a Creator publish, a Service_Role publish and the seed alike.
-- ---------------------------------------------------------------------------

create function public.create_catalog_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published'
     and new.data_policy = 'research'
     and jsonb_array_length(new.items) > 0
     and (new.source_type = 'app_built' or new.license_status = 'open') then
    insert into public.share_links (scale_id, token, purpose, active, expires_at, max_uses, use_count)
    values (new.id, gen_random_uuid()::text, 'catalog', true, null, null, 0)
    on conflict (scale_id) where purpose = 'catalog' do nothing;
  end if;
  return null;
end;
$$;

create trigger scales_50_create_catalog_link
  after insert or update on public.scales
  for each row execute function public.create_catalog_link();

-- ---------------------------------------------------------------------------
-- 4.6 maintain_response_count (SECURITY DEFINER)
-- The only writer of scales.response_count. Simulated tables have no trigger here.
-- ---------------------------------------------------------------------------

create function public.maintain_response_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.scales set response_count = response_count + 1 where id = new.scale_id;
  elsif tg_op = 'DELETE' then
    update public.scales set response_count = response_count - 1 where id = old.scale_id;
  end if;
  return null;
end;
$$;

create trigger human_responses_50_count_insert
  after insert on public.human_responses
  for each row execute function public.maintain_response_count();

create trigger human_responses_50_count_delete
  after delete on public.human_responses
  for each row execute function public.maintain_response_count();

-- ---------------------------------------------------------------------------
-- 4.7 track_item_edits (SECURITY DEFINER, AFTER UPDATE OF items on scales)
-- One row per changed item: added, removed, text_changed, or modified (another
-- field changed). Every change to items is recorded, whoever made it.
-- ---------------------------------------------------------------------------

create function public.track_item_edits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with o as (
    select e ->> 'id' as id, e ->> 'text' as txt, e as item
      from jsonb_array_elements(old.items) as e
  ),
  n as (
    select e ->> 'id' as id, e ->> 'text' as txt, e as item
      from jsonb_array_elements(new.items) as e
  )
  insert into public.item_edits (scale_id, run_id, item_id, edit_type, previous_text, new_text)
  select
    new.id,
    new.pipeline_run_id,
    coalesce(n.id, o.id),
    case
      when o.id is null then 'added'
      when n.id is null then 'removed'
      when o.txt is distinct from n.txt then 'text_changed'
      else 'modified'
    end,
    o.txt,
    n.txt
  from o
  full join n on o.id = n.id
  where o.item is distinct from n.item;
  return null;
end;
$$;

create trigger scales_60_track_item_edits
  after update of items on public.scales
  for each row
  when (old.items is distinct from new.items)
  execute function public.track_item_edits();

-- ---------------------------------------------------------------------------
-- 4.8 handle_new_user (SECURITY DEFINER, AFTER INSERT on auth.users)
-- Creates the profile in the same transaction. Never raises for a missing or
-- invalid role, so signup is never blocked.
-- ---------------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, role)
  values (
    new.id,
    case
      when new.raw_user_meta_data ->> 'role' in ('scientist', 'business')
        then new.raw_user_meta_data ->> 'role'
      else null
    end
  )
  on conflict (id) do nothing;
  return null;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Function privileges: trigger functions are never called directly.
-- ---------------------------------------------------------------------------

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.enforce_scale_lifecycle() from public, anon, authenticated;
revoke all on function public.validate_and_normalize_scale_insert() from public, anon, authenticated;
revoke all on function public.validate_share_link() from public, anon, authenticated;
revoke all on function public.create_catalog_link() from public, anon, authenticated;
revoke all on function public.maintain_response_count() from public, anon, authenticated;
revoke all on function public.track_item_edits() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
