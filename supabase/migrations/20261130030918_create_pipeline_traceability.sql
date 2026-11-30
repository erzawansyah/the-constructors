-- Task 2.4: pipeline traceability tables (NFR-1).
-- Spec: requirements 11.1-11.14, 2.11l.
--
-- General column sets plus JSONB columns, so later agent specs extend these
-- tables with new migrations and never change existing columns.
-- Writes are service_role only, except a Creator answering an own interrupt
-- (RLS and grants migration).

create table public.pipeline_runs (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users (id),
  -- ON DELETE SET NULL: deleting a scale keeps the run and its traceability rows
  scale_id uuid references public.scales (id) on delete set null,
  status public.pipeline_status not null default 'queued',
  current_stage text,
  creator_role public.creator_role not null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  -- state needed to continue after an interrupt is answered
  resume_state jsonb,
  -- per-file SHA-256 hashes of the config files and the config values used
  config_snapshot jsonb
);

create index pipeline_runs_creator_id_idx on public.pipeline_runs (creator_id);
create index pipeline_runs_scale_id_idx on public.pipeline_runs (scale_id);

create table public.stage_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_name text not null,
  status text not null,
  attempt integer not null default 1,
  started_at timestamptz,
  finished_at timestamptz,
  prompt_version text,
  model_id text,
  model_version text,
  temperature numeric,
  sampling_params jsonb,
  -- stage-specific metrics
  metrics jsonb,
  output_ref text,
  error_message text,

  constraint stage_results_attempt_positive check (attempt >= 1)
);

create index stage_results_run_id_idx on public.stage_results (run_id);

-- A decision the agent took without asking the Creator (FR-ASK-3).
create table public.agent_decisions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage text not null,
  -- the decision itself (NFR-1: decision and rationale)
  decision text,
  rationale text not null,
  -- execution context beyond run and stage: item, indicator, model, parameters
  details jsonb,
  created_at timestamptz not null default now()
);

create index agent_decisions_run_id_idx on public.agent_decisions (run_id);

create table public.dropped_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  -- item id or item text
  item_ref text not null,
  stage text not null,
  reason text not null,
  metric_values jsonb,
  -- the threshold the metric was compared with; a value read from app-config
  threshold_value numeric,
  -- hash of the config version used
  config_hash text,
  created_at timestamptz not null default now()
);

create index dropped_items_run_id_idx on public.dropped_items (run_id);

create table public.interrupts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage text not null,
  target_role public.creator_role,
  question text not null,
  options jsonb,
  answer jsonb,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create index interrupts_run_id_idx on public.interrupts (run_id);

-- Human edits of items. Written by the track_item_edits definer trigger.
-- A scale delete removes its edit history; a run delete keeps the edit row.
create table public.item_edits (
  id uuid primary key default gen_random_uuid(),
  scale_id uuid not null references public.scales (id) on delete cascade,
  run_id uuid references public.pipeline_runs (id) on delete set null,
  item_id text not null,
  edit_type text not null,
  previous_text text,
  new_text text,
  created_at timestamptz not null default now()
);

create index item_edits_scale_id_idx on public.item_edits (scale_id);
create index item_edits_run_id_idx on public.item_edits (run_id);

-- The report link on the scale (Req 11.14). The column was created in the core
-- schema migration without a foreign key, because pipeline_runs did not exist.
alter table public.scales
  add constraint scales_pipeline_run_id_fkey
  foreign key (pipeline_run_id) references public.pipeline_runs (id) on delete set null;

create index scales_pipeline_run_id_idx on public.scales (pipeline_run_id);
