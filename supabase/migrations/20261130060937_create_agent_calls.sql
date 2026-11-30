-- agent-foundation Requirement 14: one row per agent call (NFR-1).
-- Measurements only; decisions with a rationale go to agent_decisions (later specs).

create table public.agent_calls (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_result_id uuid references public.stage_results (id) on delete set null,
  stage text not null,
  judge_id text,
  prompt_stage text not null,
  prompt_version text not null,
  item_id text,
  criterion_key text,
  indicator text,
  vendor text not null,
  model_id text not null,
  model_version text,
  temperature numeric not null,
  -- {"max_tokens": ..., "timeout_seconds": ...}
  generation_settings jsonb not null,
  -- {"primary": ..., "fallback": ...} with snake_case token keys, or null
  token_usage jsonb,
  -- JSON string, JSON boolean, {"uncertain": true, "reason": ...}, or null
  answer jsonb,
  fallback_used boolean not null,
  latency_ms integer not null,
  error_message text,
  finished_at timestamptz not null,
  created_at timestamptz not null default now(),

  constraint agent_calls_latency_ms_nonnegative check (latency_ms >= 0)
);

create index agent_calls_run_id_idx on public.agent_calls (run_id);
create index agent_calls_stage_result_id_idx on public.agent_calls (stage_result_id);

alter table public.agent_calls enable row level security;

revoke all on public.agent_calls from public, anon, authenticated;
grant all on public.agent_calls to service_role;
grant select on public.agent_calls to authenticated;

create policy agent_calls_select_own_run on public.agent_calls
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );
