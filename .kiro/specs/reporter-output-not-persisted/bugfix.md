# Bugfix Requirements Document

## Introduction

In the first successful end-to-end run (run 55147450-0104-42bb-bae3-073daf6f8b70, 4 Dec 2026) the run ended `succeeded`, the reporter attempt succeeded and the draft scale was attached, but `/runs/<id>/report` shows "No report is available for this run." The read model reads the report from `stage_results.metrics->output` of the succeeded reporter row, and that row has `metrics` NULL. The reporter is the final stage, so the orchestrator ends it through `finishRun`, and `finish_run` has no `p_output` parameter. Only `end_attempt` can store stage output, so the reporter's `persistOutput: true` never takes effect and no run can show a report. Runs that already succeeded without a stored report also need a way to be repaired.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the reporter stage completes and the orchestrator ends the run through the `completed` branch (`currentStage === "reporter"`) THEN the system calls `finishRun` without the reporter's output, so the reporter attempt row is written with `metrics` NULL.

1.2 WHEN `finish_run` is called THEN the system offers no `p_output` parameter, so a caller cannot store a stage output atomically with the terminal run status.

1.3 WHEN a run has succeeded and its reporter attempt has `metrics` NULL THEN the report page shows "No report is available for this run."

1.4 WHEN a run succeeded before this fix and its reporter row has no `metrics.output` THEN the system provides no way to produce and store its report without re-running the pipeline.

### Expected Behavior (Correct)

2.1 WHEN the reporter stage completes and `impl.persistOutput` is true THEN the system SHALL pass the reporter's validated output to `finishRun`, and `finish_run` SHALL store it in `metrics.output` of that reporter attempt in the same call that sets the terminal status.

2.2 WHEN `finish_run` is called with `p_output` not null and `p_attempt_status = 'succeeded'` THEN the system SHALL set `metrics = coalesce(metrics, '{}') || jsonb_build_object('output', p_output)` on the ended attempt. WHEN `p_output` is not null and `p_attempt_status` is anything else THEN the system SHALL reject the call.

2.3 WHEN a run has succeeded and its reporter attempt has `metrics.output` THEN the system SHALL show the report on `/runs/<id>/report`.

2.4 WHEN the backfill script is run with the id of a run that is `succeeded` and whose succeeded reporter row has no `metrics.output` THEN the system SHALL run the reporter core, with no model call, on the output of the last succeeded simulation attempt, confirm that `attachScale` returns the existing scale id, validate the result with the reporter output schema, write it to `metrics.output` of that reporter row with the service role, and print what it wrote. WHEN the run is not `succeeded`, has no succeeded reporter row, or the reporter row already has `metrics.output` THEN the script SHALL refuse and write nothing.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN `finish_run` is called by the wrong worker or with an invalid status THEN the system SHALL CONTINUE TO apply the same worker and status checks, return values and grants as before.

3.2 WHEN a run ends as `failed`, `cancelled` or `ended_early` THEN the system SHALL CONTINUE TO call `finishRun` with output null and store no `metrics.output`.

3.3 WHEN any non-reporter stage ends through `end_attempt` THEN the system SHALL CONTINUE TO store its output exactly as before.

3.4 WHEN the report read model loads a report THEN the system SHALL CONTINUE TO read through the existing row-level-security path.

3.5 WHEN `attachScale` is called again for a run whose scale is already attached THEN the system SHALL CONTINUE TO return the same scale id without creating a second scale.

## Bug Condition

```pascal
FUNCTION isBugCondition(X)
  INPUT: X of type FinishRunCall
  OUTPUT: boolean

  RETURN X.stage = "reporter"
     AND X.attemptStatus = "succeeded"
     AND X.stageOutput IS NOT NULL
     AND X.persistOutput = true
END FUNCTION

// Property: Fix Checking
FOR ALL X WHERE isBugCondition(X) DO
  result <- finishRun'(X)
  ASSERT stored(X.attempt).metrics.output = X.stageOutput
     AND run.status = terminal   // same call, atomic
END FOR

// Property: Preservation Checking
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT finishRun(X) = finishRun'(X)   // output null, metrics unchanged
END FOR
```
