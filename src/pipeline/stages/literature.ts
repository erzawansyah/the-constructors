/** Stub_Stage: literature. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const literatureInputSchema = stubInputSchema("interviewer");
export const literatureOutputSchema = stubOutputSchema("literature");

export const literatureStage: StageImplementation = {
  name: "literature",
  inputSchema: literatureInputSchema,
  outputSchema: literatureOutputSchema,
  modelKey: "literature",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("literature") };
  },
};
