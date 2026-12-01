/**
 * Resume_State (design rule RS-1). Readable by the Creator through the
 * existing SELECT grant, so it admits only the declared, non-secret fields.
 * Strict object: unknown keys are rejected. Validated before every write and
 * after every read.
 */
import { z } from "zod";

import { STAGE_ORDER } from "./registry";

export const resumeStateSchema = z.strictObject({
  nextStage: z.enum(STAGE_ORDER),
  loopRound: z.number().int().nonnegative(),
  loopCounts: z.strictObject({
    panel_revision: z.number().int().nonnegative(),
    too_few_items: z.number().int().nonnegative(),
  }),
  /** The next stage's input; itself schema-checked by that stage. Never a secret. */
  stageInput: z.unknown(),
  pendingInterruptId: z.string().uuid().nullable(),
  /**
   * The input item_writer received, kept so a loop_back works after a worker
   * restart. Null until item_writer's input is known. Never a secret.
   */
  itemWriterInput: z.unknown().nullable(),
});

export type ResumeState = z.infer<typeof resumeStateSchema>;

/**
 * The state of a run before its first stage. The first stage's input is the
 * Creator's request text and role.
 */
export function initialResumeState(
  requestText: string,
  creatorRole: "scientist" | "business",
): ResumeState {
  return {
    nextStage: STAGE_ORDER[0],
    loopRound: 0,
    loopCounts: { panel_revision: 0, too_few_items: 0 },
    stageInput: { requestText, creatorRole },
    pendingInterruptId: null,
    itemWriterInput: null,
  };
}

/** Validates a value read from storage. Throws a ZodError on any deviation. */
export function parseResumeState(value: unknown): ResumeState {
  return resumeStateSchema.parse(value);
}

/** Validates before a write and returns the JSON-safe value to store. */
export function serializeResumeState(state: ResumeState): ResumeState {
  const checked = resumeStateSchema.parse(state);
  return JSON.parse(JSON.stringify(checked)) as ResumeState;
}
