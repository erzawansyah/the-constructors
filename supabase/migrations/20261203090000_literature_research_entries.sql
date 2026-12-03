-- literature-agent task 5.1 (SC-L1): the Research_Store table.
-- Holds the Research_Record of each pipeline run (Draft_Report, Works, Tool_Call_Records).
-- service_role writes; a Creator reads rows of own runs; rows cascade with the run.

create table public.literature_research_entries (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_result_id uuid references public.stage_results (id) on delete set null,
  seq integer not null,
  kind text not null,
  subject text,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint literature_research_entries_seq_positive check (seq > 0),
  constraint literature_research_entries_kind check (
    kind in ('tool_call', 'draft_report', 'scale_match', 'key_decision_check')
  ),
  constraint literature_research_entries_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint literature_research_entries_subject check (
    (kind = 'draft_report') = (subject is null)
  ),
  constraint literature_research_entries_run_seq unique (run_id, seq)
);

create unique index literature_research_entries_one_draft
  on public.literature_research_entries (run_id) where kind = 'draft_report';
create unique index literature_research_entries_one_subject
  on public.literature_research_entries (run_id, kind, subject) where kind <> 'draft_report';

alter table public.literature_research_entries enable row level security;
revoke all on public.literature_research_entries from public, anon, authenticated;
grant all on public.literature_research_entries to service_role;
grant select on public.literature_research_entries to authenticated;

create policy literature_research_entries_select_own_run on public.literature_research_entries
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );
