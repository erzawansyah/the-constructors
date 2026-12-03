-- item-pool task 5.1 (SC-IP1): the Item_Pool_Store table.
create table public.item_pool_entries (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_result_id uuid references public.stage_results (id) on delete set null,
  seq integer not null,
  kind text not null,
  subject text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint item_pool_entries_seq_positive check (seq > 0),
  constraint item_pool_entries_kind check (kind in (
    'item_version','item_status','language_flag','panel_rating',
    'revision_request','coverage_decision','structural_result','selection')),
  constraint item_pool_entries_subject_nonempty check (length(subject) > 0),
  constraint item_pool_entries_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint item_pool_entries_run_seq unique (run_id, seq),
  constraint item_pool_entries_run_kind_subject unique (run_id, kind, subject)
);
alter table public.item_pool_entries enable row level security;
revoke all on public.item_pool_entries from public, anon, authenticated;
grant all on public.item_pool_entries to service_role;
grant select on public.item_pool_entries to authenticated;
create policy item_pool_entries_select_own_run on public.item_pool_entries
  for select to authenticated
  using (run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid())));
