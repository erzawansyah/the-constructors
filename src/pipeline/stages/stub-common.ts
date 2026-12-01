/**
 * Shared helpers for the Stub_Stages. Imports types only from the registry
 * and outcomes modules so no runtime import cycle appears.
 */
import { z } from "zod";

import type { StageName } from "../registry";

/** Label carried by every fixture string value. */
export const TEST_ONLY_LABEL = "TEST ONLY";

/** The previous slot of each stage, or null for the first. */
export const PREVIOUS_STAGE: Readonly<Record<StageName, StageName | null>> = {
  interviewer: null,
  literature: "interviewer",
  item_writer: "literature",
  language_reviewer: "item_writer",
  content_panel: "language_reviewer",
  structural_screening: "content_panel",
  simulation: "structural_screening",
  reporter: "simulation",
};

/** Output schema of a stub stage: it names itself and carries the label. */
export function stubOutputSchema<N extends StageName>(name: N) {
  return z.strictObject({
    stage: z.literal(name),
    note: z.string().includes(TEST_ONLY_LABEL),
  });
}

/** Input schema of every stage after the first: the previous stub's output. */
export function stubInputSchema<N extends StageName>(previous: N) {
  return stubOutputSchema(previous);
}

/** Fixture output of a stub stage. */
export function stubOutput<N extends StageName>(name: N) {
  return { stage: name, note: `${TEST_ONLY_LABEL} output of the ${name} stub` };
}
