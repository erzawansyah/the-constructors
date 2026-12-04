# Implementation Plan

Constraints for every task: no `git` commands, no `supabase` commands, no change to `app-config/` values, no live run, no model call. Run only the affected vitest files with `npx vitest run <file>`. pgTAP files are written but not run by the agent; the owner runs them.

- [x] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - Reporter output is not passed to `finishRun`
  - **CRITICAL**: This test MUST FAIL on unfixed code - failure confirms the bug exists
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: This test encodes the expected behavior - it will validate the fix when it passes after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bug exists
  - **Scoped PBT Approach**: The orchestrator is not pure, so use a deterministic unit test scoped to the concrete case: reporter stage returns `completed` with a validated output and `persistOutput: true`
  - Find the existing orchestrator test file under `src/pipeline/__tests__/` and add the case there, using its fake runners and registry builder
  - Assert the recorded `finishRun` call has `output` deep-equal to the validated output, with `status: "succeeded"` and `attemptStatus: "succeeded"` (from Bug Condition in design)
  - Add a traceability test in the existing `traceability` test file: `finishRun` sends `p_output` equal to `params.output`
  - Run only these two test files on UNFIXED code
  - **EXPECTED OUTCOME**: Tests FAIL (`finishRun` params have no `output`; no `p_output` is sent). This proves the bug exists
  - Document counterexamples (for example "finishRun received params without `output`")
  - Mark task complete when the tests are written, run, and the failure is documented
  - _Requirements: 1.1, 1.2, 2.1_

- [x] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Calls outside the bug condition are unchanged
  - **IMPORTANT**: Follow observation-first methodology
  - Observe on UNFIXED code: reporter variant without `persistOutput` calls `finishRun` with no output; `end_early`, `attempts_exhausted` failure and cancel call `finishRun` with no output; a non-reporter `completed` stage stores output through `endAttempt` and calls no `finishRun`
  - Write unit tests in the same orchestrator test file asserting these observed behaviors (assert output is absent or null, so they pass before and after the fix)
  - Write the pgTAP file `supabase/tests/database/finish_run_output.test.sql` (20 assertions, `select plan(20);`, assertion list in design "Integration Tests (pgTAP)"), modeled on `end_attempt_output.test.sql`, synthetic fixtures labeled TEST ONLY, rolled-back transaction. Assertions 2, 3 and 7 to 20 need the new function and fail until the migration exists; assertions 1 and the preservation cases (17, 18) are the baseline. Count assertions and keep `plan()` equal to the count
  - Property-based tests only for pure functions; none are added here (see design)
  - Run only the orchestrator test file on UNFIXED code
  - **EXPECTED OUTCOME**: Preservation unit tests PASS (confirms baseline behavior to preserve)
  - Mark task complete when the tests are written, run, and passing on unfixed code
  - _Requirements: 3.1, 3.2, 3.3, 3.5_

- [x] 3. Fix for reporter output not persisted

  - [x] 3.1 Add the migration
    - Create `supabase/migrations/<timestamp>_finish_run_output.sql`, with a timestamp later than the newest file in `supabase/migrations/`; model it on `20261202100000_end_attempt_output.sql`
    - Drop the eight-parameter `finish_run`; create the nine-parameter version with `p_output jsonb default null` last; same `returns boolean`, `security definer`, `set search_path = ''`, same body
    - Before the worker lock, raise `22023` when `p_output is not null and (p_attempt_id is null or p_attempt_status is distinct from 'succeeded')`, message `finish_run: p_output must be null unless attempt status is succeeded`
    - Attempt update sets `metrics = coalesce(metrics, '{}') || jsonb_build_object('output', p_output)` only when status is `succeeded` and `p_output` is not null; otherwise `metrics` is unchanged
    - Revoke from `public, anon, authenticated`; grant `execute` to `service_role` on the new signature
    - No number, key or secret in the file; do not run any `supabase` command
    - _Bug_Condition: isBugCondition(X) where X.stage = "reporter" AND X.attemptStatus = "succeeded" AND X.stageOutput IS NOT NULL AND X.persistOutput = true_
    - _Expected_Behavior: stored(X.attempt).metrics.output = X.stageOutput AND run.status = terminal, in one call_
    - _Preservation: same worker and status checks, return values, grants and error codes when no `p_output` is passed_
    - _Requirements: 1.2, 2.1, 2.2, 3.1_

  - [x] 3.2 Update `FinishRunParams`, `traceability.ts` and all callers
    - In `src/pipeline/orchestrator.ts` add required `output: unknown | null;` to `FinishRunParams` with the design comment
    - In `src/pipeline/traceability.ts` add `p_output: params.output` to the `finish_run` RPC arguments
    - Add `output: null` to every `finishRun({...})` call in the orchestrator except the reporter `completed` branch
    - Run `npm run typecheck` to find the remaining callers; add `output: null` to the mock runners in `src/pipeline/__tests__/integration/structural-to-simulation.test.ts`, the direct call in `resume-and-recovery.integration.test.ts` (around line 388), and any other test double of `finishRun`
    - _Bug_Condition: isBugCondition(input) from design_
    - _Expected_Behavior: expectedBehavior(result) from design_
    - _Preservation: Preservation Requirements from design_
    - _Requirements: 1.2, 2.1, 3.2_

  - [x] 3.3 Pass the reporter output in the orchestrator
    - In the `completed` branch with `currentStage === "reporter"`, call `finishRun` with `output: impl.persistOutput ? outcome.output : null`
    - Use the value already validated by `impl.outputSchema.parse`; add no new validation
    - `end_early`, `attempts_exhausted` and cancel keep `output: null`
    - _Bug_Condition: isBugCondition(input) from design_
    - _Expected_Behavior: expectedBehavior(result) from design_
    - _Preservation: Preservation Requirements from design_
    - _Requirements: 1.1, 2.1, 3.2, 3.3_

  - [x] 3.4 Update the steering note and docs
    - In `.kiro/steering/supabase-database.md` add a `finish_run(..., p_output jsonb default null)` bullet beside the `end_attempt` bullet in the list of replaced worker RPCs
    - If `src/pipeline/README.md` lists `finishRun` params, add `output`
    - No change to `app-config/`
    - _Requirements: 2.2_

  - [x] 3.5 Update existing pgTAP signature text
    - In `supabase/tests/database/pipeline_skeleton_grants.test.sql` change the `finish_run` regprocedure to `'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure`; the `plan(80)` count stays unchanged
    - Read `supabase/tests/database/worker_rpcs.test.sql`; eight-argument positional calls resolve through the default, so change it only if a call is ambiguous (then add the ninth argument and keep its `plan()` count)
    - Search `supabase/tests/database/` for any other `finish_run(` signature text and update it the same way
    - _Preservation: Preservation Requirements from design_
    - _Requirements: 3.1_

  - [x] 3.6 Write the backfill script and its unit test
    - Create `src/agents/reporter/backfill.ts` exporting `backfillReporterOutput(deps: BackfillDeps, runId: string): Promise<BackfillResult>` with ports `loadRun`, `loadReporterRow`, `loadLastSimulationOutput`, `reporter` (from `createReporterCore`, built with `createSupabaseReporterDeps()` in the real wiring) and `writeOutput`
    - Check order, each failure returns `{ kind: "refused", reason }` and writes nothing: UUID at the CLI boundary; run exists and is `succeeded`; succeeded reporter row exists; row has no `metrics.output`; succeeded simulation output exists and parses with `simulationOutputSchema`
    - Run the core with `{ runId, input: simulationOutput }`; refuse when `attachScale` returns an id different from `run.scaleId`, or when `run.scaleId` is null; map `ReporterFailure` to a refusal
    - Parse once more with `reporterOutputSchema` before the write; `writeOutput` merges into `metrics` with the service role and is guarded by `metrics->output is null`
    - Print run id, reporter row id, scale id, tier and `generatedAt`; state that the report was regenerated now from stored simulation output; print both tiers if the recomputed tier differs from the stored scale tier, and do not change the scale
    - Create `scripts/backfill-reporter-output.ts` as a thin CLI wrapper only: argument parsing (UUID check), the service-role client and real `BackfillDeps`, calling `backfillReporterOutput`, printing, and a non-zero exit on refusal or error. No decision logic lives in it
    - Add to `package.json` scripts: `"report:backfill": "tsx --env-file-if-exists=.env.local scripts/backfill-reporter-output.ts"`
    - Write the unit test in the reporter's existing test folder convention, `src/agents/reporter/__tests__/backfill.test.ts` (check the folder first), importing from `src/agents/reporter/backfill.ts`, with fake deps and a recording `writeOutput`. Refusal cases (assert reason and zero writes): run not found; status `failed`, `cancelled`, `running`; no succeeded reporter row; row already has `metrics.output`; no simulation output; unparsable simulation output; scale id mismatch; null run `scaleId`; core throws `ReporterFailure`. Eligible case: one write with the core's output. Values labeled TEST ONLY
    - Do not run the script against a database
    - _Bug_Condition: isBugCondition(input) from design_
    - _Expected_Behavior: expectedBehavior(result) from design_
    - _Preservation: Preservation Requirements from design_
    - _Requirements: 1.4, 2.4, 3.5_

  - [x] 3.7 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - Reporter output is stored with the terminal status
    - **IMPORTANT**: Re-run the SAME tests from task 1 - do NOT write new tests
    - The tests from task 1 encode the expected behavior
    - Run only the orchestrator test file and the traceability test file
    - **EXPECTED OUTCOME**: Tests PASS (confirms bug is fixed at the TypeScript layer)
    - The RPC side (pgTAP assertions 2 to 16) is verified by the owner in the last task
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 3.8 Verify preservation tests still pass
    - **Property 2: Preservation** - Calls outside the bug condition are unchanged
    - **IMPORTANT**: Re-run the SAME tests from task 2 - do NOT write new tests
    - Run only: the orchestrator test file, the traceability test file, `backfill.test.ts`, and the two integration test files edited in 3.2
    - Run `npm run typecheck`
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions)
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure the affected vitest files and `npm run typecheck` pass; ask the user if questions arise
  - Do not run the full suite, `supabase` commands, the backfill, or any live run

- [x] 5. Hand-off: list what the owner must commit and run
  - Do not run `git` or `supabase` commands; write the list in the final message
  - **Files to commit**: `supabase/migrations/<timestamp>_finish_run_output.sql` (name the actual file created in 3.1); `supabase/tests/database/finish_run_output.test.sql`; `supabase/tests/database/pipeline_skeleton_grants.test.sql`; `supabase/tests/database/worker_rpcs.test.sql` (only if changed); `src/pipeline/orchestrator.ts`; `src/pipeline/traceability.ts`; the orchestrator and traceability test files; `src/pipeline/__tests__/integration/structural-to-simulation.test.ts`; `src/pipeline/__tests__/integration/resume-and-recovery.integration.test.ts`; `src/agents/reporter/backfill.ts`; `scripts/backfill-reporter-output.ts`; `src/agents/reporter/__tests__/backfill.test.ts` (or the reporter's existing test folder, if different); `package.json`; `.kiro/steering/supabase-database.md`; `src/pipeline/README.md` (only if changed); `.kiro/specs/reporter-output-not-persisted/` (`bugfix.md`, `design.md`, `tasks.md`, `.config.kiro`)
  - **Migration name**: `<timestamp>_finish_run_output.sql`
  - **Commands for the owner, in exactly this order** (`npm run typecheck` and the targeted vitest files were already run in 3.8 and 4):
    1. `npx supabase migration up` (applies the new migration to local and keeps existing data)
    2. `npx supabase test db` (runs the new and updated pgTAP files)
    3. Restart the pipeline worker so it uses the new `finishRun` call
    4. `npm run report:backfill -- 55147450-0104-42bb-bae3-073daf6f8b70` (repairs the first run; open `/runs/55147450-0104-42bb-bae3-073daf6f8b70/report` afterwards to confirm the report shows)
  - Never rebuild the local database from scratch: that would delete run 55147450-0104-42bb-bae3-073daf6f8b70, which the backfill needs
  - The cloud push happens later, at deploy time, and is not part of this hand-off
  - _Requirements: 2.1, 2.2, 2.3, 2.4_
