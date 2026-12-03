/** Stub_Stage: reporter. Calls no model and writes no scale data. */
import { simulationOutputSchema } from "@/agents/simulation/schemas";

import type { StageImplementation } from "../outcomes";
import { stubOutput, stubOutputSchema } from "./stub-common";

export const reporterInputSchema = simulationOutputSchema;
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
