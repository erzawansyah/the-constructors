/** Stub_Stage: content_panel. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";

import { stubOutput, stubOutputSchema } from "./stub-common";

export const content_panelInputSchema = languageReviewOutputSchema;
export const content_panelOutputSchema = stubOutputSchema("content_panel");

export const content_panelStage: StageImplementation = {
  name: "content_panel",
  inputSchema: content_panelInputSchema,
  outputSchema: content_panelOutputSchema,
  // content_panel has no StageKey (its models are the judges), so null.
  modelKey: null,
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("content_panel") };
  },
};
