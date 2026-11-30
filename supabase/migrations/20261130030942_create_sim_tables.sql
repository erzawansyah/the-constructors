-- Task 2.5: simulated-data tables.
-- Spec: requirements 10.1, 10.6, 10.7.
--
-- Simulated data only rehearses the analysis code path. These tables have no
-- foreign key, view, union or trigger to human_responses, scales.response_count,
-- aggregates or the catalog. Each row belongs to a pipeline run and is removed
-- with it (ON DELETE CASCADE): simulated data is not research data.

create table public.sim_personas (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  -- latent-trait parameters, so the planted structure is known (FR-SIM-2)
  latent_params jsonb not null,
  sampling_seed bigint not null,
  created_at timestamptz not null default now()
);

create index sim_personas_run_id_idx on public.sim_personas (run_id);

create table public.sim_responses (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  persona_id uuid not null references public.sim_personas (id) on delete cascade,
  answers jsonb not null,
  dimension_scores jsonb,
  created_at timestamptz not null default now()
);

create index sim_responses_run_id_idx on public.sim_responses (run_id);
create index sim_responses_persona_id_idx on public.sim_responses (persona_id);

create table public.sim_cfa_rehearsals (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  -- label text read from app-config/copy-text.yaml by application code
  label_text text not null,
  config_hash text,
  results jsonb,
  created_at timestamptz not null default now()
);

create index sim_cfa_rehearsals_run_id_idx on public.sim_cfa_rehearsals (run_id);
