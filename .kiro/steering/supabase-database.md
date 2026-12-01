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
- Traceability (NFR-1): `pipeline_runs`, `stage_results`, `agent_decisions`, `dropped_items`, `interrupts`, `item_edits`, `agent_calls` (one Trace_Record per model call; `service_role` writes; `authenticated` selects only rows of its own runs through RLS; `anon` has no access; rows cascade when their pipeline run is deleted), `worker_state` (`service_role` only, no grant to `authenticated` or `anon`). Creators answer interrupts only through `answer_interrupt`, never by a direct UPDATE. Agent specs extend these with new migrations, not by changing existing columns.
- Simulated data: `sim_personas`, `sim_responses`, `sim_cfa_rehearsals`. No FK, view, union or trigger links them to `human_responses`, `response_count`, aggregates or the catalog. Simulated data is never counted, scored or shown as human data.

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
