# Implementation Plan: pipeline-skeleton

## Overview

The pipeline skeleton is built in TypeScript (plain Node worker plus Next.js server actions) and one SQL migration with pgTAP tests. The order follows the design:

1. The runtime config file `app-config/pipeline-runtime.yaml` (every value `null`), its schema and the fourth loader file id.
2. The new copy sections `pipeline_run` and `stage_names`.
3. The one migration: new columns and CHECKs, the `worker_state` side table, the status-transition trigger, the privilege change on `interrupts`, and every `SECURITY DEFINER` RPC, each with pgTAP tests. Checkpoint 1.
4. The pure core: Run_State_Machine, Stage_Outcome, Resume_State, Stage_Registry with the eight Stub_Stages, and the Config_Snapshot planner.
5. The orchestrator (`runClaimedRun`) with injected `StageRunners`, then the RPC wrappers and the worker process. Checkpoint 2.
6. The Start_Path, Cancel_Path, answer wrapper and Run_Read_Model, then the source scans.
7. The integration tests against the local Supabase stack (reset beforehand by a checkpoint or the owner), the steering updates, the final checkpoint and the owner handover report.

Every task cites the requirement clauses it implements. Design sections are referenced by their headings in `design.md`.

Rules for every task:

- Steering applies: `core-rules`, `tech`, `structure`, `testing`, `supabase-database`, `app-config`, `user-facing-copy`, `strands-agents`.
- Never run `git add`, `git commit` or `git push`. Every task report lists the files to commit. Never edit anything in `notes/` (the owner updates `notes/PRD.md`).
- Invent no numeric value. Every key in `app-config/pipeline-runtime.yaml` stays `null`; no task writes a value into it. Never change `app-config/psychometric-procedure.yaml` (the loop-bound keys `content_panel.max_revision_rounds`, `rewrite.max_rounds_scientist` and `rewrite.max_rounds_business` stay `null`).
- Read every runtime and loop value through the Config_Loader `get` function. No `??`, `||` or default-parameter fallback for a config or copy value, and no numeric literal standing in for one. A unit conversion (seconds to milliseconds) is not a config value.
- Never edit an existing file in `supabase/migrations/`. Existing pgTAP expectations change only in task 3.5, and only where Requirement 6.15 or the new columns make them wrong.
- The worker and every module it imports run in plain Node: they never import `server-only`, `src/lib/supabase/admin.ts`, `src/lib/copy/copy.ts` or `src/lib/config/surface-config-error.ts`. Worker-side copy text is read with `get("copy", …)` and filled with `fillPlaceholders` from `src/lib/copy/interpolate.ts`.
- Stub_Stages and the worker import neither the Model_Factory, the Decision_Helper, the Structured_Call_Helper, the R service client nor any provider SDK subpath, and make no network call other than Supabase.
- Tests label every config value they set `TEST ONLY`, write it into a temporary config directory (`LoadOptions.configDir` or `APP_CONFIG_DIR` pointing at a temp dir, using the existing helpers in `src/lib/config/__tests__/fixtures.ts`), and never modify a committed file in `app-config/`. No test needs a real owner value.
- Property tests use fast-check with `numRuns >= 100`, a fixed seed documented at the top of the file and labeled `TEST ONLY` (reuse the seed constant the existing property tests in `src/agents/__tests__/` use), and the tag comment `// Feature: pipeline-skeleton, Property N: <property text>`. Verify arbitrary names against the installed fast-check types and record that check in a comment. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property, the generator or an expected value to make it pass.
- Tests run with `npm test` (`vitest run`), `npm run typecheck` and `npx supabase test db`. No watch mode. `npx supabase test db` needs the local stack (`npx supabase start`). Integration tests run with `npm run test:integration` (task 11.1) against the local stack only.
- Only task 3.5 and the checkpoint tasks (4, 8, 13) run `npx supabase db reset`; every other task runs only its own test file. A pgTAP task runs `npx supabase test db <path to its own file>` (the Supabase CLI accepts test file paths, checked against CLI 3.4.0 `supabase test db --help`); an integration task runs only its own file with `npx vitest run --config vitest.integration.config.mts <path>` against a stack that a checkpoint or the owner has already started and reset.
- Run `npm test` only when no other sub-agent is running tests; parallel runs starved property tests before.
- Check every library API (supabase-js `rpc`, fast-check, vitest config, Node signal handling under `tsx`) with Context7 before writing code against it.

## Tasks

- [x] 1. Runtime config file and loader
  - [x] 1.1 Create `app-config/pipeline-runtime.yaml`, its schema and the fourth file id
    - Create `app-config/pipeline-runtime.yaml` with exactly the keys of design section "`app-config/pipeline-runtime.yaml` and its schema": `worker.poll_interval_seconds`, `worker.heartbeat_interval_seconds`, `worker.heartbeat_timeout_seconds`, `worker.shutdown_grace_seconds`, `stages.max_attempts`, `stages.attempt_timeout_seconds`, `runs.max_active_per_creator`, `runs.max_request_chars`. Every value is `null`. Comments state each key's meaning and range type only ("positive number", "positive integer", "must be smaller than worker.heartbeat_timeout_seconds") and contain no number. Add the comment that `graph.*` keys are omitted because the pipeline does not use the Strands Graph.
    - Create `src/lib/config/schemas/runtime.ts` with `runtimeSchema`: a strict Zod object (unknown keys rejected) built from the existing field helpers in `src/lib/config/schemas/fields.ts` (`positiveNumber()`, `positiveInt()` with `emptyToNull`), so every key accepts a Null_Value.
    - `src/lib/config/files.ts`: add `"runtime"` to `ConfigFileId` and a `runtime` entry to `CONFIG_FILES` with `fileName: "pipeline-runtime.yaml"` and `runtimeSchema`. Update every type that is keyed by file id (for example the `get` overloads and the parsed-config map) so `get("runtime", "stages.max_attempts")` type-checks and returns `number`.
    - `src/lib/config/hash.ts`: `getConfigHashes` returns the `runtime` hash; update the doc comment ("all config files", not "three").
    - `app-config/README.md`: add the file, every key and its allowed range type, and the note that all values are owner decisions and `null` until set. No number.
    - Do not touch `app-config/psychometric-procedure.yaml`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.7, 12.8, 12.9_

  - [x] 1.2 Write unit tests for the runtime config
    - New file `src/lib/config/__tests__/runtime.test.ts`, using temporary `TEST ONLY` config directories: the committed `pipeline-runtime.yaml` parses with every key `null`; an unknown key is rejected; `""` and an absent key count as Null_Value; `get("runtime", <key>)` on a null key throws `ConfigError` with reason `unset`, the key and the file `pipeline-runtime.yaml`; a non-positive or non-integer value where an integer is required is rejected; `getConfigHashes` contains `runtime` and its hash changes when only that file changes.
    - `src/lib/config/__tests__/arbitraries.ts` (confirmed: it holds the per-file leaf tables and the file id lists): add a `RUNTIME_LEAVES` table with the eight keys of task 1.1, each with the category its schema field uses (`positiveNumber` or `positiveInt`); add `runtime: RUNTIME_LEAVES` to the `LEAF_TABLE` map (next to `procedure`, `model` and `copy`, around line 362); add `"runtime"` to the file id list in `arbAnyConfig` (`["procedure", "model", "copy"] as const`, around line 912); add an `arbRuntimeConfig` next to `arbCopyConfig` if another test needs it. This task is the only one in tasks 1.x and 2.x that changes the file list of `arbitraries.ts`; task 2.1 edits only `COPY_LEAVES` in the same file and runs after this task.
    - Grep `src/lib/config/__tests__/` for any other hard-coded list of config file ids or file names (for example in `committed-config.test.ts`, `hash.test.ts`, `hash.property.test.ts`, `scaffold.test.ts`, `fixtures.ts`) and extend each with `runtime`; change no other expectation. Fixture writers that create a full config directory must also write a `TEST ONLY` `pipeline-runtime.yaml`.
    - Run `npx vitest run src/lib/config` and `npm run typecheck`.
    - _Requirements: 12.2, 12.3, 12.4, 16.13_

- [x] 2. Copy sections `pipeline_run` and `stage_names`
  - [x] 2.1 Add the copy keys to `copy-text.yaml` and the copy schema
    - In `app-config/copy-text.yaml` add the section `pipeline_run` with every key and the exact drafted text of the design table in "New copy keys": the Drafted_Chrome_Keys `start_refused_active_limit` (with the reworded text "The limit of {limit} runs in progress is reached. …"), `start_refused_too_long`, `start_error`, `cancel_confirmed`, `cancel_refused`, `answer_refused_invalid_option`, `answer_refused_not_awaiting`, `answer_error` ("Your answer could not be saved. Please try again."), `failed_generic`, `failed_stale`, `failed_attempts`, `failed_config`, `status_queued`, `status_running`, `status_awaiting_input`, `status_succeeded` ("Ended"), `status_failed`, `status_cancelled`; the owner-approved `stub_question` and `stub_question_option_continue`; and the Owner_Wording_Keys `stub_run_notice: null` and `early_end_existing_scale: null`.
    - Add the section `stage_names` with the eight texts of the design's stage name table (`interviewer` "Interview" … `reporter` "Report"), in Stage_Order.
    - In `src/lib/config/schemas/copy.ts` add `pipeline_run` and `stage_names` as `z.strictObject`s: `template("{limit}")` for `start_refused_active_limit` and `start_refused_too_long`, `template("{stage}")` for `failed_attempts`, `template("{key}")` for `failed_config`, `openText()` for `stub_run_notice` and `early_end_existing_scale`, `text()` for every other key, `text()` for all eight `stage_names` keys.
    - In `src/lib/config/__tests__/arbitraries.ts` add every new `pipeline_run.*` and `stage_names.*` key to `COPY_LEAVES` (around line 234) in the same change, with the category matching its schema field, as the existing copy leaves do: `{ category: "template", requiredPlaceholders: ["{limit}"] }` for `pipeline_run.start_refused_active_limit` and `pipeline_run.start_refused_too_long`, `["{stage}"]` for `pipeline_run.failed_attempts`, `["{key}"]` for `pipeline_run.failed_config`; `"openText"` for `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale`; `"text"` for every other `pipeline_run.*` key (including `pipeline_run.answer_error`) and all eight `stage_names.*` keys. Change nothing else in `arbitraries.ts` (task 1.2 owns its file lists). This task runs after task 1.2.
    - Leave every `labels.*` key and every other existing key unchanged. Do not touch `app-config/psychometric-procedure.yaml`.
    - Task report: list every key and the text written.
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.6, 13.7, 13.10, 4.8_

  - [x] 2.2 Write unit tests for the new copy keys
    - New file `src/lib/config/__tests__/pipeline-run-copy.test.ts`: each drafted key in the committed file (including `answer_error`) equals the design text character for character and the `pipeline_run` key set is exactly the drafted keys plus the two Owner_Wording keys; `stub_run_notice` and `early_end_existing_scale` are `null`; the schema rejects `start_refused_active_limit` / `start_refused_too_long` without `{limit}`, `failed_attempts` without `{stage}`, `failed_config` without `{key}`, and an unknown key in either section; the `labels` section is byte-identical in content to before (compare its parsed keys and values with a fixture copied from the committed file before task 2.1).
    - Confirm the existing `copy-text.test.ts` forbidden-phrase walk covers the new sections with no change to that test, and passes.
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.6, 13.7, 13.10_

- [x] 3. The pipeline-skeleton migration and its pgTAP tests
  - [x] 3.1 Create the migration with columns, CHECKs, `worker_state`, trigger and the `interrupts` privilege change
    - Run `npx supabase migration new pipeline_skeleton`; the timestamp must be later than `20261130123723`. This one file holds everything in tasks 3.1 to 3.4 (design section "New migration"). Change no existing column.
    - Tasks 3.1 to 3.4 write the migration file only; they neither apply it nor run `npx supabase db reset`. `npx supabase migration up` applies only pending migrations, so once it applied the file after task 3.1, the additions of tasks 3.2 to 3.4 to the same file would never be applied; only a reset applies the final file. Task 3.5 applies it with the one reset.
    - `pipeline_runs`: add `request_text text`, `early_end_outcome jsonb`, `failure_reason jsonb`.
    - `stage_results`: add `is_stub boolean not null default false`, `loop_round integer not null default 0` with `check (loop_round >= 0)`, and `stage_results_status_check` limiting `status` to `running, succeeded, failed, asked, ended_early, looped_back, abandoned, cancelled`.
    - Create `public.worker_state` exactly as the design (`run_id` PK with cascade, `worker_id`, `heartbeat_at`, `cancel_requested not null default false`, `claimed_at`), RLS enabled, no policy and no grant for `authenticated` or `anon`, explicit revokes.
    - `revoke update (answer, answered_at) on public.interrupts from authenticated;` and `drop policy interrupts_answer_own_run on public.interrupts;`. Keep `interrupts_select_own_run`.
    - Status-transition trigger: a `SECURITY INVOKER` `before update` trigger function on `pipeline_runs` with `set search_path = ''` that rejects any `status` change outside Requirement 2.1, keeps every Terminal_Status final, accepts `running → queued` only when `current_setting('pipeline.transition_cause', true) = 'abandon'` and `awaiting_input → queued` only when it equals `answer`. Classify roles by `current_user`, never `auth.role()`.
    - _Requirements: 1.9, 1.11, 2.1, 2.2, 2.3, 2.7, 2.8, 4.5, 6.15, 8.7, 10.7, 11.4_

  - [x] 3.2 Add `start_run`, `claim_next_run` and `sweep_stale_runs` to the migration
    - All `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names; EXECUTE revoked from `public`, `anon`, `authenticated` and granted to `service_role` only.
    - `start_run(p_creator_id, p_request_text, p_creator_role, p_max_active, p_max_chars) returns jsonb`: the seven steps of design section "Start_Path and Cancel_Path" in that order (raise on a null limit; trim; `empty`; `invalid_role`; `too_long`; `pg_advisory_xact_lock` on a key derived from the creator id; `active_limit`; insert the run with `status = 'queued'` and trimmed `request_text`, insert its `worker_state` row; return `{ "run_id": … }`). A refusal returns `{ "refusal": "<code>" }` and writes nothing. No number in the SQL.
    - `claim_next_run(p_worker_id) returns uuid`: oldest `queued` run `for update skip locked`, set `running`, `started_at` if null, upsert `worker_state` (`worker_id`, `heartbeat_at = now()`, `claimed_at = now()`), return the id or null.
    - `sweep_stale_runs(p_timeout_seconds) returns setof uuid`: every `running` run whose heartbeat is older than the passed timeout becomes `failed` with `failure_reason` `{ "code": "stale_heartbeat", "copy_key": "pipeline_run.failed_stale", … }`, or `cancelled` when `cancel_requested`; set `finished_at`, clear `worker_id`, end any still-`running` attempt as `failed` (or `cancelled`). The timeout is a parameter only.
    - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.7, 1.12, 2.4, 2.5, 5.5, 5.6, 5.8, 5.14, 12.5_

  - [x] 3.3 Add the guarded worker RPCs to the migration
    - `start_attempt`, `end_attempt`, `open_interrupt`, `abandon_run`, `finish_run`, `append_config_snapshot`, with the signatures and bodies of design section "RPCs" and "Worker guard and the no-op report": each first locks the run's `worker_state` row `for update`, checks `worker_id = p_worker_id` and `status = 'running'`, and on a failed check changes nothing and returns `false` (`start_attempt` returns null).
    - `end_attempt` takes one parameter beyond the design signature, added last and in the same scalar style as `p_status` and `p_error_message`: `end_attempt(p_run_id uuid, p_worker_id text, p_attempt_id uuid, p_status text, p_error_message text, p_resume_state jsonb, p_loop_reason text) returns boolean`. When `p_status = 'looped_back'`, `p_loop_reason` must be `panel_revision` or `too_few_items`, and the function sets the attempt's `stage_results.metrics` to `{"loop_reason": "<reason>"}` (merged into any existing `metrics` object) in the same statement that ends the attempt. For any other status `p_loop_reason` must be null. Either violation raises and changes nothing. The RPC builds the JSON itself, so the worker never passes a raw `metrics` object.
    - `open_interrupt` ends the attempt `asked`, inserts the `interrupts` row with `target_role` from the run's `creator_role`, writes `resume_state` and `current_stage`, sets `awaiting_input` and clears `worker_id`, in one function.
    - `abandon_run` calls `set_config('pipeline.transition_cause', 'abandon', true)` before the status update; ends the attempt `abandoned`, writes `resume_state` and `current_stage`, sets `queued`, clears `worker_id`.
    - `finish_run` ends the last attempt when `p_attempt_id` is not null and writes the terminal status, `finished_at`, `failure_reason` or `early_end_outcome`, and clears `worker_id`.
    - `append_config_snapshot` appends the hash entry and value entries by server-side JSON concatenation; never rewrites an earlier entry.
    - Same security attributes and grants as 3.2.
    - _Requirements: 2.4, 2.5, 2.7, 5.11, 5.16, 6.1, 6.2, 6.3, 7.1, 7.4, 8.1, 8.11, 9.1, 9.4, 11.1, 11.3, 11.4, 11.5, 11.8, 11.9, 14.1_

  - [x] 3.4 Add `answer_interrupt` to the migration
    - `answer_interrupt(p_interrupt_id uuid, p_answer jsonb) returns jsonb`, `SECURITY DEFINER`, `set search_path = ''`; EXECUTE granted to `authenticated` only, revoked from `public` and `anon`. Caller id from `auth.uid()`.
    - Refusal branches in the design's order, each changing nothing: unknown interrupt or another Creator's run → the same result as not awaiting (`answer_refused_not_awaiting`); run not `awaiting_input` or interrupt already answered → `answer_refused_not_awaiting`; options set and answer not among them → `answer_refused_invalid_option`. Otherwise `set_config('pipeline.transition_cause', 'answer', true)`, store `answer` and `answered_at`, set the run `queued`, and return a success marker. Return machine codes only; the server wrapper maps them to copy keys.
    - Only `abandon_run` and `answer_interrupt` call `set_config` for `pipeline.transition_cause`.
    - _Requirements: 2.8, 6.4, 6.11, 6.12, 6.13, 6.14, 6.15, 11.7_

  - [x] 3.5 Update existing pgTAP expectations the migration makes wrong
    - This task runs alone, after tasks 3.1 to 3.4 and before tasks 3.6 to 3.12. It is the only non-checkpoint task that runs `npx supabase db reset`; the reset applies the complete migration file for tasks 3.6 to 3.12.
    - Run `npx supabase db reset` then `npx supabase test db` and list every failing existing assertion.
    - Expected changes only: `schema_objects.test.sql` column lists for `pipeline_runs` and `stage_results` gain the new columns, and its table list gains `worker_state` if that test lists every table; `pipeline_rls.test.sql` assertions that Creator A answers an interrupt by direct UPDATE now expect `42501` (Requirement 6.15), and the answer cases move to the `answer_interrupt` tests of 3.12; `security_hardening.test.sql` lists of definer functions gain the new RPCs if it lists them.
    - Any other failing assertion: stop and report it to the owner instead of changing it. Change no plan count beyond the assertions edited. Task report: each changed assertion, before and after.
    - _Requirements: 6.15, 16.5, 16.7_

  - [x] 3.6 Write pgTAP tests for the schema objects and privileges
    - New file `supabase/tests/database/pipeline_skeleton_schema.test.sql` following `pipeline_rls.test.sql` (`begin; select plan(N); … finish(); rollback;`, roles via `set local role` and `set local request.jwt.claims`, fixtures labeled `TEST ONLY`), each case as `anon`, Creator A, Creator B and `service_role` where it applies.
    - Assert: the three new `pipeline_runs` columns and the two new `stage_results` columns exist with their types and defaults; `loop_round` rejects a negative value; `stage_results_status_check` rejects a status outside the set and accepts each listed one; `worker_state` cannot be selected, inserted, updated or deleted by `authenticated` or `anon`, and is writable by `service_role`; Creator A cannot insert or update `pipeline_runs` directly; `authenticated` has no UPDATE on `interrupts` and `interrupts_answer_own_run` no longer exists while `interrupts_select_own_run` still lets Creator A read own interrupts; the transition trigger function is not `prosecdef` and has `search_path` set to empty.
    - Run only this file: `npx supabase test db supabase/tests/database/pipeline_skeleton_schema.test.sql`. Do not run `npx supabase db reset` (task 3.5 applied the migration).
    - _Requirements: 1.11, 6.15, 10.7, 16.5, 16.6, 16.7, 16.8_

  - [x] 3.7 Write pgTAP tests for RPC grants and security attributes
    - New file `supabase/tests/database/pipeline_skeleton_grants.test.sql`: for each of `start_run`, `claim_next_run`, `sweep_stale_runs`, `start_attempt`, `end_attempt`, `open_interrupt`, `abandon_run`, `finish_run`, `append_config_snapshot`, assert EXECUTE for `service_role` and none for `public`, `anon`, `authenticated` (`has_function_privilege`); for `answer_interrupt`, EXECUTE for `authenticated` only and none for `anon`; every RPC is `prosecdef` with `proconfig` containing `search_path=""`.
    - Assert by `pg_proc.prosrc` that `set_config('pipeline.transition_cause'` occurs only in `abandon_run` and `answer_interrupt`.
    - Run only this file: `npx supabase test db supabase/tests/database/pipeline_skeleton_grants.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 1.10, 2.7, 2.8, 6.14, 16.5_

  - [x] 3.8 Write pgTAP tests for `start_run`
    - New file `supabase/tests/database/start_run.test.sql`, called as `service_role` with `TEST ONLY` limit arguments: `empty` (whitespace-only text), `invalid_role`, `too_long` and `active_limit` each return their refusal code and write no `pipeline_runs` or `worker_state` row; at exactly the limit the next start is refused; below it the run is `queued` with the trimmed `request_text`, the given role and creator id, a `worker_state` row exists, and the id is returned; a null `p_max_active` or `p_max_chars` raises; `authenticated` and `anon` calls are denied.
    - Assert the advisory lock: `pg_proc.prosrc` of `start_run` contains `pg_advisory_xact_lock`; and after a successful call in the same transaction, `pg_locks` shows an advisory lock held by the current backend. If the `pg_locks` assertion is unreliable on the local stack, drop only that assertion, keep the `prosrc` one, and tell the owner in the task report (design owner decision 10).
    - Run only this file: `npx supabase test db supabase/tests/database/start_run.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.7, 1.12, 16.5_

  - [x] 3.9 Write pgTAP tests for claim and stale sweep
    - New file `supabase/tests/database/claim_and_sweep.test.sql`: `claim_next_run` claims the oldest `queued` run, sets `running`, `started_at`, the `worker_state` worker id, heartbeat and claim time; returns null when no run is queued; sequential calls never return one run twice; a run in `awaiting_input` or a terminal status is never claimed.
    - `sweep_stale_runs` with a `TEST ONLY` timeout argument and a heartbeat set in the past: the run becomes `failed` with `failure_reason.code = 'stale_heartbeat'`, `finished_at` set, worker id cleared, and its `running` attempt ended `failed`; with `cancel_requested = true` it becomes `cancelled` and the attempt `cancelled`; a run with a fresh heartbeat is unchanged.
    - Run only this file: `npx supabase test db supabase/tests/database/claim_and_sweep.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 2.5, 5.5, 5.6, 5.8, 5.14, 16.5, 16.6, 16.10_

  - [x] 3.10 Write pgTAP tests for the worker guard and multi-row atomicity
    - New file `supabase/tests/database/worker_rpcs.test.sql`: each guarded RPC called with a non-matching `p_worker_id` returns `false` (or a null attempt id) and changes no row; with the matching id it applies. After `sweep_stale_runs` marks a run stale, the former worker's calls are no-ops.
    - `start_attempt` inserts a `running` row with `attempt`, `loop_round`, `is_stub`; `end_attempt` sets final status, `finished_at`, `error_message`, and writes `resume_state` and `current_stage` only when given, never `status`.
    - `open_interrupt`, `abandon_run` and `finish_run` change all their rows together (attempt, interrupt row with `target_role` equal to the run's role, `resume_state`, status, `current_stage`, `finished_at`, outcome or reason, worker id cleared); a forced failure inside each (for example an invalid attempt status) leaves every row unchanged.
    - `append_config_snapshot` keeps earlier entries unchanged and appends in order.
    - Loop reason: `end_attempt` with `p_status = 'looped_back'` and `p_loop_reason = 'panel_revision'` (and again with `too_few_items`) leaves the attempt with `metrics->>'loop_reason'` equal to the passed reason; `looped_back` with a null or unknown `p_loop_reason`, and any other status with a non-null `p_loop_reason`, raise and change no row.
    - Run only this file: `npx supabase test db supabase/tests/database/worker_rpcs.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 5.11, 5.16, 6.1, 6.2, 6.3, 7.1, 7.4, 8.1, 8.11, 11.1, 11.3, 11.4, 11.5, 11.9, 14.1, 16.5_

  - [x] 3.11 Write pgTAP tests for the status-transition trigger
    - New file `supabase/tests/database/run_transitions.test.sql`: as `service_role`, every transition of Requirement 2.1 except the two cause-gated ones is accepted by a plain UPDATE; every other pair, including any change out of a Terminal_Status, raises; `running → queued` by plain UPDATE raises and through `abandon_run` succeeds; `awaiting_input → queued` by plain UPDATE raises and through `answer_interrupt` succeeds; `current_setting('pipeline.transition_cause', true)` is null or empty after each call's transaction scope ends (use a subtransaction or a second statement as the setting's transaction-local scope allows, and document how in the file).
    - Run only this file: `npx supabase test db supabase/tests/database/run_transitions.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 2.1, 2.2, 2.3, 2.7, 2.8, 16.5_

  - [x] 3.12 Write pgTAP tests for `answer_interrupt`
    - New file `supabase/tests/database/answer_interrupt.test.sql`: Creator A's answer to an open interrupt of an own `awaiting_input` run stores `answer` and `answered_at` and sets the run `queued`; Creator B gets the not-awaiting result and nothing changes; `anon` is denied EXECUTE; an answer on a run that is not `awaiting_input` and on an already answered interrupt returns `answer_refused_not_awaiting` and changes nothing; an answer outside set options returns `answer_refused_invalid_option` and changes nothing; an unknown interrupt id returns the same result as Creator B's call; free-text answers are accepted when `options` is null.
    - Run only this file: `npx supabase test db supabase/tests/database/answer_interrupt.test.sql`. Do not run `npx supabase db reset`.
    - _Requirements: 6.4, 6.11, 6.12, 6.13, 6.14, 16.8_

- [x] 4. Checkpoint 1: migration and RPCs
  - Run `npx supabase db reset`, then `npm test` once (no other sub-agent running tests), `npm run typecheck` and `npx supabase test db`. All must pass. On any failure, stop and report to the owner; never weaken a property or edit an expected value to pass. Ensure all tests pass, ask the user if questions arise.

- [x] 5. Pure core in `src/pipeline/`
  - [x] 5.1 Implement the Run_State_Machine
    - `src/pipeline/state-machine.ts`: `RunStatus`, `RunTransition`, `TransitionContext`, `RunTransitionError` and `nextStatus(from, transition, ctx)` as in design section "Run_State_Machine (pure function)". Accept exactly Requirement 2.1; terminals final; `abandon` only `running → queued`; `answer` only `awaiting_input → queued` with `ctx.by === "answer_rpc"`.
    - _Requirements: 2.1, 2.2, 2.3, 2.6, 2.7, 2.8, 5.15_

  - [x] 5.2 Write property test for the state machine
    - **Property 1: The state machine accepts exactly the allowed transitions**
    - File `src/pipeline/__tests__/state-machine.property.test.ts`; generators over every status, transition and context; the expected table is written from Requirement 2.1 in the test.
    - **Validates: Requirements 2.1, 2.3, 2.7, 2.8, 16.1**

  - [x] 5.3 Implement Stage_Outcome and Resume_State
    - `src/pipeline/outcomes.ts`: the `StageOutcome` union and its Zod schema, `EarlyEndOutcome` (`code`, `stage`, `basis`), `LoopReason` (`panel_revision`, `too_few_items`), `StageContext`, `StageImplementation` (with the required `isStub: boolean`) and `StageModelKey`, as in design section "Stage_Outcome and Stage_Implementation". Add the "bound reached" input the orchestrator passes back on a refused loop (Requirement 8.5) as a declared field of `StageContext`.
    - `src/pipeline/resume-state.ts`: `resumeStateSchema` as a `z.strictObject` with exactly the fields of design rule RS-1, `ResumeState`, `initialResumeState(requestText, creatorRole)` (next stage `interviewer`, Loop_Round and both Loop_Counts zero, no pending interrupt, `itemWriterInput` null; the orchestrator sets `itemWriterInput` when `item_writer` becomes the next stage and uses it for `loop_back`, so a loop back works after a worker restart), and parse/serialize helpers that validate before every write and after every read.
    - Create `src/pipeline/registry.ts` in this task with only `STAGE_ORDER` (the eight Stage_Names of Requirement 3.1, `as const`) and `StageName`; task 5.5 adds `STAGE_REGISTRY` to the same file, so the registry stays the only place the order is listed. `outcomes.ts` and `resume-state.ts` import from `registry.ts`; use `import type` wherever only a type is needed so no runtime import cycle appears.
    - _Requirements: 3.1, 3.2, 6.6, 7.3, 8.10_

  - [x] 5.4 Write property test for Resume_State
    - **Property 5: Resume_State admits only its declared fields**
    - File `src/pipeline/__tests__/resume-state.property.test.ts`; generators add arbitrary extra keys (including names such as `apiKey`, `token`, `env`) to valid objects and mutate field types.
    - **Validates: Requirements 6.6, 8.10**

  - [x] 5.5 Implement the Stage_Registry and the eight Stub_Stages
    - `src/pipeline/registry.ts` (created in 5.3 with `STAGE_ORDER`): add `STAGE_REGISTRY` mapping each Stage_Name to its Stage_Implementation with schemas and `modelKey` (`persona_simulator` for `simulation`, `null` for `structural_screening` and `content_panel`, the Stage_Name otherwise).
    - `src/pipeline/stages/<stage>.ts` for each of the eight slots: Stage_Input_Schema, Stage_Output_Schema `isStub: true` and a stub `run` returning `completed` with fixture values that each carry `TEST ONLY` and pass both its own output schema and the next slot's input schema. No `scales`, `dropped_items`, `agent_calls`, report or `validity_tier` write.
    - `interviewer` stub: on its first attempt with no answer returns `ask` with the texts of `pipeline_run.stub_question` and the single option `pipeline_run.stub_question_option_continue`, read with `get("copy", …)` (no `copy()` helper); on resume with the answer returns `completed`.
    - `src/pipeline/stages/test-variants.ts`: test-only stub variants returning `end_early` or `loop_back` with a given Loop_Reason, imported only from `__tests__`.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.8, 4.1, 4.2, 4.3, 4.4, 4.6, 4.7, 4.8, 4.9, 6.7_

  - [x] 5.6 Write unit tests for the registry and stubs
    - File `src/pipeline/__tests__/registry.test.ts`: the order equals the eight Stage_Names of Requirement 3.1; each entry's `modelKey` as listed; each Stage_Name is a section of the committed `psychometric-procedure.yaml` (read only, never written); each stub's output passes its own and the next slot's schema; every string fixture value contains `TEST ONLY`; the interviewer asks exactly once and then completes; `test-variants.ts` is imported by no file outside `__tests__` (source scan).
    - The `stage_names` keys of the committed `copy-text.yaml` equal `STAGE_ORDER` and each resolves to text.
    - _Requirements: 3.1, 3.3, 4.2, 4.3, 4.8, 4.9, 13.7, 16.14_

  - [x] 5.7 Implement the Config_Snapshot planner
    - `src/pipeline/config-snapshot.ts`: the snapshot entry types and the pure `planValueEntries(recorded, reads)` of rule CS-1 (first read recorded; later read appended only when it differs from the latest recorded or planned value for that key and file), plus `buildHashEntry(at, hashes)`. Export the list of per-run keys of rule CS-1 so worker-level and Start_Path keys are never recorded.
    - _Requirements: 11.1, 11.2, 11.3, 11.11_

  - [x] 5.8 Write property test for the Config_Snapshot planner
    - **Property 9: Config value entries are recorded once and appended only on change**
    - File `src/pipeline/__tests__/config-snapshot.property.test.ts`; covers change-and-change-back sequences (both entries stay recorded; rule CS-1 unchanged) and the statement: after the planned entries are applied, re-planning a read whose value equals the latest recorded value for its key and file returns no entry; in particular, re-planning the final read of every key returns no entries.
    - **Validates: Requirements 11.2, 11.3**

- [x] 6. Orchestrator
  - [x] 6.1 Implement `runClaimedRun` and the resume-time answer check
    - `src/pipeline/orchestrator.ts`: `WriteResult`, `StageRunners`, `ClaimedRun` and `runClaimedRun(run, deps, signal)` as in design section "Orchestrator", with all I/O through `deps`.
    - Before each Stage_Attempt (a Stage_Boundary, including the first after a Claim): read `cancel_requested`; if set, `finishRun` with `cancelled` and start nothing (Requirements 10.3, 10.8). Read `stages.max_attempts` and `stages.attempt_timeout_seconds` through a run-scoped config reader that calls `get("runtime", …)` with the run's `LoadOptions` and records every read; recorded reads go through `planValueEntries` and `appendConfigSnapshot`. A null key is a ConfigError.
    - Apply each outcome exactly as the design's bullet list: `completed` → `endAttempt` succeeded with the next slot's Resume_State, or `finishRun` succeeded after `reporter`; `ask` → `openInterrupt` and return; `end_early` → `finishRun` with `ended_early`, `succeeded` and the Early_End_Outcome; `loop_back` → validate slot and reason (Requirements 8.8, 8.9), read the reason's Loop_Bound (`content_panel.max_revision_rounds`, or `rewrite.max_rounds_scientist` / `rewrite.max_rounds_business` by Creator_Role) through `get("procedure", …)`, loop with `endAttempt` `looped_back` while under the bound, else rerun the stage with the "bound reached" input. Every `looped_back` `endAttempt` passes the outcome's Loop_Reason, which the RPC wrapper sends as `p_loop_reason` (task 3.3); every other `endAttempt` passes no Loop_Reason (`p_loop_reason` null).
    - Errors: ConfigError (by class) → `finishRun` with attempt `failed`, run `failed`, `failure_reason` `config_error` with `copy_key` `pipeline_run.failed_config`, the key and the file name without directory, no retry. Any other error → `endAttempt` `failed` with the message in `error_message`, retry while the failed count for this slot in this Loop_Round is below `stages.max_attempts`, else `finishRun` with `attempts_exhausted`, `copy_key` `pipeline_run.failed_attempts` and the Stage_Name. Timeout through an `AbortSignal` after `stages.attempt_timeout_seconds` raises a Retryable_Error naming the stage and the key. An invalid `loop_back` or an escaped error → `failed` with `unexpected_error` and `copy_key` `pipeline_run.failed_generic`. No stack trace or raw message in `failure_reason`.
    - Resume: when `pendingInterruptId` is set, the claimed run carries the answered interrupt; export the pure `checkResumeAnswer(interrupt, answer)` and on an invalid answer fail with `unexpected_error` and pass no answer to the stage.
    - Every status the orchestrator requests goes through `nextStatus`. Any `lost_run` result ends the function at once with no further write. Every attempt is started with `start_attempt` carrying `loop_round` and `is_stub` from the registry entry's required `isStub`; model fields stay null.
    - _Requirements: 2.4, 2.6, 3.5, 3.6, 3.7, 4.5, 5.12, 5.13, 5.15, 5.16, 6.1, 6.2, 6.5, 6.8, 6.9, 6.10, 7.1, 7.2, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.3, 10.8, 11.2, 11.4, 11.5, 11.6, 12.5, 12.6_

  - [x] 6.2 Write property test for stage order
    - **Property 2: Stages run in order within a loop round**
    - File `src/pipeline/__tests__/orchestrator-order.property.test.ts`; in-memory `StageRunners` fake and scripted stage outcomes; `TEST ONLY` config values in a temp dir.
    - **Validates: Requirements 3.1, 3.5, 16.2**

  - [x] 6.3 Write property test for loop bounds
    - **Property 3: Loop counts stay within their bounds and always target item_writer**
    - File `src/pipeline/__tests__/orchestrator-loops.property.test.ts`; generated `TEST ONLY` bounds for `content_panel.max_revision_rounds` and both `rewrite` keys in a temp config dir, both Creator_Roles, scripted `loop_back` outcomes from valid slots.
    - **Validates: Requirements 8.1, 8.3, 8.4, 8.5, 8.7, 16.2**

  - [x] 6.4 Write property test for retry accounting
    - **Property 4: Only failed attempts count toward the attempt limit**
    - File `src/pipeline/__tests__/orchestrator-retries.property.test.ts`; generated sequences of `failed`, `asked` and `abandoned` attempts with a `TEST ONLY` `stages.max_attempts`.
    - **Validates: Requirements 9.2, 9.3, 9.8, 16.4**

  - [x] 6.5 Write property test for the claim protocol model
    - **Property 7: At most one worker holds a run, and only the holder's writes apply**
    - File `src/pipeline/__tests__/claim-protocol.property.test.ts`; an in-memory run model (compare-and-set claim, guarded writes by worker id, sweep, abandon, answer) driven by generated interleavings of several simulated workers. This checks the protocol model only; the real concurrent claim is task 11.3.
    - **Validates: Requirements 5.5, 5.6, 5.16, 16.3**

  - [x] 6.6 Write property test for the resume-time answer check
    - **Property 8: An out-of-options answer is rejected on resume**
    - File `src/pipeline/__tests__/resume-answer.property.test.ts`; `checkResumeAnswer` over generated option lists and answers not among them, plus the orchestrator path asserting `unexpected_error` and no answer passed to the stage.
    - **Validates: Requirements 6.10, 16.11**

  - [x] 6.7 Write unit tests for the orchestrator branches
    - File `src/pipeline/__tests__/orchestrator.test.ts` with injected fakes and `TEST ONLY` temp config: a ConfigError fails the run without retry, with `config_error`, the key and the bare file name; a null `stages.max_attempts` and a null Loop_Bound each fail with ConfigError; a Retryable_Error is retried up to the `TEST ONLY` `stages.max_attempts` then `attempts_exhausted` with the Stage_Name; a stage exceeding a `TEST ONLY` few-millisecond timeout fails as retryable naming the stage and `stages.attempt_timeout_seconds`; `end_early` finishes `succeeded` with the Early_End_Outcome and starts no later slot; `loop_back` from `item_writer` or earlier, with no reason, an unknown reason or `panel_revision` from a slot other than `content_panel` fails with `unexpected_error`; a Cancel_Request at a Stage_Boundary and at the first boundary after Claim gives `cancelled` with no new attempt; `lost_run` from each `StageRunners` call stops with no further call; `failure_reason` never contains a stack trace or the raw error message; resume after an ask reruns only the asking slot; a `loop_back` under the bound calls `endAttempt` with status `looped_back` and exactly the outcome's Loop_Reason, for both `panel_revision` and `too_few_items`, and `succeeded` and `failed` `endAttempt` calls carry no Loop_Reason; the hash entry is appended at every claim and value entries follow rule CS-1.
    - _Requirements: 6.5, 7.1, 7.2, 8.1, 8.6, 8.8, 8.9, 9.4, 9.6, 9.7, 10.3, 10.8, 11.2, 11.3, 12.6, 16.11_

- [x] 7. Database adapters and the worker process
  - [x] 7.1 Implement the RPC wrappers and claim loading
    - `src/pipeline/traceability.ts`: a `StageRunners` implementation over the Service_Role_Client from `createServiceRoleClient` (never `admin.ts`), one typed wrapper per worker RPC of design section "Write inventory", each mapping `true` to `"applied"` and `false` / null to `"lost_run"`; the `end_attempt` wrapper sends the Loop_Reason as `p_loop_reason` (null when none); the heartbeat as a conditional single-row UPDATE of `worker_state` filtered by run id and worker id, zero rows meaning `lost_run`; `readCancelRequested` as a single-row select. RPC transport errors throw (never swallowed).
    - `src/pipeline/claim.ts`: wrappers for `claim_next_run` and `sweep_stale_runs`, and the loading of a `ClaimedRun` (run id, Creator_Role, `request_text`, parsed Resume_State or `initialResumeState`, recorded config values, and the answered interrupt when `pendingInterruptId` is set).
    - _Requirements: 5.2, 5.5, 5.7, 5.8, 5.16, 6.5, 10.3, 11.1, 11.3, 11.10_

  - [x] 7.2 Implement the worker entry and the npm script
    - `src/pipeline/worker.ts`: export `createWorker({ client, workerId, loadOptions })` with `pollOnce()` (sweep with `worker.heartbeat_timeout_seconds`, then claim, then run with a heartbeat ticker every `worker.heartbeat_interval_seconds` that runs during a stage) and `runLoop(signal)` (poll every `worker.poll_interval_seconds` while idle). The file runs `main()` only when executed as the entry script; verify the entry detection works under `tsx`'s CommonJS output and record that in a comment.
    - `main()`: check `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` and exit non-zero naming a missing one; read the four `worker.*` keys and exit with a ConfigError naming both keys when the heartbeat interval is not smaller than the timeout; worker identity `hostname + pid + random suffix`; on SIGTERM or SIGINT (one shared handler; both signals behave identically) stop claiming, let the current stage finish within `worker.shutdown_grace_seconds` or call `abandon_run`, then exit. SIGINT is handled because the owner runs the worker on Windows, where Ctrl+C sends SIGINT and no SIGTERM is delivered. The handler is reachable through an exported abort path or an injected signal source so tests can trigger it in-process. A `lost_run` aborts the in-flight stage and returns to polling. Worker-level keys are not recorded on any run.
    - Add `"worker": "tsx --env-file-if-exists=.env.local src/pipeline/worker.ts"` to `package.json` scripts, so `npm run worker` loads `.env.local` with no new dependency (neither tsx nor vitest loads `.env.local` by itself). Verified while this plan was updated: the installed Node is v26.5.0 and tsx is v4.23.15; the Node CLI docs list `--env-file-if-exists` as added in Node v22.9.0 (stable since v24.10.0 and v22.21.0), so this script needs Node ≥ 22.9.0 (the project floor is Node ≥ 22); `npx tsx --help` lists the Node options, and a run of `tsx --env-file-if-exists=<file>` loaded a variable from the file, printed "not found. Continuing without it." for a missing file, and kept a variable already set in the environment. Real environment variables still win in production: Node gives a variable already set in the environment precedence over the file, so nothing set is overwritten, and when `.env.local` is absent the worker runs on the real environment alone. Do not add a `.env` loader package. No other script change here.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 5.9, 5.10, 5.11, 5.13, 5.14, 5.16, 11.2, 12.5_

  - [x] 7.3 Write unit tests for the wrappers and the worker
    - File `src/pipeline/__tests__/traceability.test.ts`: a fake client records each `rpc` name and argument object; each wrapper passes `p_worker_id` where the design requires it; the `end_attempt` wrapper passes `p_loop_reason` equal to the given Loop_Reason for `looped_back` and null otherwise; `true` / `false` / null map to `applied` / `lost_run`; a zero-row heartbeat is `lost_run`; a client error is thrown with the RPC name.
    - File `src/pipeline/__tests__/worker.test.ts` with fakes and `TEST ONLY` temp config: a missing env var exits non-zero naming it; interval not below timeout gives a ConfigError naming both keys; a null `worker.*` key gives a ConfigError; `pollOnce` sweeps before claiming; SIGTERM and SIGINT, each in its own case, with a stage outlasting a `TEST ONLY` grace call `abandon_run` and claim nothing further, and a stage that finishes within the grace ends normally with no `abandon_run`. Tests trigger the signal in-process (`process.emit("SIGINT")` / `process.emit("SIGTERM")` on a handler the test installs and removes, or the injected signal source), never by sending an OS signal: Windows does not deliver SIGTERM from Ctrl+C, and an OS signal would hit the vitest process; a `lost_run` heartbeat aborts the stage and the next poll proceeds.
    - _Requirements: 5.3, 5.8, 5.9, 5.10, 5.11, 5.16, 9.5_

- [x] 8. Checkpoint 2: orchestrator and worker
  - Run `npx supabase db reset`, then `npm test` once (no other sub-agent running tests), `npm run typecheck` and `npx supabase test db`. All must pass. On any failure, stop and report to the owner; never weaken a property or edit an expected value to pass. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Server paths and the Run_Read_Model
  - [x] 9.1 Implement the Start_Path, Cancel_Path and answer wrapper
    - `src/app/actions/pipeline-run.ts` (`"use server"`): `startRun(requestText, creatorRole)` gets the user from `supabase.auth.getUser()` on the Session_Client and refuses with no RPC call when there is none; reads `runs.max_active_per_creator` and `runs.max_request_chars` through `get("runtime", …)` (a ConfigError returns `errors.page_config` with the key and logs through the existing surfacing helper, with no RPC call); calls `start_run` through `src/lib/supabase/admin.ts` with the session user id, ignoring any id in the input; maps refusal codes and RPC errors exactly as the design's refusal table, filling `{limit}` with the passed limit.
    - `cancelRun(runId)`: conditional UPDATE to `cancelled` with `finished_at` for an own `queued` / `awaiting_input` run; on zero rows, an own `running` run gets `worker_state.cancel_requested = true`; terminal → `pipeline_run.cancel_refused`; unknown or not owned → the same empty result for both; success → `pipeline_run.cancel_confirmed`.
    - `answerInterrupt(interruptId, answer)`: calls `answer_interrupt` through the Session_Client and maps the codes to `pipeline_run.answer_refused_invalid_option`, `pipeline_run.answer_refused_not_awaiting` or success; an RPC or transport error returns `pipeline_run.answer_error` (the error is still logged).
    - All returned text comes through `copy()`; no inline user text.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 1.10, 1.12, 1.13, 6.4, 6.11, 6.12, 6.13, 6.14, 10.1, 10.2, 10.4, 10.5, 10.6, 13.4, 15.4_

  - [x] 9.2 Write unit tests for the server paths
    - File `src/app/actions/__tests__/pipeline-run.test.ts`, following the existing action tests' mocking of `server-only`, the Supabase clients and the copy helper, with `TEST ONLY` temp config: each refusal code maps to its copy key with `{limit}` filled; an RPC error maps to `pipeline_run.start_error`; no session refuses with no RPC call; a null `runs.*` key returns `errors.page_config` naming it with no RPC call; the RPC receives the session user id even when the input carries another id, and both limits from the loader; cancel of `queued`, `awaiting_input`, `running`, a terminal run, an unknown id and another Creator's id; the answer wrapper maps each code, and an RPC or thrown transport error maps to `answer_error`.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 1.12, 1.13, 10.1, 10.2, 10.4, 10.5, 10.6, 16.11_

  - [x] 9.3 Implement the Run_Read_Model
    - `src/pipeline/read-model.ts`: `RunView` as in design section "Run_Read_Model"; a pure `toRunView(rows)` mapping and `getRunView(runId)` that reads through the Session_Client (`src/lib/supabase/server.ts`), returns `null` with no session, for an unknown id and for another Creator's run alike, and selects no `resume_state` column, no `worker_state` data and no `stage_results.error_message`. The read model never reads `resume_state`. Loop_Round is the latest `loop_round` among the run's `stage_results` rows, taken as the highest value because the orchestrator never lowers it (zero when the run has no attempt). Each Loop_Count is the number of the run's `stage_results` rows with `status = 'looped_back'` and `metrics->>'loop_reason'` equal to that Loop_Reason (written by `end_attempt`, task 3.3); zero for both when there is none.
    - Each stage entry carries `nameKey` `stage_names.<stage>`; `attempts_exhausted` failures carry `stageNameKey`; `configFile` and `configKey` for `config_error`. When the failure text is rendered, `{stage}` is filled from `stage_names.<stage>`; a null or missing key makes `copy-text.yaml` fail validation at load with a ConfigError naming that key (the keys are Drafted_Chrome_Keys; `committed-config.test.ts` catches it before deploy), and `renderFailureText` has no null-handling path and no fallback to the raw Stage_Name or any `labels.*` key.
    - _Requirements: 8.11, 13.8, 13.9, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_

  - [x] 9.4 Write property test for the run view
    - **Property 6: The run view never exposes internal fields**
    - File `src/pipeline/__tests__/read-model.property.test.ts`; `toRunView` over generated run states that include `resume_state`, `worker_state` and `error_message` values in the input rows; `getRunView` with a fake client for unknown and foreign ids.
    - **Validates: Requirements 14.5, 14.6**

  - [x] 9.5 Write unit tests for the run view
    - File `src/pipeline/__tests__/read-model.test.ts`: all eight slots present in Stage_Order with `not_started` where no attempt exists; with `TEST ONLY` attempt rows holding `looped_back` rows for both Loop_Reasons (`metrics.loop_reason` set) mixed with other statuses, `loopCounts` equals the count per reason and `loopRound` the highest `loop_round`, and both are zero with no attempts; the query the fake client receives selects no `resume_state`; every `nameKey` resolves in the committed `copy-text.yaml`; an open question is returned while `awaiting_input`; terminal runs return the Early_End_Outcome or the Failure_Reason with its copy key; `attempts_exhausted` carries `stageNameKey`; a `TEST ONLY` temp copy file with `stage_names.<stage>` null or absent is rejected with a ConfigError naming that key; no session returns `null`.
    - _Requirements: 13.8, 13.9, 14.1, 14.2, 14.3, 14.6, 14.7, 14.8, 16.14_

- [x] 10. Source scans
  - [x] 10.1 Write the pipeline source-scan and boundary tests
    - File `src/pipeline/__tests__/pipeline-source-scan.test.ts`, mirroring `src/agents/__tests__/agents-source-scan.test.ts` and reusing `src/agents/__tests__/import-graph.ts`: no module reachable from `src/pipeline/worker.ts`, `src/pipeline/orchestrator.ts` or `src/pipeline/stages/**` imports the Model_Factory, the Decision_Helper, the Structured_Call_Helper, the R service client, any `@strands-agents/sdk/models/*` subpath, `server-only`, `src/lib/supabase/admin.ts` or `src/lib/copy/copy.ts`; no Stub_Stage module writes to `scales`, `dropped_items`, `agent_calls` or `share_links`; outside `supabase/migrations/`, no source file contains `pipeline.transition_cause`; and the scanned file list is non-empty. One in-memory graph with a known violation proves the failure path.
    - Extend the forbidden set of the existing `src/agents/__tests__/client-boundary.test.ts` with `src/pipeline/traceability.ts`, `src/pipeline/claim.ts` and `src/pipeline/worker.ts`, and confirm no `"use client"` module reaches `src/app/actions/pipeline-run.ts`'s privileged imports (`admin.ts`, `service-role.ts`). Change no other expectation in that file.
    - _Requirements: 1.10, 2.7, 2.8, 4.4, 4.6, 4.7, 15.4, 16.12_

- [x] 11. Integration tests against the local Supabase stack
  - [x] 11.1 Add the integration test harness
    - Add `vitest.integration.config.mts` including only `src/**/*.integration.test.ts`, with file parallelism off so tests never share the database concurrently; exclude `src/**/*.integration.test.ts` from `vitest.config.mts` so `npm test` needs no database; add the script `"test:integration": "vitest run --config vitest.integration.config.mts"` to `package.json`.
    - `src/pipeline/__tests__/integration/local-stack.ts`: before reading any variable, loads `.env.local` from the workspace root with `process.loadEnvFile(path)` only when the file exists (`fs.existsSync`), the same file the worker script loads, with no new dependency. Verified while this plan was updated: `process.loadEnvFile` is a function in the installed Node v26.5.0 (the Node docs list it as added in v21.7.0 and v20.12.0, so the project floor of Node ≥ 22 has it), and a run with a variable already set in the environment kept the environment value while loading another variable from the file. Real environment variables still win: a variable already set is not overwritten, so values exported in the shell or CI take precedence over `.env.local`. Then it reads `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` and fails with a message naming each missing one; refuses to run (failing, not skipping) unless the URL host is `127.0.0.1` or `localhost`, with a message telling the owner to run `npx supabase start` and `npx supabase db reset` and to point the variables at the local stack (`npx supabase status`); creates `TEST ONLY` Creator users through the local auth admin API and signs them in with the publishable key; writes a temporary `TEST ONLY` config directory (all three existing config files copied from the committed ones plus a `TEST ONLY` `pipeline-runtime.yaml` with test values chosen in the test file) and never touches `app-config/`.
    - Every integration test file states at the top: the local stack must be running (`npx supabase start`) and reset beforehand (`npx supabase db reset`, run by a checkpoint task or by the owner, never by the test or by an integration sub-task); config comes from a temporary `TEST ONLY` directory.
    - Because tasks 11.2 to 11.4 run one after another on the same database with no reset in between, each test creates its own `TEST ONLY` users and runs, asserts only on those rows, and leaves none of its runs `queued` or `running` when it ends (finish or cancel them in `afterEach`), so a later `claim_next_run` never picks up another test's run.
    - This task does not run `npx supabase db reset`. To check the harness, run only its own files against the already reset stack.
    - _Requirements: 16.6, 16.9, 16.13_

  - [x] 11.2 Write the Stub_Run_Integration_Test
    - File `src/pipeline/__tests__/integration/stub-run.integration.test.ts`. Needs the local stack running and reset beforehand by a checkpoint task or the owner; this task does not run `npx supabase db reset` and runs only its own file (`npx vitest run --config vitest.integration.config.mts <this file>`). Config from a temporary `TEST ONLY` directory.
    - Start a run with `start_run` (service role, limits read from the temp config), drive `createWorker(...).pollOnce()` until the interviewer question is open, answer it through `answer_interrupt` with Creator A's session, poll again until `succeeded`. Assert the Run_Status sequence `queued → running → awaiting_input → queued → running → succeeded` (record status after each step), one `stage_results` row per attempt with `is_stub = true` and null model fields, one answered `interrupts` row with `target_role` equal to the run's role, two Config_Hash_Entries (first claim and resume) each with all four file hashes, each per-run key recorded once in `values`, no `scales` row, `scale_id` null, and no `dropped_items` or `agent_calls` row for the run.
    - _Requirements: 4.5, 4.6, 4.7, 6.1, 6.4, 6.5, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 16.9_

  - [x] 11.3 Write the concurrency integration tests
    - File `src/pipeline/__tests__/integration/concurrency.integration.test.ts`. Needs the local stack running and reset beforehand by a checkpoint task or the owner; this task does not run `npx supabase db reset` and runs only its own file (`npx vitest run --config vitest.integration.config.mts <this file>`). Config from a temporary `TEST ONLY` directory.
    - Two concurrent claims: seed one `queued` run, issue several `claim_next_run` calls in parallel (`Promise.all` over separate client calls, different worker ids); exactly one returns the id and `worker_state.worker_id` equals the winner. Repeat for a fixed number of rounds set in the test file and labeled `TEST ONLY`.
    - Concurrent starts: with a `TEST ONLY` `p_max_active`, issue more parallel `start_run` calls for one Creator than the limit; exactly the limit succeed, the rest return `active_limit`, and the Active_Run count equals the limit. Parallel starts for two Creators each reach their own limit.
    - _Requirements: 1.7, 5.5, 5.6, 16.6_

  - [x] 11.4 Write the resume, stale, abandon and lost-run integration tests
    - File `src/pipeline/__tests__/integration/resume-and-recovery.integration.test.ts`. Needs the local stack running and reset beforehand by a checkpoint task or the owner; this task does not run `npx supabase db reset` and runs only its own file (`npx vitest run --config vitest.integration.config.mts <this file>`). Config from a temporary `TEST ONLY` directory.
    - Resume in a new Worker instance: worker A asks, worker B (new `createWorker` with a new identity) resumes after the answer, reruns only the asking slot, and a Config_Hash_Entry is appended; with one `TEST ONLY` runtime value changed in the temp config between claims, exactly one new value entry appears for that key only.
    - Stale sweep: a `running` run with a heartbeat set in the past becomes `failed` with `stale_heartbeat`; with a Cancel_Request it becomes `cancelled`; the former worker's next write returns `lost_run` and changes nothing.
    - Abandon: a worker given SIGTERM or SIGINT mid-stage (emitted in-process through the exported abort path or the injected signal source, never as an OS signal) calls `abandon_run`; the run is `queued` with `current_stage` at the abandoned slot; a new worker resumes that slot without rerunning earlier slots; with a Cancel_Request set, the new worker sets `cancelled` before any attempt.
    - _Requirements: 5.8, 5.10, 5.11, 5.12, 5.14, 5.16, 6.6, 8.10, 10.8, 11.3, 11.11, 16.10_

- [x] 12. Steering updates
  - [x] 12.1 Update `tech.md` and `strands-agents.md` for the orchestration decision
    - `.kiro/steering/tech.md`: the Agents row and the Deployment section state that pipeline orchestration is a plain worker loop in `src/pipeline/` (no Strands Graph for the pipeline), mid-pipeline questions use the project's `interrupts` table and the `answer_interrupt` RPC, and the Strands SDK is used only inside agent stages for model calls (and decision models or an in-stage interview loop). Add `app-config/pipeline-runtime.yaml` read through the config loader if the file lists config sources. One short reason with a pointer to design section "Smoke test evidence" in `.kiro/specs/pipeline-skeleton/design.md` by plain path in backticks.
    - `.kiro/steering/strands-agents.md`: change the opening line so it no longer covers "the pipeline graph"; replace the "Interrupts" and "Graph" guidance for the pipeline with the decision (plain orchestrator; `Stage_Outcome` `ask` plus an `interrupts` row and `answer_interrupt`; no SDK interrupt, no `SessionManager` for pipeline resume); keep the AND-join anti-pattern as background with the smoke-test result (loop-back edge never ran; `Interrupt` is type-only in 1.26.0); keep all model, decision and structured-output rules unchanged.
    - Do not use the steering file-reference syntax. Do not edit `notes/PRD.md`; the handover report tells the owner to update PRD §11.
    - _Requirements: 15.6, 15.7_

  - [x] 12.2 Update `structure.md`
    - `.kiro/steering/structure.md`: the `src/pipeline/` row owner spec `pipeline-skeleton`, state `built`, with the holds column naming worker, orchestrator, registry and stub stages, and the "path assumed" note removed; the `app-config/` row lists `pipeline-runtime.yaml`; the Runtime vs dev-time table names `app-config/pipeline-runtime.yaml` under runtime config; `.kiro/specs/pipeline-skeleton/` added to the active spec folders list. Change nothing else.
    - _Requirements: 15.5, 15.7_

  - [x] 12.3 Update `app-config.md` and `supabase-database.md` where they are now wrong
    - `.kiro/steering/app-config.md`: add `app-config/pipeline-runtime.yaml` (operational intervals, timeouts, attempt and run limits; all owner decisions) to the list of config files.
    - `.kiro/steering/supabase-database.md`: in the traceability list add `worker_state` (service_role only, no grant to `authenticated` or `anon`) and state that Creators answer interrupts only through `answer_interrupt` (no direct UPDATE). Change nothing else.
    - _Requirements: 6.15, 12.7_

- [x] 13. Final checkpoint
  - Run `npx supabase db reset`, then `npm test` once (no other sub-agent running tests), `npm run typecheck`, `npx supabase test db` and `npm run test:integration` (local stack running; integration config from a temporary `TEST ONLY` directory). All must pass. On any failure, stop and report to the owner; never weaken a property or edit an expected value to pass. Ensure all tests pass, ask the user if questions arise.

- [x] 14. Owner handover report
  - Write no value into any config file; every key stays `null`. Delete nothing.
  - Report the values the owner must set before `npm run worker` can run a real stub run:
    - `app-config/pipeline-runtime.yaml`: `worker.poll_interval_seconds`, `worker.heartbeat_interval_seconds`, `worker.heartbeat_timeout_seconds` (interval must be smaller than timeout), `worker.shutdown_grace_seconds` (read at worker start); `stages.max_attempts` and `stages.attempt_timeout_seconds` (read before every Stage_Attempt); `runs.max_active_per_creator` and `runs.max_request_chars` (read by the Start_Path before a run exists).
    - Loop bounds `content_panel.max_revision_rounds`, `rewrite.max_rounds_scientist`, `rewrite.max_rounds_business` in `app-config/psychometric-procedure.yaml`: not needed for a default stub run, because the default stubs never return `loop_back` (only the test variants do); needed once an agent stage can loop.
    - Environment: `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` for the worker; the Start_Path and Run_Read_Model also use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
    - Copy: every key read during a default stub run is drafted text, not `null` (`pipeline_run.stub_question`, `pipeline_run.stub_question_option_continue`, the `stage_names.*` keys, and the `pipeline_run.failed_*` keys on failure paths). `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` stay `null`; no code in this spec reads them (the run-screen spec and the literature agent will). Confirm from the built code that this is still true and report any null key a run reads.
    - Confirm the list against the code (grep every `get("runtime"`, `get("procedure"` and `get("copy"` under `src/pipeline/` and `src/app/actions/pipeline-run.ts`) and report any difference.
  - Remind the owner to update PRD §11 in `notes/PRD.md` (orchestration is a plain worker loop), to review the drafted copy texts (design "Still to confirm"), and to delete `probe-pipeline-skeleton/` if it still exists (Kiro does not delete it).
  - List every file to commit: the migration, new and changed pgTAP files, `app-config/pipeline-runtime.yaml`, `app-config/copy-text.yaml`, `app-config/README.md`, the config loader and schema files, everything under `src/pipeline/`, `src/app/actions/pipeline-run.ts` and its test, the changed tests, `vitest.config.mts`, `vitest.integration.config.mts`, `package.json`, and the five steering files.
  - _Requirements: 12.9, 15.7_

## Notes

- No sub-task is marked optional. This follows the convention of the ui-shell and agent-foundation plans and the owner's instruction that the state-machine properties, the pgTAP tests for the migration and RPCs, and the integration tests are required.
- Tasks 3.1 to 3.4 write the same migration file and run in consecutive waves.
- `npm test` excludes the integration tests (task 11.1) so it never needs a database; `npm run test:integration` runs them against the local stack only, and refuses a non-local URL so a test can never write to the Supabase Cloud project.
- Requirements 16.5 and 16.6 and the design agree: the concurrent claim and start cases run in the integration test (task 11.3), because a pgTAP session cannot run two transactions at once; pgTAP covers the sequential behavior, the grants and the advisory lock call.
- Only task 3.5 and the checkpoints (4, 8, 13) run `npx supabase db reset`. Task 3.5 runs alone in its own wave so the reset never happens while another task runs pgTAP; tasks 3.6 to 3.12 then each run only their own file. Integration tasks 11.1 to 11.4 run against the stack reset by checkpoint 8 (or by the owner) and do not reset it.
- Tasks 2.1 and 2.2 run after task 1.2 because tasks 1.2 and 2.1 both edit `src/lib/config/__tests__/arbitraries.ts` (1.2 the file lists, 2.1 `COPY_LEAVES`).
- The loop reason of a `looped_back` attempt is stored in `stage_results.metrics.loop_reason` by `end_attempt` (task 3.3, new last parameter `p_loop_reason`), so the Run_Read_Model (task 9.3) counts loops from Creator-readable attempt rows and never reads `resume_state`.
- Accepted by the owner: the separate `test:integration` command, the local-only URL guard, task 12.3 for `app-config.md` and `supabase-database.md`, task 3.5 for the existing pgTAP expectations, and reading the `stages.*` keys before every Stage_Attempt.
- Until the owner sets the `pipeline-runtime.yaml` values, the worker exits at start with a ConfigError naming the first null key, and the Start_Path returns `errors.page_config`. This is expected behavior, not a bug.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "3.1"] },
    { "id": 1, "tasks": ["1.2", "3.2"] },
    { "id": 2, "tasks": ["2.1", "3.3"] },
    { "id": 3, "tasks": ["2.2", "3.4"] },
    { "id": 4, "tasks": ["3.5"] },
    { "id": 5, "tasks": ["3.6", "3.7", "3.8", "3.9", "3.10", "3.11", "3.12"] },
    { "id": 6, "tasks": ["4"] },
    { "id": 7, "tasks": ["5.1", "5.3", "5.7"] },
    { "id": 8, "tasks": ["5.2", "5.4", "5.5", "5.8"] },
    { "id": 9, "tasks": ["5.6", "6.1"] },
    { "id": 10, "tasks": ["6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "7.1"] },
    { "id": 11, "tasks": ["7.2"] },
    { "id": 12, "tasks": ["7.3"] },
    { "id": 13, "tasks": ["8"] },
    { "id": 14, "tasks": ["9.1", "9.3"] },
    { "id": 15, "tasks": ["9.2", "9.4", "9.5", "10.1"] },
    { "id": 16, "tasks": ["11.1"] },
    { "id": 17, "tasks": ["11.2"] },
    { "id": 18, "tasks": ["11.3"] },
    { "id": 19, "tasks": ["11.4"] },
    { "id": 20, "tasks": ["12.1", "12.2", "12.3"] },
    { "id": 21, "tasks": ["13"] },
    { "id": 22, "tasks": ["14"] }
  ]
}
```
