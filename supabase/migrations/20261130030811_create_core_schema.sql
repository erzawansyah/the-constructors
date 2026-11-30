-- Task 2.1: enumerated domains and the scales table.
-- Spec: .kiro/specs/supabase-schema (requirements 2.1-2.18, 3.2).
--
-- Triggers, RLS policies and grants arrive in later migrations. This file holds
-- the types, the table, its table-level constraints and its indexes.
-- Item-level JSONB rules (unique item ids, boolean reverse_keyed, dimension
-- exists, no reverse-keyed item on app_built) cannot be a scalar CHECK; they are
-- enforced by a trigger in the trigger migration.

-- ---------------------------------------------------------------------------
-- Enumerated domains
-- ---------------------------------------------------------------------------

create type public.source_type as enum ('app_built', 'external');
create type public.scale_status as enum ('draft', 'published', 'archived');
create type public.creator_role as enum ('scientist', 'business');
create type public.data_policy as enum ('research', 'private');
create type public.license_status as enum ('open', 'closed', 'unknown');
create type public.share_link_purpose as enum ('catalog', 'share');
create type public.pipeline_status as enum (
  'queued', 'running', 'awaiting_input', 'succeeded', 'failed', 'cancelled'
);

-- ---------------------------------------------------------------------------
-- scales
-- ---------------------------------------------------------------------------

create table public.scales (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  name text not null,
  construct_name text not null,
  source_type public.source_type not null,
  status public.scale_status not null default 'draft',

  -- array of {id, text, dimension, reverse_keyed}
  items jsonb not null default '[]'::jsonb,
  -- array of {name, definition, indicators}
  dimensions jsonb not null default '[]'::jsonb,
  -- scale-level answer options with numeric values (min_option, max_option, options)
  response_format jsonb,
  -- full construct framework; never exposed to anon
  construct_framework jsonb,

  -- null for external scales
  creator_id uuid references auth.users (id),
  creator_role public.creator_role,
  -- null allowed on an app_built draft; external scales are always 'research'
  data_policy public.data_policy,
  hide_results boolean not null default false,

  -- app_built only. Default null; the BEFORE INSERT trigger turns null into 0
  -- for app_built and keeps null for external.
  validity_tier integer,
  -- written only by the human_responses trigger and service_role
  response_count integer not null default 0,

  -- external scales: evidence is described by citation fields
  citation text,
  doi text,
  verification_note text,
  -- external only. No default here: the BEFORE INSERT trigger sets 'unknown'
  -- for an external scale and leaves it null for an app_built scale.
  license_status public.license_status,

  -- Plain column for now. Task 2.4 adds the foreign key to pipeline_runs.
  pipeline_run_id uuid,

  search_vector tsvector generated always as (
    to_tsvector('english', name || ' ' || construct_name)
  ) stored,

  constraint scales_items_is_array check (jsonb_typeof(items) = 'array'),
  constraint scales_dimensions_is_array check (jsonb_typeof(dimensions) = 'array'),
  constraint scales_validity_tier_range check (validity_tier between 0 and 5),
  constraint scales_response_count_nonnegative check (response_count >= 0),

  -- Req 2.4: an external scale carries items only when its license is open.
  constraint scales_external_items_need_open_license check (
    source_type <> 'external'
    or license_status is not distinct from 'open'::public.license_status
    or jsonb_array_length(items) = 0
  ),

  -- Req 2.7a, 2.7d: external data policy is always 'research'. IS NOT DISTINCT
  -- FROM makes a null policy fail instead of passing as unknown.
  constraint scales_external_policy_research check (
    source_type <> 'external'
    or data_policy is not distinct from 'research'::public.data_policy
  ),

  -- Req 2.6a-2.6d: app_built role and policy must match. A null policy is
  -- allowed (draft). A non-null policy needs a matching non-null role.
  constraint scales_app_built_role_policy_match check (
    source_type <> 'app_built'
    or data_policy is null
    -- coalesce: a null creator_role must fail the check. A bare OR chain would
    -- evaluate to null and pass.
    or coalesce(
         (creator_role = 'business' and data_policy = 'private')
         or (creator_role = 'scientist' and data_policy = 'research'),
         false)
  ),

  -- Req 2.6, 2.6e: a published or archived app_built scale has creator, role
  -- and policy.
  constraint scales_publish_completeness check (
    status = 'draft'
    or source_type = 'external'
    or (creator_id is not null and creator_role is not null and data_policy is not null)
  ),

  -- Req 2.7, 2.7f: an external scale has no creator, role or tier.
  constraint scales_external_nullity check (
    source_type <> 'external'
    or (creator_id is null and creator_role is null and validity_tier is null)
  ),

  -- Req 2.9: results can be hidden only on private scales.
  constraint scales_hide_results_private_only check (
    not (hide_results and data_policy = 'research')
  )
);

comment on table public.scales is
  'App-built and external scales. Items, dimensions and response_format are JSONB. See supabase/README.md.';

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index scales_search_vector_idx on public.scales using gin (search_vector);
create index scales_creator_id_idx on public.scales (creator_id);
create index scales_status_data_policy_idx on public.scales (status, data_policy);
