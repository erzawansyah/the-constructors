-- Task 3: privileges and Row-Level Security.
-- Spec: requirements 5.1a, 5.6, 6.2, 6.3, 7.1, 9.1-9.4, 10.3-10.5, 11.9-11.11,
-- 15.1, 15.2, 15.6.
--
-- Nothing here relies on Supabase default grants. Everything is revoked from
-- public, anon and authenticated, then only the grants of the design's grants
-- table are given back. service_role bypasses RLS but not GRANTs, so it is
-- granted explicitly.
--
-- anon receives no table privilege at all. It reaches data only through the
-- SECURITY DEFINER functions of the RPC migration.
--
-- Write checks that depend on current_user (status transitions, frozen fields,
-- tier and count protection) are triggers in the trigger migration. The column
-- grants below are defense in depth.

-- ---------------------------------------------------------------------------
-- 1. Revoke defaults
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Objects created later by the migration role start with no grant for these roles.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- 2. Enable RLS on every table
-- ---------------------------------------------------------------------------

alter table public.scales enable row level security;
alter table public.user_profiles enable row level security;
alter table public.human_responses enable row level security;
alter table public.share_links enable row level security;
alter table public.pipeline_runs enable row level security;
alter table public.stage_results enable row level security;
alter table public.agent_decisions enable row level security;
alter table public.dropped_items enable row level security;
alter table public.interrupts enable row level security;
alter table public.item_edits enable row level security;
alter table public.sim_personas enable row level security;
alter table public.sim_responses enable row level security;
alter table public.sim_cfa_rehearsals enable row level security;

-- ---------------------------------------------------------------------------
-- 3. scales (authenticated Creator only; no DELETE, no anon)
-- ---------------------------------------------------------------------------

grant select on public.scales to authenticated;

-- Insert: the BEFORE INSERT trigger rejects non-default validity_tier and
-- response_count, so those columns stay in the grant and the trigger decides.
-- citation fields, license_status and pipeline_run_id are service_role only.
grant insert (
  id, name, construct_name, source_type, status, items, dimensions, response_format,
  construct_framework, creator_id, creator_role, data_policy, hide_results,
  validity_tier, response_count
) on public.scales to authenticated;

-- Update: validity_tier and response_count are never updatable by a Creator.
grant update (
  name, construct_name, status, items, dimensions, response_format,
  construct_framework, creator_role, data_policy, hide_results
) on public.scales to authenticated;

create policy scales_select_own on public.scales
  for select to authenticated
  using (creator_id = (select auth.uid()));

create policy scales_insert_own on public.scales
  for insert to authenticated
  with check (creator_id = (select auth.uid()) and status = 'draft');

create policy scales_update_own on public.scales
  for update to authenticated
  using (creator_id = (select auth.uid()))
  with check (creator_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. user_profiles
-- ---------------------------------------------------------------------------

grant select on public.user_profiles to authenticated;
grant update (role, organization, preferred_language, email_notifications)
  on public.user_profiles to authenticated;

create policy user_profiles_select_own on public.user_profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy user_profiles_update_own on public.user_profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. human_responses: read-only for the owning Creator. Writes only through
--    submit_response. External scales have no creator, so no Creator sees them.
-- ---------------------------------------------------------------------------

grant select on public.human_responses to authenticated;

create policy human_responses_select_own_scales on public.human_responses
  for select to authenticated
  using (
    scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 6. share_links: Creator manages 'share' links of owned scales. Catalog links
--    are never writable by a Creator and never visible to one.
-- ---------------------------------------------------------------------------

grant select, delete on public.share_links to authenticated;
-- token is not in the insert grant: it always comes from the column default.
grant insert (scale_id, purpose, active, expires_at, max_uses)
  on public.share_links to authenticated;
-- token and use_count are not updatable by a Creator (Req 6.5). purpose stays in
-- the grant so the share_links trigger rejects a purpose change with a clear message.
grant update (purpose, active, expires_at, max_uses)
  on public.share_links to authenticated;

create policy share_links_select_own on public.share_links
  for select to authenticated
  using (
    purpose = 'share'
    and scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  );

create policy share_links_insert_own on public.share_links
  for insert to authenticated
  with check (
    purpose = 'share'
    and scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  );

create policy share_links_update_own on public.share_links
  for update to authenticated
  using (
    purpose = 'share'
    and scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  )
  with check (
    purpose = 'share'
    and scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  );

create policy share_links_delete_own on public.share_links
  for delete to authenticated
  using (
    purpose = 'share'
    and scale_id in (
      select s.id from public.scales s where s.creator_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 7. Pipeline traceability: read own runs; answer own unanswered interrupts.
--    Every other write is service_role only.
-- ---------------------------------------------------------------------------

grant select on public.pipeline_runs to authenticated;
grant select on public.stage_results to authenticated;
grant select on public.agent_decisions to authenticated;
grant select on public.dropped_items to authenticated;
grant select on public.interrupts to authenticated;
grant select on public.item_edits to authenticated;
grant update (answer, answered_at) on public.interrupts to authenticated;

create policy pipeline_runs_select_own on public.pipeline_runs
  for select to authenticated
  using (creator_id = (select auth.uid()));

create policy stage_results_select_own_run on public.stage_results
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

create policy agent_decisions_select_own_run on public.agent_decisions
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

create policy dropped_items_select_own_run on public.dropped_items
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

create policy interrupts_select_own_run on public.interrupts
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

-- Only an unanswered interrupt of an owned run, and only to set an answer.
create policy interrupts_answer_own_run on public.interrupts
  for update to authenticated
  using (
    answered_at is null
    and run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  )
  with check (
    answer is not null
    and answered_at is not null
    and run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

-- Item edit history is read through scale ownership: an edit can exist without a run.
create policy item_edits_select_own_scale on public.item_edits
  for select to authenticated
  using (
    scale_id in (select s.id from public.scales s where s.creator_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 8. Simulated data: read own runs only. Writes service_role only.
-- ---------------------------------------------------------------------------

grant select on public.sim_personas to authenticated;
grant select on public.sim_responses to authenticated;
grant select on public.sim_cfa_rehearsals to authenticated;

create policy sim_personas_select_own_run on public.sim_personas
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

create policy sim_responses_select_own_run on public.sim_responses
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );

create policy sim_cfa_rehearsals_select_own_run on public.sim_cfa_rehearsals
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );
