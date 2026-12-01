/** Stub_Stage: reporter. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const reporterInputSchema = stubInputSchema("simulation");
export const reporterOutputSchema = stubOutputSchema("reporter");

export const reporterStage: StageImplementation = {
  name: "reporter",
  inputSchema: reporterInputSchema,
  outputSchema: reporterOutputSchema,
  modelKey: "reporter",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("reporter") };
  },
};
