/** Stub_Stage: structural_screening. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";

import { stubOutput, stubOutputSchema } from "./stub-common";

export const structural_screeningInputSchema = contentPanelOutputSchema;
export const structural_screeningOutputSchema = stubOutputSchema(
  "structural_screening",
);

export const structural_screeningStage: StageImplementation = {
  name: "structural_screening",
  inputSchema: structural_screeningInputSchema,
  outputSchema: structural_screeningOutputSchema,
  modelKey: null,
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("structural_screening") };
  },
};
