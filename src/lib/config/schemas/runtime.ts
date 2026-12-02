/**
 * Schema for `pipeline-runtime.yaml` (pipeline-skeleton design,
 * "`app-config/pipeline-runtime.yaml` and its schema"; Requirement 12.2).
 *
 * Strict: unknown keys are rejected. Every key accepts a Null_Value through
 * the field helpers, and no key has a default.
 */
import { z } from "zod";

import { positiveInt, positiveNumber } from "./fields";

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
  }),
  runs: z.strictObject({
    max_active_per_creator: positiveInt(),
    max_request_chars: positiveInt(),
    max_answer_chars: positiveInt(),
  }),
  ui: z.strictObject({
    poll_interval_seconds: positiveNumber(),
  }),
});
