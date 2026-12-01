/** Stub_Stage: structural_screening. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const structural_screeningInputSchema = stubInputSchema("content_panel");
export const structural_screeningOutputSchema = stubOutputSchema("structural_screening");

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
