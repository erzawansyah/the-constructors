/**
 * Schema for `pipeline-runtime.yaml` (pipeline-skeleton design,
 * "`app-config/pipeline-runtime.yaml` and its schema"; Requirement 12.2).
 *
 * Strict: unknown keys are rejected. Every key accepts a Null_Value through
 * the field helpers, and no key has a default.
 */
import { z } from "zod";

import { positiveInt, positiveNumber } from "./fields";

/** Per-API request timeout and minimum interval between requests (literature-agent). */
function apiLimits() {
  return z.strictObject({
    timeout_seconds: positiveNumber(),
    min_interval_seconds: positiveNumber(),
  });
}

export const runtimeSchema = z.strictObject({
  worker: z.strictObject({
    poll_interval_seconds: positiveNumber(),
    heartbeat_interval_seconds: positiveNumber(),
    heartbeat_timeout_seconds: positiveNumber(),
    shutdown_grace_seconds: positiveNumber(),
  }),
  stages: z.strictObject({
    max_attempts: positiveInt(),
    attempt_timeout_seconds: positiveNumber(),
    literature_attempt_timeout_seconds: positiveNumber(),
    item_writer_attempt_timeout_seconds: positiveNumber(),
    language_reviewer_attempt_timeout_seconds: positiveNumber(),
    content_panel_attempt_timeout_seconds: positiveNumber(),
    structural_screening_attempt_timeout_seconds: positiveNumber(),
    // structural-and-rehearsal OD-SIM-9. Optional so older files still parse; an absent key reads as unset.
    simulation_attempt_timeout_seconds: positiveNumber(),
    // Wait before the next Stage_Attempt after a transient provider error. An absent key reads as unset.
    retry_backoff_seconds: positiveNumber(),
  }),
  // structural-and-rehearsal FR-STRUCT-39. Optional so older files still parse; an absent key reads as unset.
  r_service: z
    .strictObject({
      request_timeout_seconds: positiveNumber(),
    })
    .optional(),
  runs: z.strictObject({
    max_active_per_creator: positiveInt(),
    max_request_chars: positiveInt(),
    max_answer_chars: positiveInt(),
  }),
  // Optional section so that runtime files written before item-pool still parse; an absent key reads as unset.
  decisions: z
    .strictObject({
      max_concurrent: positiveInt(),
    })
    .optional(),
  ui: z.strictObject({
    poll_interval_seconds: positiveNumber(),
    catalog_search_max_chars: positiveInt(),
    // report-and-review FR-REP-48. Null_Config_Key; decimals shown in the report (display only).
    report_decimals: positiveInt(),
  }),
  // report-and-review FR-REV-27. Optional section so older runtime files still parse; an absent key reads as unset.
  review: z
    .strictObject({
      max_item_chars: positiveInt(),
      max_name_chars: positiveInt(),
    })
    .optional(),
  literature_tools: z.strictObject({
    openalex: apiLimits(),
    crossref: apiLimits(),
    semantic_scholar: apiLimits(),
    max_results_per_search: positiveInt(),
  }),
});
