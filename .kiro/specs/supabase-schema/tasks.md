# Implementation Plan: Supabase Schema

## Overview

This plan implements the complete database layer for The Constructors on Supabase Cloud (free plan) with local development through the Supabase CLI. It covers tables, Row-Level Security (RLS), privileges, `SECURITY DEFINER` RPCs, triggers, a seed mechanism, environment-variable wiring, pgTAP tests, Supabase client factories, and documentation.

The implementation follows the approved requirements.md and design.md, which corrects the problems of the earlier draft and establishes the cloud hosting model, RPC-based submission, share-link resolution, RLS policies, privileges, and traceability/simulation tables.

**Dependency:** These tasks run only after the Next.js scaffold from the `config-structure` spec exists in the repository.

## Tasks

- [ ] 1. Create Supabase project structure
  - Prerequisites the owner checks before this task: Supabase CLI installed, Docker Desktop running
  - Run `supabase init` at the repository root; it creates `supabase/config.toml` and `supabase/.gitignore`
  - If the command waits for input, stop and ask the owner to run it
  - _Requirements: 1.1, 1.2_

- [ ] 2. Create initial migration: enumerated domains and core schema
  - [ ] 2.1 Create migration file for enumerated types and scales table
    - Create migration `supabase/migrations/YYYYMMDDHHMMSS_create_core_schema.sql`
    - Define enumerated types: `source_type`, `scale_status`, `creator_role`, `data_policy`, `license_status`, `share_link_purpose`, `pipeline_status`
    - Create `scales` table with all columns per design (id, timestamps, name, construct_name, source_type, status, items JSONB, dimensions JSONB, response_format JSONB, construct_framework JSONB, creator_id FK to auth.users, creator_role, data_policy, hide_results, validity_tier, response_count, citation fields, license_status, pipeline_run_id as a plain uuid column with no foreign key yet (task 2.4 adds it), search_vector generated column)
    - Add all table constraints: external data policy (null-safe), app-built role/policy match (null-safe), publish completeness, external nullity, hide_results/data_policy rule, item reverse_keyed rule (enforced in trigger)
    - Create GIN index on `search_vector`
    - Create index on `creator_id`
    - Create index on `status`, `data_policy` for catalog queries
    - _Requirements: 2.1–2.18, 3.2_
  - [ ] 2.2 Create migration for user profiles
    - Create `user_profiles` table (id PK FK to auth.users ON DELETE CASCADE, role with CHECK constraint {scientist, business, null only}, organization, preferred_language, email_notifications, timestamps)
     - _Requirements: 4.1, 4.2_
  - [ ] 2.3 Create migration for human responses and share links
    - Create `human_responses` table (id, created_at, scale_id FK to scales ON DELETE RESTRICT, answers JSONB, dimension_scores JSONB, data_policy NOT NULL, completion_time, user_agent)
    - Create index on `scale_id`
    - Create index on `data_policy` for aggregate queries
    - Create `share_links` table (id, created_at, scale_id FK to scales ON DELETE CASCADE, token TEXT UNIQUE NOT NULL, purpose with default 'share', active, expires_at, max_uses, use_count)
    - Create unique index on `token`
    - Create partial unique index `one_catalog_link_per_scale` on `scale_id` WHERE `purpose = 'catalog'`
    - Create index on `scale_id`
    - Add CHECK constraint for Catalog_Link shape (purpose 'catalog' implies null expires_at, null max_uses, active true)
    - _Requirements: 6.1, 6.1a–6.1f, 7.10, 7.11, 2.11j, 2.11k, 6.11_
  - [ ] 2.4 Create migration for pipeline traceability tables
    - Create `pipeline_runs` table (id, creator_id, scale_id FK to scales ON DELETE SET NULL, status, current_stage, creator_role, created_at, started_at, finished_at, resume_state JSONB, config_snapshot JSONB)
    - Create `stage_results` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, stage_name, status, attempt, started_at, finished_at, prompt_version, model_id, model_version, temperature, sampling_params JSONB, metrics JSONB, output_ref, error_message)
    - Create `agent_decisions` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, stage, rationale, created_at)
    - Create `dropped_items` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, item_ref, stage, reason, metric_values JSONB, threshold_value, config_hash, created_at)
    - Create `interrupts` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, stage, target_role, question, options JSONB, answer JSONB, created_at, answered_at)
    - Create `item_edits` table (id, scale_id FK to scales, run_id FK to pipeline_runs, item_id, edit_type, previous_text, new_text, created_at)
    - Create indexes on FK columns for all traceability tables
    - Add the foreign key from `scales.pipeline_run_id` to `pipeline_runs(id)` ON DELETE SET NULL with `ALTER TABLE public.scales ADD CONSTRAINT`, in this migration, after `pipeline_runs` is created
    - _Requirements: 11.1–11.14, 2.11l_
  - [ ] 2.5 Create migration for simulated-data tables
    - Create `sim_personas` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, latent_params JSONB, sampling_seed, created_at)
    - Create `sim_responses` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, persona_id FK to sim_personas, answers JSONB, dimension_scores JSONB, created_at)
    - Create `sim_cfa_rehearsals` table (id, run_id FK to pipeline_runs ON DELETE CASCADE, label_text TEXT NOT NULL, config_hash, results JSONB, created_at)
    - Create indexes on FK columns for all sim tables
    - _Requirements: 10.1, 10.6, 10.7_

- [ ] 3. Create migration for RLS policies and privileges
  - Revoke default privileges on tables, sequences, functions from public, anon, authenticated in schema public
  - Enable RLS on all tables: scales, user_profiles, human_responses, share_links, pipeline_runs, stage_results, agent_decisions, dropped_items, interrupts, item_edits, sim_personas, sim_responses, sim_cfa_rehearsals
  - Create RLS policies for `scales`: authenticated SELECT (creator_id = auth.uid()), INSERT (creator_id = auth.uid() AND status = 'draft'), UPDATE (creator_id = auth.uid())
  - Create RLS policies for `user_profiles`: authenticated SELECT/UPDATE (id = auth.uid())
  - Create RLS policies for `human_responses`: authenticated SELECT (scale_id IN owned scales)
  - Create RLS policies for `share_links`: authenticated SELECT/INSERT/UPDATE/DELETE (scale_id IN owned scales AND purpose = 'share')
  - Create RLS policies for pipeline traceability tables: authenticated SELECT (run owned by user), UPDATE on interrupts (answer fields only, unanswered only, owned run)
  - Create RLS policies for sim tables: authenticated SELECT (run owned by user)
  - Grant table privileges: scales (SELECT/INSERT/UPDATE to authenticated), user_profiles (SELECT/UPDATE to authenticated), no INSERT/UPDATE/DELETE on human_responses to authenticated/anon, share_links per RLS, pipeline/sim read-only to authenticated
  - _Requirements: 5.1a, 5.6, 6.2, 6.3, 7.1, 9.1–9.4, 10.3–10.5, 11.9–11.11, 15.1, 15.2, 15.6_

- [ ] 4. Create migration for trigger functions and triggers
  - [ ] 4.1 Create trigger function: set_updated_at (SECURITY INVOKER)
    - Function sets NEW.updated_at = now()
    - Set search_path = ''
    - Attach BEFORE UPDATE trigger to `scales` and `user_profiles`
    - _Requirements: 2.11, 4.6_
  - [ ] 4.2 Create trigger function: enforce_scale_lifecycle (SECURITY INVOKER)
    - Classify writes by current_user (authenticated = Creator, service_role = Service_Role, postgres = definer context)
    - Reject source_type changes for all roles
    - Enforce status transitions (draft→published, published→archived, draft→archived only)
    - Reject published→draft and any change out of archived
    - Freeze creator_role on published/archived for all roles
    - Freeze data_policy on published/archived for all roles (independent check)
    - Freeze Frozen_Fields (items, dimensions, response_format, hide_results) on published/archived when current_user = 'authenticated'
    - Reject authenticated changes to validity_tier or response_count in any status
    - Set search_path = ''
    - Attach BEFORE UPDATE trigger to `scales`
    - _Requirements: 2.1a, 2.6f, 2.11a–2.11f, 3.4, 3.4b, 6.1i (via data_policy freeze), 9.8, D-OWN-ROLE_
  - [ ] 4.3 Create trigger function: validate_and_normalize_scale_insert (SECURITY INVOKER)
    - Validate item integrity: each item has unique id within scale, boolean reverse_keyed (default false if absent), dimension exists in dimensions array
    - Reject app_built scale with any reverse_keyed = true item
    - Accept external scale with license_status 'open' with reverse_keyed items
    - Coerce NULL validity_tier to 0 for app_built, leave NULL for external
    - Coerce missing/NULL data_policy to 'research' for external, leave NULL for app_built
    - Reject authenticated insert with non-default validity_tier or non-zero response_count
    - Set search_path = ''
    - Attach BEFORE INSERT trigger to `scales`
    - _Requirements: 2.5, 2.7b, 2.7c, 2.7e, 2.12–2.15, 2.17, 2.18, 3.4a, D-OWN-ROLE_
  - [ ] 4.4 Create trigger function: validate_share_link (SECURITY INVOKER)
    - Reject Catalog_Link write when current_user = 'authenticated'
    - Reject purpose change for all roles
    - Validate Catalog_Link references catalog-visible, takeable scale (published, research, non-empty items, license open if external)
    - Set search_path = ''
    - Attach BEFORE INSERT/UPDATE trigger to `share_links`
    - _Requirements: 6.1g, 6.1h, 6.4a, 6.4b, 6.5, D-OWN-ROLE_
  - [ ] 4.5 Create trigger function: create_catalog_link (SECURITY DEFINER)
    - Fire AFTER INSERT/UPDATE on `scales`
    - When scale becomes catalog-visible (published, research, non-empty items, license open if external) AND no Catalog_Link exists: insert one Catalog_Link (token gen_random_uuid()::text, purpose 'catalog', active true, null expires_at, null max_uses, use_count 0)
    - Set search_path = ''
    - Function owned by postgres
    - _Requirements: 6.1j, 6.1k, 6.1l, D-OWN-4_
  - [ ] 4.6 Create trigger function: maintain_response_count (SECURITY DEFINER)
    - Fire AFTER INSERT on human_responses: increment scales.response_count
    - Fire AFTER DELETE on human_responses: decrement scales.response_count
    - Set search_path = ''
    - Function owned by postgres
    - _Requirements: 8.1, 8.1a, 8.2, 8.3, 8.5, D-OWN-4_
  - [ ] 4.7 Create trigger function: track_item_edits (SECURITY DEFINER)
    - Fire AFTER UPDATE on `scales` when items JSONB changes
    - Insert row into item_edits with scale_id, item_id, edit type, previous/new text
    - Set search_path = ''
    - Function owned by postgres
    - _Requirements: 11.12, D-OWN-4_
  - [ ] 4.8 Create trigger function: handle_new_user (SECURITY DEFINER)
    - Fire AFTER INSERT on auth.users
    - Insert profile row: id = new.id, role = CASE WHEN raw_user_meta_data->>'role' IN ('scientist','business') THEN that value ELSE NULL END
    - ON CONFLICT (id) DO NOTHING for idempotence
    - Set search_path = ''
    - Function owned by postgres
    - _Requirements: 4.1a–4.1c, D-OWN-4_

- [ ] 5. Create migration for RPC functions
  - [ ] 5.1 Create function: catalog_list(search_term text default null) RETURNS TABLE
    - SECURITY DEFINER, search_path = '', owned by postgres
    - Return columns: id, name, construct_name, source_type, citation, doi, license_status, verification_note, dimensions, validity_tier, response_count, search_vector match score, catalog_link_token (LEFT JOIN to share_links WHERE purpose = 'catalog')
    - Filter: status = 'published' AND data_policy = 'research'
    - When search_term supplied: WHERE search_vector @@ plainto_tsquery('english', search_term), order by ts_rank
    - Never return: pipeline log, dropped items, creator_id, construct_framework, share-purpose tokens
    - GRANT EXECUTE to anon, authenticated; REVOKE from public
    - _Requirements: 5.1, 5.1a, 5.3, 5.3a, 5.4, D-OWN-5_
  - [ ] 5.2 Create function: catalog_scale(p_scale_id uuid) RETURNS TABLE
    - SECURITY DEFINER, search_path = '', owned by postgres
    - Return same columns as catalog_list for a single scale by id
    - Same filters: published, research
    - GRANT EXECUTE to anon, authenticated; REVOKE from public
    - _Requirements: 5.1, 5.3, D-OWN-5_
  - [ ] 5.3 Create function: resolve_share_link(p_token text) RETURNS TABLE
    - SECURITY DEFINER, search_path = '', owned by postgres
    - Return columns: scale_id, name, construct_name, items, dimension_names (extracted from dimensions JSONB), response_format, data_policy, hide_results, validity_tier
    - Check: link active, unexpired (expires_at IS NULL OR > now()), under limit (max_uses IS NULL OR use_count < max_uses), scale published
    - Return same empty result for every failure case
    - Do NOT increment use_count
    - Same checks and columns for catalog and share purpose
    - GRANT EXECUTE to anon, authenticated; REVOKE from public
    - _Requirements: 6.6, 6.6a, 6.7, 6.8, 6.9, 6.10_
  - [ ] 5.4 Create function: submit_response(p_token text, p_answers jsonb, p_completion_time int default null, p_user_agent text default null) RETURNS jsonb
    - SECURITY DEFINER, search_path = '', owned by postgres
    - SELECT share_link FOR UPDATE (serialize max_uses race)
    - Validate: link active/unexpired/under-limit, scale published; reject with generic error if any fails
    - Validate answers: every scale item present, no extra ids, all values in response_format range, no null answers; reject entire submission if any fails, store no row, leave use_count and response_count unchanged
    - Ignore any data_policy, scale_id, score, user_id in p_answers
    - Score on server: for each item, scored = reverse_keyed ? (min_option + max_option - raw) : raw; dimension_score[d] = mean(scored values in d); store unrounded
    - Copy data_policy from scale (never from caller)
    - INSERT human_responses (scale_id, answers=raw, dimension_scores, data_policy, completion_time, user_agent)
    - UPDATE share_links SET use_count = use_count + 1
    - Return {status:'ok', dimension_scores} if NOT hide_results, else {status:'ok'}
    - Enforce size bounds on p_answers, p_completion_time, p_user_agent (document in README)
    - GRANT EXECUTE to anon, authenticated; REVOKE from public
    - _Requirements: 7.2–7.15, 8.8, 8.8a, 8.8b_
  - [ ] 5.5 Create function: response_summary(p_scale_id uuid, p_min_n int) RETURNS jsonb
    - SECURITY DEFINER, search_path = '', owned by postgres
    - Check scale is catalog-visible (published, research); return no data if not
    - If p_min_n IS NULL: raise error naming missing parameter
    - If response_count < p_min_n: return {response_count} with no dimension summaries
    - Else: return {response_count, dimensions: [{name, mean, stddev, min, max, quartiles}]} from human_responses WHERE scale_id = p_scale_id
    - Select scales by catalog visibility and stored data_policy only (no special case for external)
    - Read no sim table
    - GRANT EXECUTE to service_role only; REVOKE from public, anon, authenticated
    - _Requirements: 9.5, 9.5a–9.5c, 9.6, 9.7, 9.7a, 9.7b, 10.8_
  - [ ] 5.6 Create function: ping() RETURNS text
    - SECURITY INVOKER (default)
    - Return 'pong'
    - Touch no table, read no application data
    - GRANT EXECUTE to anon, authenticated; REVOKE from public
    - _Requirements: 13.1, 13.2, 13.3_

- [ ] 6. Checkpoint: verify migrations apply cleanly
  - Run `supabase start` (if not already running)
  - Run `supabase db reset` on a clean local database
  - Confirm all migrations apply without error
  - Confirm all tables, indexes, triggers, functions exist via `\d` or `pg_catalog` queries

- [ ] 7. Create seed mechanism
  - Create `supabase/seed.sql` with header comment stating this file is run after migrations by `supabase db reset`
  - File inserts NO scale row, NO item text, NO DOI, NO citation, NO license claim
  - Add comment: "External_Scale rows are added by a separate seed catalog task with verified sources"
  - _Requirements: 12.1, 12.2, 12.3_

- [ ] 8. Create Supabase client factories
  - [ ] 8.1 Create browser client factory
    - Create `src/lib/supabase/client.ts`
    - Export `createClient` using `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
    - Throw at startup if either variable missing, naming the missing variable
    - Read both variables with literal access: `process.env.NEXT_PUBLIC_SUPABASE_URL` and `process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Next.js puts only literal access into browser code, so never use `process.env[name]`
    - Never read `SUPABASE_SECRET_KEY` and never import `admin.ts` in this file
    - _Requirements: 14.3, 14.4a, 14.6_
  - [ ] 8.2 Create service-role client factory
    - Create `src/lib/supabase/admin.ts`
    - Export `createClient` using `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`
    - Throw at startup if any variable missing, naming the missing variable
    - Add comment: "Service_Role client — never import in browser code"
    - Install the `server-only` package with `npm install server-only` and make `import "server-only";` the first line of `admin.ts`
    - _Requirements: 14.3, 14.4b, 14.6_
  - [ ] 8.3 Create environment validation module
    - Create `src/lib/supabase/env.ts`
    - Export two functions. `checkPublicEnv()` checks `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (prefix `sb_publishable_`). `checkSecretEnv()` checks `SUPABASE_SECRET_KEY` (prefix `sb_secret_`) and is called only from `admin.ts`
    - Before writing the prefix checks, run `supabase status` and read the local key format. If the local keys do not start with `sb_publishable_` and `sb_secret_`, skip only the prefix check when `NODE_ENV` is `development`, and tell the owner
    - Throw a descriptive error naming any missing or malformed variable
    - _Requirements: 14.1a, 14.6_

- [ ] 9. Update .env.example with Supabase variables
  - Add `NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co`
  - Add `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`
  - Add `SUPABASE_SECRET_KEY=sb_secret_...`
  - Add comment: "Publishable key and URL are public values; the secret key is server-only and never uses the `NEXT_PUBLIC_` prefix"
  - Add comment: "Legacy NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are replaced by the above"
  - _Requirements: 14.1, 14.1a, 14.1b, 14.2_

- [ ] 10. Create pgTAP test suite
  - [ ] 10.1 Create test: schema_objects.test.sql
    - Use pgTAP `has_table`, `has_index`, `has_trigger`, `has_function`
    - Assert all tables exist with expected columns
    - Assert all indexes exist (search_vector GIN, token unique, one_catalog_link_per_scale partial, FK indexes)
    - Assert all triggers exist and are attached to correct tables
    - Assert all functions exist with correct parameter types
    - Assert RLS enabled on all tables: `SELECT relname FROM pg_class JOIN pg_namespace ON ... WHERE relrowsecurity = true`
    - _Requirements: 16.4_
  - [ ] 10.2 Create test: anon_denied.test.sql
    - Set role anon with `SET LOCAL ROLE anon`
    - Assert direct INSERT into human_responses fails with permission error
    - Assert direct SELECT on share_links fails with permission error
    - Assert direct SELECT on scales (with any WHERE clause) fails with permission error
    - _Requirements: 16.5_
  - [ ] 10.3 Create test: submit_bad_link.test.sql
    - Set role anon
    - Insert test scale (as postgres), create share_link with known token, then update to inactive/expired/max_uses exhausted
    - Also create draft scale
    - Call submit_response with each bad token: unknown, inactive, expired, exhausted, draft scale
    - Assert same generic error message for each case
    - _Requirements: 16.6_
  - [ ] 10.4 Create test: submit_validation.test.sql
    - Set role anon
    - Create valid scale+link (as postgres)
    - Call submit_response with: missing answer for one item, null answer for one item, unknown item id, out-of-range value, empty answers object
    - Assert each rejects, stores no human_response row, leaves use_count and response_count unchanged
    - _Requirements: 16.7, 16.7a_
  - [ ] 10.5 Create test: submit_policy_copy.test.sql
    - Set role anon
    - Create scale with data_policy 'research' (as postgres)
    - Call submit_response with p_answers containing embedded {"data_policy": "private"}
    - Assert stored human_response has data_policy = 'research'
    - _Requirements: 16.8_
  - [ ] 10.6 Create test: scoring.test.sql (includes Property 1 & 2)
    - Create test scale with response_format {min_option:0, max_option:10} (not starting at 1), two dimensions, unequal items per dimension, mix of reverse_keyed true/false
    - Property 1: for 100 generated answers (use `SELECT setseed(0.42)` for reproducibility), verify rev(rev(a)) = a, rev(min) = max, rev(max) = min, rev(a) in range
    - Property 2: for 100 generated complete answer sets, verify each stored dimension_score = arithmetic_mean(scored values), all scores in [min_option, max_option]
    - Assert stored answers equal submitted (raw, before reverse scoring)
    - Assert item inserted without reverse_keyed stored as reverse_keyed = false
    - Assert app_built scale rejects item with reverse_keyed = true
    - Assert external scale with license_status 'open' accepts item with reverse_keyed = true
    - On assertion failure: use diag() or RAISE NOTICE to print the failing generated inputs
    - Add comment at top: "Property 1: Reverse scoring involution. Property 2: Dimension score is arithmetic mean."
    - _Requirements: 16.9, 16.9a–16.9f, Property 1, Property 2_
  - [ ] 10.7 Create test: count_and_use.test.sql
    - Set role anon
    - Create scale+link, note initial response_count and use_count
    - Call submit_response with valid answers
    - Assert response_count increased by exactly 1
    - Assert use_count increased by exactly 1
    - Set role authenticated (Creator A)
    - Create owned scale+link
    - Call submit_response
    - Assert response_count increased by exactly 1
    - _Requirements: 16.10, 8.2a_
  - [ ] 10.8 Create test: max_uses_boundary.test.sql
    - Create scale+link with max_uses = 2
    - Submit 3 responses sequentially
    - Assert exactly 2 succeed, 3rd rejected, use_count = 2
    - _Requirements: 16.11_
  - [ ] 10.9 Create test: resolve_share_link.test.sql
    - Create valid share_link
    - Call resolve_share_link(token)
    - Assert returns columns: scale_id, name, construct_name, items, dimension_names, response_format, data_policy, hide_results, validity_tier
    - Create bad links (inactive, expired, at-limit, draft scale)
    - Assert each returns same empty result
    - _Requirements: 16.12_
  - [ ] 10.10 Create test: catalog_visibility.test.sql
    - Set role anon
    - Create: published research scale, published external scale (license_status 'open', with items), published private scale, draft scale, archived scale (all as postgres; the app-built scales belong to Creator B)
    - Assert a Catalog_Link exists for the research scale and for the external scale; the trigger from task 4.5 creates them; never insert catalog links by hand
    - Create Creator_Share_Link for the private scale
    - Call catalog_list()
    - Assert returns published research + external, NOT private/draft/archived
    - Assert returned catalog_link_token is non-null for research/external, and no share token appears
    - Still as anon: assert a direct SELECT of the creator_id column from scales fails with a permission error
    - Still as anon: assert a direct SELECT of the construct_framework column from scales fails with a permission error
    - Set role authenticated (Creator A) with the impersonation pattern in Notes
    - Assert a direct SELECT on scales returns no published research scale of Creator B and no external scale
    - Call catalog_list()
    - Assert it returns both the research scale and the external scale
    - Never revoke a column privilege from authenticated: a Creator reads every column of their own scales
    - _Requirements: 16.13, 16.13a, 16.13b, 16.13c_
  - [ ] 10.11 Create test: share_links.test.sql
    - Set role authenticated (Creator A)
    - Create owned scale (private)
    - Insert share_link without purpose value
    - Assert stored with purpose = 'share'
    - Attempt INSERT/UPDATE/DELETE on catalog-purpose link
    - Assert all rejected
    - Attempt to change purpose of owned share link
    - Assert rejected
    - Create owned scale (research, published, with items)
    - Assert exactly one Catalog_Link created
    - Set role service_role
    - Attempt to insert second Catalog_Link for same scale
    - Assert rejected (one_catalog_link_per_scale)
    - Attempt Catalog_Link INSERT with non-null expires_at, non-null max_uses, active = false
    - Assert each rejected
    - Create scale with data_policy 'private'
    - Attempt Catalog_Link INSERT
    - Assert rejected
    - Create external scale with license_status 'unknown', no items
    - Attempt Catalog_Link INSERT
    - Assert rejected
    - Create scale with Catalog_Link, attempt UPDATE to data_policy 'private'
    - Assert rejected
    - _Requirements: 16.14, 16.14a–16.14f_
  - [ ] 10.12 Create test: catalog_link.test.sql
    - Set role anon
    - Create published external scale (license_status 'open', items, as postgres)
    - Assert Catalog_Link created by trigger
    - Call resolve_share_link(catalog_token)
    - Assert returns Req 6.6 columns
    - Call submit_response(catalog_token, valid_answers)
    - Assert succeeds
    - Assert stored human_response has data_policy = 'research'
    - Assert response_count increased by 1
    - Assert Catalog_Link use_count increased by 1
    - Create published app_built scale (data_policy 'research', items, as postgres)
    - Assert Catalog_Link created by trigger
    - Repeat resolve + submit for app_built
    - Set role authenticated (Creator A)
    - Create owned draft scale (data_policy 'research', items)
    - Update status to 'published'
    - Assert exactly one Catalog_Link for owned scale
    - _Requirements: 16.14g, 16.14h, 16.14i, 6.1l_
  - [ ] 10.13 Create test: hide_results.test.sql
    - Create scale with hide_results = true, data_policy = 'private'
    - Call submit_response
    - Assert returns {status:'ok'} with no dimension_scores
    - Attempt to create scale with hide_results = true, data_policy = 'research'
    - Assert rejected
    - _Requirements: 16.15_
  - [ ] 10.14 Create test: creator_write_protection.test.sql
    - Set role authenticated (Creator A)
    - Create owned draft scale
    - Set role authenticated (Creator B)
    - Assert SELECT from scales returns no row of Creator A
    - Assert SELECT from human_responses, share_links, pipeline_runs of Creator A returns no rows
    - Set role authenticated (Creator A)
    - Attempt UPDATE validity_tier on owned draft
    - Assert rejected
    - Attempt UPDATE response_count on owned draft
    - Assert rejected
    - Attempt INSERT scale with non-default validity_tier
    - Assert rejected
    - Attempt INSERT scale with non-default response_count
    - Assert rejected
    - Set role service_role
    - UPDATE validity_tier to 3 on app_built scale
    - Assert succeeds
    - Set role authenticated (Creator A)
    - Create owned published scale
    - Attempt UPDATE items, dimensions, response_format, hide_results (when data_policy 'private')
    - Assert each rejected
    - Attempt status transitions: published→draft, archived→published, archived→draft
    - Assert each rejected
    - Attempt status transitions: published→archived, draft→archived
    - Assert each succeeds
    - Attempt DELETE on owned draft
    - Assert rejected
    - Attempt DELETE on owned published scale
    - Assert rejected
    - Set role service_role
    - Create scale with no human_responses
    - DELETE scale
    - Assert succeeds, share_links removed, pipeline_run.scale_id set to null
    - Create scale with one human_response
    - Attempt DELETE
    - Assert rejected, scale and human_response remain
    - Attempt INSERT/UPDATE app_built with creator_role 'business' + data_policy 'research'
    - Assert rejected
    - Attempt INSERT/UPDATE app_built with creator_role 'scientist' + data_policy 'private'
    - Assert rejected
    - Create profile for Creator A with role 'scientist'
    - Create scale for Creator A with creator_role 'scientist'
    - UPDATE profile role to 'business'
    - Assert scale creator_role and data_policy unchanged
    - Set role authenticated (Creator A)
    - Create published app_built scale
    - Attempt UPDATE creator_role
    - Assert rejected
    - Set role service_role
    - Attempt UPDATE creator_role on same scale
    - Assert rejected
    - Attempt INSERT app_built with non-null data_policy, null creator_role
    - Assert rejected
    - INSERT app_built draft with null data_policy
    - Assert succeeds
    - Set role authenticated (Creator A)
    - Attempt INSERT scale with status 'published'
    - Assert rejected
    - Attempt INSERT scale with status 'archived'
    - Assert rejected
    - INSERT scale with status 'draft'
    - Assert succeeds
    - _Requirements: 16.16, 16.16a–16.16p_
  - [ ] 10.15 Create test: pipeline_rls.test.sql
    - Set role authenticated (Creator A)
    - Create owned pipeline_run with stage_results, dropped_items, interrupts (as postgres)
    - SELECT from each traceability table
    - Assert all rows returned
    - Create unanswered interrupt
    - UPDATE answer field
    - Assert succeeds
    - UPDATE answer again on answered interrupt
    - Assert rejected
    - Set role authenticated (Creator B)
    - SELECT from Creator A's pipeline_run
    - Assert no rows
    - _Requirements: 16.17_
  - [ ] 10.16 Create test: sim_isolation.test.sql (includes Property 4)
    - Create scale+link (as postgres)
    - Note initial response_count
    - Insert 50 rows into sim_personas, sim_responses, sim_cfa_rehearsals (as postgres, FK to a pipeline_run)
    - Property 4: verify response_count unchanged, human_response query returns no sim row, aggregate RPC (call as service_role) returns no sim data, catalog result unchanged
    - Repeat for varying sim row counts (0, 1, 100) with `SELECT setseed(0.42)` for reproducibility
    - On failure: print sim row count via diag()
    - Add comment: "Property 4: Simulated rows never affect human counts or aggregates."
    - _Requirements: 16.18, Property 4_
  - [ ] 10.17 Create test: aggregate_rpc.test.sql
    - Set role anon
    - Call response_summary
    - Assert fails with permission error
    - Set role authenticated (Creator A)
    - Create owned scale
    - Call response_summary on owned scale
    - Assert fails with permission error
    - Set role service_role
    - Create catalog-visible research scale with 10 human_responses
    - Call response_summary(scale_id, 5)
    - Assert returns {response_count:10, dimensions:[...]}
    - Call response_summary(scale_id, 20)
    - Assert returns {response_count:10} with no dimension summaries
    - Create private scale
    - Call response_summary
    - Assert returns no data
    - Call response_summary(scale_id, NULL)
    - Assert raises error naming missing parameter
    - _Requirements: 16.18a, 16.18b, 16.18c_
  - [ ] 10.18 Create test: external_scales.test.sql
    - Set role service_role
    - Create external scale with license_status 'closed', attempt INSERT with non-empty items
    - Assert rejected
    - INSERT external scale without license_status
    - Assert stored with license_status = 'unknown'
    - Attempt INSERT external with data_policy 'private'
    - Assert rejected
    - Attempt UPDATE existing external to data_policy 'private'
    - Assert rejected
    - Attempt UPDATE existing external to data_policy NULL
    - Assert rejected
    - INSERT external with explicit NULL data_policy
    - Assert stored with data_policy = 'research'
    - INSERT external without data_policy value
    - Assert stored with data_policy = 'research'
    - Set role anon
    - Submit response to published external (license_status 'open')
    - Assert stored human_response has data_policy = 'research'
    - Set role authenticated (Creator A)
    - SELECT human_responses of external scale
    - Assert no rows (external has no creator)
    - INSERT app_built without data_policy value
    - Assert stored with NULL data_policy
    - Set role authenticated (Creator A)
    - Attempt INSERT scale with source_type 'external'
    - Assert rejected (creator_id non-null, external must have null creator)
    - Set role authenticated (Creator A) on owned draft scale
    - Attempt UPDATE source_type
    - Assert rejected
    - Set role service_role on app_built and external scales
    - Attempt UPDATE source_type on each
    - Assert both rejected
    - Attempt INSERT/UPDATE external with non-null creator_id, non-null creator_role, non-null validity_tier
    - Assert each rejected
    - _Requirements: 16.19, 16.19a–16.19i_
  - [ ] 10.19 Create test: profile_role.test.sql
    - Attempt direct INSERT profile with role 'respondent'
    - Assert rejected
    - Set role postgres
    - INSERT into auth.users with raw_user_meta_data->>'role' = 'scientist'
    - Assert profile created with role = 'scientist'
    - INSERT into auth.users with no raw_user_meta_data->>'role'
    - Assert profile created with role = NULL
    - INSERT into auth.users with raw_user_meta_data->>'role' = 'respondent'
    - Assert profile created with role = NULL
    - INSERT into auth.users with raw_user_meta_data->>'role' = 'invalid'
    - Assert profile created with role = NULL
    - _Requirements: 16.20, 16.20a, 16.20b, 16.20c_
  - [ ] 10.20 Create test: ping.test.sql
    - Set role anon
    - Call ping()
    - Assert returns 'pong'
    - Assert no application data in result
    - _Requirements: 16.21_
  - [ ] 10.21 Create test: security_hardening.test.sql
    - Query pg_class for all tables in schema public, assert relrowsecurity = true for each
    - Query pg_proc for all SECURITY DEFINER functions in schema public, assert proconfig contains 'search_path=""' for each
    - Query pg_proc for check trigger functions (enforce_scale_lifecycle, validate_and_normalize_scale_insert, validate_share_link, set_updated_at), assert prosecdef = false for each (SECURITY INVOKER)
    - Query pg_proc for privileged-write trigger functions (maintain_response_count, create_catalog_link, track_item_edits, handle_new_user), assert prosecdef = true AND 'search_path=""' in proconfig for each
    - Assert each listed function exists (has_function check)
    - _Requirements: 16.22, D-OWN-ROLE_
  - [ ] 10.22 Create test: seed_empty.test.sql
    - After `supabase db reset`, query scales table
    - Assert `COUNT(*) = 0` (no scale rows inserted by seed.sql)
    - _Requirements: 16.23_

- [ ] 11. Create supabase/README.md
  - Document local setup: `supabase start`, `supabase db reset`, `supabase test db`
  - Document where local publishable and secret keys appear: `supabase start` / `supabase status` output
  - Document cloud setup: `supabase link --project-ref <ref>`, `supabase db push`
  - Document where cloud keys appear: Settings → API Keys in Supabase dashboard
  - Document never-edit-an-applied-migration rule
  - Document each RPC: caller roles, inputs, error behavior (submit_response, resolve_share_link, response_summary, catalog_list, catalog_scale, ping)
  - Document privacy model: which role reads which table, why business data stays private (authenticated reads own scales only, anon has no SELECT on scales/share_links, service_role only caller of aggregate RPC)
  - Document free-plan limits (link to official Supabase docs) and pause-after-inactivity behavior
  - Document environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public), `SUPABASE_SECRET_KEY` (server-only, never with the `NEXT_PUBLIC_` prefix)
  - Document keep-alive curl call to ping using NEXT_PUBLIC_SUPABASE_URL and publishable key on apikey header, interval under 7 days, run by owner VPS cron (this spec creates no scheduler)
  - Document size bounds enforced by submit_response on p_answers, p_completion_time, p_user_agent
  - Document PublishingProcess refinement: Creator publishes via UPDATE status through RLS; SECURITY DEFINER trigger creates Catalog_Link
  - _Requirements: 17.1–17.5, 1.4, 12.3, 12.4, 13.4, 13.5, 14.5, 7.15_

- [ ] 12. Final checkpoint: run full test suite
  - Run `supabase test db`
  - Confirm all pgTAP tests pass
  - Confirm property tests with setseed() are reproducible
  - Confirm security_hardening.test.sql asserts correct trigger security modes

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP (none in this plan — all tasks are required)
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests (1–4) validate universal correctness properties with 100+ generated cases
- Example/edge-case/integration tests validate constraints, RLS, privileges, uniform-failure RPCs
- Tests use setseed() for reproducibility and print failing inputs via diag()
- SECURITY DEFINER vs SECURITY INVOKER modes are verified by security_hardening.test.sql
- All migrations, triggers, and RPCs use `search_path = ''` with schema-qualified references
- No real DOI, citation, license claim or scale item text in any migration, seed or test
- Tests use Synthetic_Fixtures inside rolled-back transactions
- Impersonation pattern for every pgTAP test: inside the test transaction, as postgres, insert Creator A and Creator B into `auth.users` with fixed UUIDs. To act as a Creator: `select set_config('request.jwt.claims', json_build_object('sub', '<uuid>', 'role', 'authenticated')::text, true);` then `set local role authenticated;`. To act as anon: `set local role anon;`. To act as Service_Role: `set local role service_role;`. To return to postgres: `reset role;`. Every test uses this pattern.
- Migration file timestamps increase in task order: 2.1, 2.2, 2.3, 2.4, 2.5, then 3, 4, 5. One migration file per task.
- Open item: a cookie-based server client for Creator sessions (`@supabase/ssr`) is deferred to the auth/UI spec.
- Dependencies: Next.js scaffold from config-structure must exist; .env.example created after client factories exist

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1"]
    },
    {
      "id": 1,
      "tasks": ["2.1", "2.2", "2.3", "2.4", "2.5"]
    },
    {
      "id": 2,
      "tasks": ["3"]
    },
    {
      "id": 3,
      "tasks": ["4.1", "4.2", "4.3", "4.4"]
    },
    {
      "id": 4,
      "tasks": ["4.5", "4.6", "4.7", "4.8"]
    },
    {
      "id": 5,
      "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6"]
    },
    {
      "id": 6,
      "tasks": ["6"]
    },
    {
      "id": 7,
      "tasks": ["7"]
    },
    {
      "id": 8,
      "tasks": ["8.1", "8.2", "8.3"]
    },
    {
      "id": 9,
      "tasks": ["9"]
    },
    {
      "id": 10,
      "tasks": [
        "10.1",
        "10.2",
        "10.3",
        "10.4",
        "10.5",
        "10.6",
        "10.7",
        "10.8",
        "10.9",
        "10.10",
        "10.11",
        "10.12",
        "10.13",
        "10.14",
        "10.15",
        "10.16",
        "10.17",
        "10.18",
        "10.19",
        "10.20",
        "10.21",
        "10.22"
      ]
    },
    {
      "id": 11,
      "tasks": ["11"]
    },
    {
      "id": 12,
      "tasks": ["12"]
    }
  ]
}
```
