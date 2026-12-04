# Reporter Output Not Persisted Bugfix Design

## Overview

The reporter is the last stage, so the orchestrator ends its attempt through `finishRun`, not `endAttempt`. Only `end_attempt` has a `p_output` parameter. The reporter declares `persistOutput: true`, but that flag is read only on the `endAttempt` path, so the reporter's output is never written to `stage_results.metrics.output`. The report read model (`src/lib/report/read-model.ts`, `metrics->output` of the `reporter` row) finds nothing and the page shows "No report is available for this run."

The fix has four parts:

1. A new migration replaces `finish_run` with a nine-parameter version that takes `p_output jsonb default null` and merges it into `metrics.output` of the ended attempt, in the same call that sets the terminal status.
2. `FinishRunParams` gets an `output` field, `traceability.ts` passes it as `p_output`, and the orchestrator passes the reporter's validated output when `impl.persistOutput` is true.
3. A one-off script repairs runs that already succeeded without a stored report. It reruns the reporter core, which makes no model call, and writes the result.
4. Tests: an orchestrator unit test, a pgTAP file for the RPC, updated signatures in two existing pgTAP files, and a unit test for the backfill refusals.

No `app-config/` value changes. No new RLS policy or table grant: the existing `stage_results` policy for own runs already covers the `output` key (the same reasoning as `end_attempt`).

## Glossary

- **Bug_Condition (C)**: a `finish_run` call that ends a reporter attempt as `succeeded`, has a stage output, and comes from a stage with `persistOutput` true. Today the output never reaches the call.
- **Property (P)**: the same `finish_run` call stores the output in `metrics.output` and sets the terminal run status atomically.
- **Preservation**: every other `finish_run` call (failed, cancelled, `ended_early`, wrong worker, invalid status) and every `end_attempt` call behave as before.
- **`finish_run`**: `SECURITY DEFINER` RPC in `supabase/migrations/20261201134626_pipeline_skeleton.sql` that writes the terminal status, ends the last attempt and clears the worker. `service_role` only.
- **`FinishRunParams`**: interface in `src/pipeline/orchestrator.ts` for the `finishRun` runner.
- **Backfill**: logic in `src/agents/reporter/backfill.ts`; `scripts/backfill-reporter-output.ts` is a thin CLI wrapper. Run with `npm run report:backfill -- <runId>`.
- **Reporter core**: `createReporterCore` in `src/agents/reporter/reporter.ts`. No model call.

## Bug Details

### Bug Condition

The bug appears when the reporter finishes. In `orchestrator.ts` the `completed` branch for `currentStage === "reporter"` calls `deps.finishRun({ attemptId, attemptStatus: "succeeded", ... })`. The params type has no output field, `traceability.ts` sends no `p_output`, and `finish_run` has no such parameter and its attempt `update` never touches `metrics`.

**Formal Specification:**
```
FUNCTION isBugCondition(X)
  INPUT: X of type FinishRunCall
  OUTPUT: boolean

  RETURN X.stage = "reporter"
     AND X.attemptStatus = "succeeded"
     AND X.stageOutput IS NOT NULL
     AND X.persistOutput = true
END FUNCTION
```

### Examples

- Run 55147450-0104-42bb-bae3-073daf6f8b70: run `succeeded`, reporter attempt `succeeded`, scale attached, `metrics` NULL. Expected: `metrics.output` holds the reporter output. Actual: the report page is empty.
- Reporter ends with a stale `metrics` such as `{"other":1}` (no real code writes it today). Expected after the fix: `{"other":1,"output":{...}}`.
- A run ending `failed` after the attempt budget is spent: `finishRun` with `attemptId: null`. Expected and actual: no output stored.
- `end_early` from a non-reporter stage: `finishRun` with `attemptStatus: "ended_early"`. Expected and actual: no output stored.
- Edge: a direct `finish_run` call with `p_output` set and `p_attempt_status = 'failed'`. Expected: rejected with `22023`.

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- `finish_run` returns `false` for a non-matching worker or a run that is not `running`, and raises `22023` for an invalid terminal or attempt status, and `P0002` for a missing running attempt.
- Grants: `EXECUTE` for `service_role` only, `SECURITY DEFINER`, `search_path = ''`.
- Runs ending `failed`, `cancelled` or `ended_early` call `finishRun` with `output: null` and store no `metrics.output`.
- Non-reporter stages keep storing output through `end_attempt`.
- The report read model keeps reading through the Creator's RLS path.
- `attachScale` for a run with an attached scale keeps returning the same scale id.

**Scope:** every call where `isBugCondition` is false, including every call that passes no `p_output`.

## Hypothesized Root Cause

Confirmed by reading the code (the evidence is in the three files, so no exploration run on a database is needed):

1. **Missing parameter in the RPC.** `finish_run` has eight parameters and none carries output.
2. **Missing field in the runner contract.** `FinishRunParams` has no `output`; `traceability.ts` therefore sends none.
3. **`persistOutput` read on one path only.** The orchestrator uses `impl.persistOutput` only in the `endAttempt` call of the non-final branch. The reporter's `completed` branch never reads it.
4. **No test covered the final stage.** Reporter tests used a stub `finishRun` that ignored output.

## Correctness Properties

Property 1: Bug Condition - Reporter output is stored with the terminal status

_For any_ `finish_run` call where the bug condition holds (a reporter attempt ending `succeeded` with a non-null output and `persistOutput` true), the fixed `finish_run` SHALL set `stage_results.metrics.output` of the ended attempt to that output, keep every other `metrics` key, and set the run's terminal status in the same call. _For any_ orchestrator run that reaches a `completed` outcome of the reporter with `persistOutput` true, the fixed orchestrator SHALL pass the validated output to `finishRun`.

**Validates: Requirements 2.1, 2.2, 2.3**

Property 2: Preservation - Calls outside the bug condition are unchanged

_For any_ `finish_run` or orchestrator call where the bug condition does NOT hold, the fixed code SHALL produce the same result as the original: same return value, same rows written, `metrics` unchanged, `output` null on every `finishRun` the orchestrator makes outside the reporter's `completed` branch, and the same grants and error codes.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5**

Property 3: Backfill repairs only eligible runs

_For any_ run id, the backfill SHALL write exactly one `metrics.output` when the run is `succeeded`, has a succeeded reporter row without `metrics.output`, and `attachScale` returns the run's existing scale id. _For any_ other run id, or any failed check, it SHALL write nothing.

**Validates: Requirements 2.4**

## Fix Implementation

### Changes Required

#### 1. Migration

**File**: `supabase/migrations/<timestamp>_finish_run_output.sql` (the timestamp is later than the newest file in `supabase/migrations/`; pick it when creating the file). Model it on `20261202100000_end_attempt_output.sql`. The migration holds no number, key or secret.

1. `drop function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb);`
2. `create function public.finish_run(...)` with the eight existing parameters in the same order and `p_output jsonb default null` as the ninth. Same `returns boolean`, `language plpgsql`, `security definer`, `set search_path = ''`, and the same body, plus:
   - After the status checks and before the lock, raise `22023` when `p_output is not null and p_attempt_status is distinct from 'succeeded'` with the message `finish_run: p_output must be null unless attempt status is succeeded`. A non-null `p_output` with a null `p_attempt_id` falls under this rule too, because a null attempt id has no attempt status that equals `succeeded` in practice. To make this explicit, the check is `p_output is not null and (p_attempt_id is null or p_attempt_status is distinct from 'succeeded')`.
   - The check runs before the worker lock, so a refused call changes nothing and returns no `false`, matching `end_attempt`.
   - The attempt update becomes:
     ```sql
     update public.stage_results
     set status = p_attempt_status,
         finished_at = now(),
         error_message = p_error_message,
         metrics = case
           when p_attempt_status = 'succeeded' and p_output is not null
             then coalesce(metrics, '{}'::jsonb)
                  || pg_catalog.jsonb_build_object('output', p_output)
           else metrics
         end
     where id = p_attempt_id and run_id = p_run_id and status = 'running';
     ```
   - The run and worker updates stay unchanged.
3. Same revoke and grant as before, on the new signature:
   ```sql
   revoke all on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)
     from public, anon, authenticated;
   grant execute on function public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)
     to service_role;
   ```
4. Existing callers that pass eight arguments keep resolving to the new function through the default, so `worker_rpcs.test.sql` and the old `traceability.ts` call do not break at run time.

The same task updates `.kiro/steering/supabase-database.md`: add a `finish_run(..., p_output jsonb default null)` bullet beside the `end_attempt` bullet in the list of replaced worker RPCs.

#### 2. `FinishRunParams` and `traceability.ts`

**File**: `src/pipeline/orchestrator.ts`
- Add `output: unknown | null;` to `FinishRunParams` with the comment "Validated stage output for a `persistOutput` stage (`p_output`); null otherwise." The field is required, like `EndAttemptParams.output`, so the type checker finds every caller.
- Every existing `finishRun({...})` call in the orchestrator adds `output: null`, except the reporter's `completed` branch.

**File**: `src/pipeline/traceability.ts`
- In `finishRun`, add `p_output: params.output` to the RPC arguments.

Other callers found by `npm run typecheck`: the mock runners in `src/pipeline/__tests__/integration/structural-to-simulation.test.ts` and the direct call in `resume-and-recovery.integration.test.ts` (around line 388) add `output: null`. Other test doubles that implement `finishRun` get the same one-line change.

#### 3. Orchestrator

**File**: `src/pipeline/orchestrator.ts`, the `completed` branch with `currentStage === "reporter"`:
```ts
await deps.finishRun({
  attemptId,
  attemptStatus: "succeeded",
  errorMessage: null,
  status: "succeeded",
  failureReason: null,
  earlyEndOutcome: null,
  output: impl.persistOutput ? outcome.output : null,
})
```
`outcome.output` is the value already validated by `impl.outputSchema.parse(outcome.output)` earlier in the attempt, so no new validation is needed. The `end_early`, `attempts_exhausted` and `cancel` calls pass `output: null`.

#### 4. Backfill script

**Files**: `src/agents/reporter/backfill.ts` (all logic), `scripts/backfill-reporter-output.ts` (thin CLI wrapper) and a `package.json` script:
```json
"report:backfill": "tsx --env-file-if-exists=.env.local scripts/backfill-reporter-output.ts"
```
Usage: `npm run report:backfill -- <runId>`. The owner runs it; no automated test calls a live database.

Structure:
- `src/agents/reporter/backfill.ts` exports `backfillReporterOutput(deps: BackfillDeps, runId: string): Promise<BackfillResult>`, which holds all logic. `BackfillDeps` is a small port so tests need no database:
  - `loadRun(runId)` returns `{ status, scaleId }` or null.
  - `loadReporterRow(runId)` returns the succeeded reporter `stage_results` row `{ id, metrics }` or null.
  - `loadLastSimulationOutput(runId)` returns `metrics.output` of the last succeeded `simulation` attempt (highest `started_at`) or null.
  - `reporter: ReturnType<typeof createReporterCore>` built from `createSupabaseReporterDeps()` in the real wiring.
  - `writeOutput(rowId, output)` merges `output` into `metrics` with the service role (read, then update guarded by `metrics->output is null`, so a concurrent writer cannot be overwritten).
- Order of checks; each failure returns `{ kind: "refused", reason }` and writes nothing:
  1. `runId` is a UUID (checked at the CLI boundary).
  2. The run exists and `status = 'succeeded'`.
  3. A succeeded `reporter` row exists.
  4. That row has no `metrics.output`.
  5. A succeeded simulation output exists and parses with `simulationOutputSchema` (the core parses it again and throws `ReporterFailure`; the script reports that as a refusal).
- Then run the core with `{ runId, input: simulationOutput }`. `attachScale` is idempotent (Requirement 3.5), so it returns the run's existing scale id. Compare it with `run.scaleId` from step 2; a mismatch, or a null `run.scaleId`, is a refusal, because a mismatch would mean the script created or found a different scale.
- Validate with `reporterOutputSchema.parse` (the core already does; the script parses once more before the write, so the write path never trusts the core's type alone).
- Write with `writeOutput`, then print the run id, reporter row id, scale id, validity tier, and the `generatedAt` of the report. The printed text names the fact that the report was regenerated now from stored simulation output.
- `scripts/backfill-reporter-output.ts` is a thin CLI wrapper: it parses `process.argv` (UUID check), builds the service-role client and the real `BackfillDeps`, calls `backfillReporterOutput`, prints the result, and exits non-zero on a refusal or an error. It holds no decision logic, and tests do not import it.

Known limit, stated in the script header: the report is rebuilt from the data stored today, so its timestamp is the backfill time, and the validity tier is recomputed by the core. `attach_run_scale` returns the existing scale on retry and does not change its stored tier. If the recomputed tier differs from the stored scale's tier, the script prints both values; it does not change the scale.

#### 5. Docs

`src/pipeline/README.md` (if it lists `finishRun` params) and the supabase steering file note the new parameter. No change to `app-config/`.

## Testing Strategy

### Validation Approach

Surface the failure on unfixed code first, then show the fix and preservation. No live run, no model call, no `supabase` command run by this spec's author; the agent runs targeted vitest files only (no full `npm test`), and the owner runs `npx supabase test db`.

### Exploratory Bug Condition Checking

**Goal**: confirm the root cause before the fix.

**Test Plan**: write the orchestrator unit test and the pgTAP file first and run them on unfixed code.

**Test Cases**:
1. **Orchestrator passes output**: reporter `completed` with `persistOutput: true`; assert `finishRun` receives the output (fails on unfixed code: the field does not exist).
2. **RPC stores output**: `finish_run` with a ninth argument (fails on unfixed code: no such function).
3. **Read model round trip**: after the call, `metrics->output` of the reporter row equals the input (fails on unfixed code).

**Expected Counterexamples**: `finishRun` params without output; `metrics` NULL. Cause confirmed by section "Hypothesized Root Cause".

### Fix Checking

```
FOR ALL X WHERE isBugCondition(X) DO
  result := finishRun'(X)
  ASSERT stored(X.attempt).metrics.output = X.stageOutput
     AND run.status = terminal
END FOR
```

### Preservation Checking

```
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT finishRun(X) = finishRun'(X)
END FOR
```

Observe the existing `worker_rpcs.test.sql` section F on the unfixed code, then keep it passing unchanged after the fix (it calls `finish_run` with eight arguments).

### Unit Tests

**Orchestrator** (`src/pipeline/__tests__/orchestrator.test.ts`, or the existing orchestrator test file that builds a registry with fake runners; add cases there):
- Reporter variant with `persistOutput: true` returns `completed` with an output: the recorded `finishRun` call has `output` deep-equal to the validated output, `status: "succeeded"`, `attemptStatus: "succeeded"`.
- Reporter variant without `persistOutput`: `output: null`.
- `end_early` from a non-reporter stage, `attempts_exhausted` failure and a cancel: every recorded `finishRun` has `output: null`.
- Non-reporter `completed` still passes output through `endAttempt` and calls no `finishRun` (preserves 3.3).

**Traceability** (existing `traceability` test file): `finishRun` sends `p_output` equal to `params.output`, and `null` when null.

**Backfill refusal** (`src/agents/reporter/__tests__/backfill.test.ts`, following the reporter's existing test folder convention, importing `backfillReporterOutput` from `src/agents/reporter/backfill.ts`). Fake `BackfillDeps` with a recording `writeOutput`; each case asserts the refusal reason and that `writeOutput` was never called:
- run not found; run status `failed`, `cancelled`, `running`
- no succeeded reporter row
- reporter row already has `metrics.output`
- no succeeded simulation output; simulation output that fails to parse
- `attachScale` returns an id different from the run's `scaleId`; run `scaleId` null
- core throws `ReporterFailure`: refusal, no write
- Eligible run: `writeOutput` called once with the core's output, the result names the scale id. Values are labeled TEST ONLY.

### Property-Based Tests

Property tests only for pure functions (testing steering). The orchestrator and RPC are not pure, so none are added here. The pgTAP loop below uses fixed fixtures instead.

### Integration Tests (pgTAP)

**New file** `supabase/tests/database/finish_run_output.test.sql`, modeled on `end_attempt_output.test.sql`, synthetic fixtures labeled TEST ONLY, rolled-back transaction. `select plan(N)` where N is the exact count of the assertions below. Count them when writing and update `plan()` in the same edit. Planned assertions (20):

1. The old 8-argument `finish_run` no longer exists (`to_regprocedure(...) is null`).
2. The 9-argument `finish_run` exists.
3. `service_role` has `EXECUTE`.
4. `public`, `anon` and `authenticated` have no `EXECUTE`.
5. `SECURITY DEFINER`.
6. `search_path` is empty.
7. `p_output` with attempt status `failed` raises `22023`.
8. `p_output` with `p_attempt_status = 'ended_early'` raises `22023`.
9. `p_output` with a null attempt id raises `22023`.
10. After the refused calls the attempt is still `running` and the run still `running` (one `results_eq`).
11. `succeeded` with `p_output` returns `true`.
12. `metrics -> 'output'` equals the output.
13. The pre-existing `metrics` key (`other_key`) is kept.
14. The run is `succeeded`, `finished_at` set and worker cleared in the same call (one `results_eq`).
15. `succeeded` without `p_output` returns `true`.
16. That call writes no `output` key.
17. The old eight-argument call form (positional, no `p_output`) still works for a `failed` finish (return `true`, no `output` key).
18. A wrong worker with a valid `p_output` returns `false` and writes nothing (preservation of 3.1).
19. Row level security: Creator A reads `metrics -> 'output'` of the own run's reporter row.
20. Creator B reads no `stage_results` row of Creator A's run.

The file uses `select plan(20);`. If an assertion is added or removed while writing it, update `plan()` in the same edit.

**Updated existing files** (signature text only, no logic change):
- `supabase/tests/database/pipeline_skeleton_grants.test.sql`: the `worker_rpcs` row becomes `'public.finish_run(uuid, text, uuid, text, text, text, jsonb, jsonb, jsonb)'::regprocedure`. The table still lists 11 functions, so the `plan(80)` count (66 + 5 + 1 + 4 + 4) is unchanged. The `regprocedure` cast fails for the old signature, which is how a missed update shows up.
- `supabase/tests/database/worker_rpcs.test.sql`: no change needed (eight-argument positional calls resolve through the default). Check that no call there is ambiguous after the drop and create; if one is, add the ninth argument and keep its `plan()` count.
- Grep `supabase/tests/database/` for any other `finish_run(` signature text and update it the same way, for example any test that lists RPC signatures.

**Backfill and read model**: the backfill's real wiring is covered by the owner's one run of `npm run report:backfill -- 55147450-0104-42bb-bae3-073daf6f8b70`, after the migration is applied locally with `npx supabase migration up` (which keeps the existing data; a full local rebuild would delete that run) and the worker is restarted. Afterwards `/runs/<id>/report` should show the report. This spec's author does not run any of these. The cloud push happens later, at deploy time, and is outside this spec.

## Constraints Recorded

No `git` commands, no `supabase` commands, no `app-config/` change, no live run, no model call. The owner commits the files: the new migration, `design.md`, the changed pipeline and test files, `src/agents/reporter/backfill.ts` and its test, `scripts/backfill-reporter-output.ts`, `package.json`, and the steering note.
