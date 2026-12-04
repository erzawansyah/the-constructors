---
inclusion: fileMatch
fileMatchPattern: ["supabase/**", "src/lib/supabase/**"]
---

# Database Schema — Supabase (PostgreSQL)

Rules for every change under `supabase/`. The approved spec is `.kiro/specs/supabase-schema/` (requirements.md and design.md). The schema itself lives only in `supabase/migrations/`; this file states the rules and does not repeat SQL bodies.

## Hosting

- **Supabase Cloud, free plan.** Not self-hosted.
- Local development: `supabase start`, `supabase db reset` (migrations, then `supabase/seed.sql`), `supabase test db`.
- Cloud: `supabase link --project-ref <ref>` once, then `supabase db push`.
- Migrations: `supabase/migrations/YYYYMMDDHHMMSS_description.sql`. Never edit an applied migration; add a new one. A migration holds no secret, key, password, project ref, or psychometric threshold number.
- Free projects pause after about a week of low activity. `ping()` exists for the owner's VPS cron; the call is documented in `supabase/README.md`.

## Keys and environment variables

| Variable | Value format | Where |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | project URL | browser and server (public) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` | browser and server (public) |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | server and pipeline worker only; never `NEXT_PUBLIC_`, never committed |

The publishable key runs as `anon`, or as `authenticated` with a Creator session. The secret key runs as `service_role` (bypasses RLS). The URL and publishable key are public by design; RLS, privileges and `SECURITY DEFINER` RPCs are the protection. The legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are replaced and must not be used. `.env.example` holds placeholders only.

## Who is who

- **Respondents are anonymous.** No account, profile or identity column for respondents, for any data policy. There is no `respondent` profile role.
- **Creators** (scientist, business) have accounts. `handle_new_user` (definer trigger on `auth.users`) creates the profile; the role comes from signup metadata if it is `scientist` or `business`, otherwise null. Signup is never blocked. The profile role is only a default; each scale stores its own `creator_role`.

## Tables (see the migrations for columns)

- `scales`: app-built and external scales. Items are a JSONB array; one `response_format` per scale; items carry `reverse_keyed` (default false).
- `user_profiles`: one per Creator, role `scientist`, `business` or null.
- `human_responses`: real submissions only. Raw answers, unrounded dimension scores, `data_policy` copied from the scale. No identity column.
- `share_links`: `purpose` is `catalog` or `share` (default `share`).
- Traceability (NFR-1): `pipeline_runs`, `stage_results`, `agent_decisions`, `dropped_items`, `interrupts`, `item_edits`, `agent_calls` (one Trace_Record per model call; `service_role` writes; `authenticated` selects only rows of its own runs through RLS; `anon` has no access; rows cascade when their pipeline run is deleted), `worker_state` (`service_role` only, no grant to `authenticated` or `anon`). Creators answer interrupts only through `answer_interrupt`, never by a direct UPDATE. `interrupts.purpose` is a nullable `text` column: a machine-readable tag of a stage question (for example the interviewer's checklist item or clinical gate). Rows from stub stages and earlier runs keep a null purpose. Agent specs extend these with new migrations, not by changing existing columns.
- `literature_research_entries` (literature-agent SC-L1): the Research_Store, one row per Tool_Call_Record, Draft_Report (at most one per run), scale match or key-decision check of a run's Literature_Stage, so a resumed attempt does not search again. `kind` is `tool_call`, `draft_report`, `scale_match`, `key_decision_check` or `framework_revision` (the framework revised after the theory choices, subject `framework`, one per run); `subject` is null only for `draft_report` and unique per `(run_id, kind)` otherwise; `seq` is positive and unique per run; `payload` is a JSON object holding tool metadata and model text, never a secret. `service_role` writes; `authenticated` selects only rows of its own runs through RLS (`literature_research_entries_select_own_run`); `anon` has no access; rows cascade when their pipeline run is deleted, and `stage_result_id` becomes null when its stage result is deleted.
- `item_pool_entries` (item-pool SC-IP1): the Item_Pool_Store, an append-only log of the item pool of a run. One row per state of an item or decision. `kind` is `item_version`, `item_status`, `language_flag`, `panel_rating`, `revision_request`, `coverage_decision`, `structural_result` or `selection`; `subject` is a non-empty text and unique per `(run_id, kind)`; `seq` is positive and unique per run; `payload` is a JSON object. A later state is a new row: the store never updates or deletes, by convention (the table has no trigger enforcing it; `service_role` holds all privileges). `service_role` writes; `authenticated` selects only rows of its own runs through RLS (`item_pool_entries_select_own_run`); `anon` has no access; rows cascade when their pipeline run is deleted, and `stage_result_id` becomes null when its stage result is deleted. The unique constraints are `item_pool_entries_run_seq` and `item_pool_entries_run_kind_subject`.
- External scale DOIs (literature-agent SC-L2): the CHECK `scales_external_doi_normalized` requires every external DOI, from every writer (including a later seed), to be in Normalized_DOI form: no surrounding space, no ASCII upper case, shape `10.<digits>/<non-space text>`, no resolver prefix. A null DOI is allowed. App-built rows are unaffected. The partial unique index `scales_external_doi_unique` allows one external scale per DOI. `upsert_external_scale(p_run_id, p_name, p_construct_name, p_citation, p_doi, p_verified_at)` is the only catalog write path of the literature stage (`SECURITY DEFINER`, empty `search_path`, EXECUTE for `service_role` only). Any null parameter raises `22004`. It inserts a draft external row (`items = '[]'`, `license_status = 'unknown'`, `data_policy = 'research'`, null creator, role and tier, `pipeline_run_id` = the run) and writes `verification_note` as JSON built in SQL with exactly `kind`, `source`, `doi`, `verified_at`, `run_id`. On a DOI conflict it changes nothing and returns the existing id. The draft row is not catalog-visible until published. `public.scales` gets no new column.
- Simulated data: `sim_personas`, `sim_responses`, `sim_cfa_rehearsals`. No FK, view, union or trigger links them to `human_responses`, `response_count`, aggregates or the catalog. Simulated data is never counted, scored or shown as human data. Idempotency keys (structural-and-rehearsal SC-SIM1, migration `20261204130000_sim_idempotency.sql`, additive and nullable, no grant, policy, trigger or view change): `sim_personas.persona_index` (integer) with `sim_personas_run_index_unique` unique `(run_id, persona_index)`; `sim_responses_persona_unique` unique `(persona_id)` on `sim_responses`; `sim_cfa_rehearsals.round` (integer) with `sim_cfa_rehearsals_run_round_unique` unique `(run_id, round)`. A retried simulation attempt therefore cannot insert the same persona, response or rehearsal twice. Null keys stay distinct, so rows that omit the new columns remain valid.

## Scale rules

- `source_type` is `app_built` or `external` and never changes after insert.
- **External scales:** `data_policy` is always `research` (null-safe CHECK; null on insert becomes `research`); `creator_id`, `creator_role` and `validity_tier` are null. Items only when `license_status = 'open'`; default license is `unknown`. Their evidence is described by citation fields, not by `validity_tier`. Only `service_role` inserts them.
- **App-built scales:** `data_policy` follows `creator_role` (business → private, scientist → research), checked whenever the policy is set; a draft may have a null policy; at publish creator, role and policy are all set. No reverse-keyed items. `hide_results = true` only on private scales (FR-RESP-6).
- **Lifecycle:** `draft → published → archived`, also `draft → archived`. Nothing returns to draft; archived is final. After publish, Creators cannot change items, dimensions, response format or `hide_results`. `data_policy` and `creator_role` of a published or archived scale cannot change for any role. A changed scale is a new draft row (no reference to the old one). Creators insert only `draft` rows.
- **Delete:** Creators cannot delete scales (they archive). `service_role` may delete a scale that has no human responses: `human_responses` RESTRICT, `share_links` CASCADE, `pipeline_runs.scale_id` SET NULL; `sim_*` rows cascade from their pipeline run.
- `validity_tier` (0–5, app-built only) and `response_count` are written only by `service_role` or definer code, in every status. Creator inserts leave them at their defaults (tier null → 0 for app-built).

## Access model

- **anon:** no direct privilege on any table, including no SELECT on `scales` or `share_links`. Uses only `catalog_list` / `catalog_scale`, `resolve_share_link`, `submit_response` and `ping`.
- **authenticated (Creator):** reads its own scales, own-scale responses, own `share` links, own profile and own pipeline/sim rows through RLS. Other Creators' catalog scales come only through the catalog functions. Cannot write catalog links.
- **service_role:** everything; the only caller of `response_summary`.
- Every migration revokes defaults explicitly (`REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `REVOKE EXECUTE ... FROM PUBLIC`) and grants back only what the design's grants table lists. Do not rely on Supabase default grants. RLS is enabled on every table.

## RPCs

All are `SECURITY DEFINER` with `set search_path = ''` and schema-qualified names, except `ping`.

- `catalog_list(search)` / `catalog_scale(scale_id)`: published scales with `data_policy = 'research'` only, the allowed columns only, plus the catalog link token. Never a share token, creator id, construct framework or pipeline data. Private scales are reachable only through a share link.
- `resolve_share_link(token)`: returns only what the respondent page needs. Every failure (unknown, inactive, expired, used up, scale not published) returns the same empty result. Does not change `use_count`.
- `submit_response(token, answers, ...)`: the only way to create a human response (no direct INSERT for anon or authenticated). Locks the link row, checks published and link validity, requires every item answered with a valid option, reverse-scores (`min_option + max_option - answer`), stores the mean per dimension unrounded, copies `data_policy` from the scale, ignores anything else in the answers object, increments `use_count` only. Returns scores unless the scale hides results.
- `response_summary(scale_id, min_n)`: EXECUTE for `service_role` only. Next.js server code passes `feedback_tiers.tier2_min` from `app-config/psychometric-procedure.yaml`; the SQL holds no number. Null `min_n` is an error.
- `ping()`: `SECURITY INVOKER`, reads nothing.
- `attach_run_scale(p_run_id, p_scale, p_validity_tier)` (report-and-review SC-REP1): EXECUTE for `service_role` only. Locks the run row, returns the existing `pipeline_runs.scale_id` when set (idempotent retry), refuses a null argument (`22004`), an unknown run (`P0002`) and a tier above 3 (`23514`, the ladder's human gate), then inserts one `app_built` `draft` scale (creator and role from the run, `data_policy` null) and sets `scale_id`. The partial unique index `scales_app_built_run_unique` allows one app-built scale per run.

Worker and pipeline RPCs changed by the interviewer-agent spec (each replaced its older signature with a drop and create; the old signatures no longer exist, so callers and pgTAP files use the new ones):

- `open_interrupt(..., p_purpose text default null)`: the eighth parameter is stored in `interrupts.purpose`. A call without it stores null. `service_role` only.
- `end_attempt(..., p_output jsonb default null)`: the eighth parameter. A non-null `p_output` with a status other than `succeeded` raises `22023`. With `succeeded` it is merged into `stage_results.metrics` under the key `output`, keeping the other metrics keys. Only a stage that declares `persistOutput` passes it. A Creator reads it through the existing `stage_results` RLS policy for own runs; there is no new policy or grant. `service_role` only.
- `finish_run(..., p_output jsonb default null)`: the ninth parameter, used by the final stage (the reporter), which ends through `finish_run` and not `end_attempt`. A non-null `p_output` with a null attempt id or a status other than `succeeded` raises `22023` before the worker lock. With `succeeded` it is merged into the ended attempt's `stage_results.metrics` under the key `output`, keeping the other metrics keys, in the same call that sets the terminal run status. Only a stage that declares `persistOutput` passes it; every other `finishRun` call passes null. Calls with eight arguments still resolve through the default. No new policy or grant. `service_role` only.
- `answer_interrupt(p_interrupt_id, p_answer, p_max_answer_chars integer)`: the third parameter is the free-text length limit. Application code reads it from `runs.max_answer_chars` in `app-config/pipeline-runtime.yaml` on every call and passes it unchanged; the SQL holds no number. A null limit raises `22004` before anything else. For a question without options the answer must be a JSON string (else `answer_refused_invalid_option`) of at most the limit in characters, counted with `char_length` (else `answer_refused_too_long`). Option questions get only the option check. A refused answer stores nothing and leaves the run `awaiting_input`. EXECUTE for `authenticated` only.

## Triggers and role checks

- **Classify writes by `current_user`, never `auth.role()`.** `auth.role()` reads the JWT claim, which stays `authenticated` inside definer code. A write is a Creator or anon write only when `current_user` is `authenticated` or `anon`; inside definer code `current_user` is the function owner.
- **Check triggers are `SECURITY INVOKER`** (lifecycle, scales insert checks, item validation, share_links guard). A definer check trigger would always see the owner and let every Creator write through.
- **Only privileged-write triggers are `SECURITY DEFINER`:** `maintain_response_count` (sole writer of `response_count`, AFTER INSERT/DELETE on `human_responses`), `create_catalog_link` (one catalog link when a scale becomes catalog-visible, on publish or seed), `track_item_edits`, `handle_new_user`.
- Invoker triggers must not depend on rows the caller cannot see. Example: "a scale with a catalog link cannot become private" is guaranteed by the published data-policy freeze, not by a `share_links` lookup.
- Catalog links: at most one per scale (partial unique index), active, no `expires_at`, no `max_uses`, only on published research scales with items.

## Thresholds and seed

- No psychometric threshold, loop bound or feedback-tier number in SQL. Values come from `app-config/` through application code.
- `supabase/seed.sql` holds no scale content. The seed catalog is a separate task with verified sources. Never write a DOI, citation, license claim or item text into migrations, tests or steering.

## Testing

- pgTAP via `supabase test db`, files in `supabase/tests/database/`, local stack only.
- Run each case as anon, Creator A, Creator B and `service_role` with `set local role ...` plus `set local request.jwt.claims`, so `current_user` is the real role.
- Synthetic fixtures only, inside a rolled-back transaction.
- Property loops call `setseed()` with a fixed seed and print the failing inputs.
- A schema test asserts the security mode (`prosecdef`) and fixed `search_path` of every trigger function.

## Changing this file

When a task changes the schema in a way that contradicts this file, the same task updates it.
