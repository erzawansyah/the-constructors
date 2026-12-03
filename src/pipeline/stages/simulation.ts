/** Stub_Stage: simulation. Calls no model and writes no scale data. */
import { structuralOutputSchema } from "@/agents/structural/schemas";

import type { StageImplementation } from "../outcomes";
import { stubOutput, stubOutputSchema } from "./stub-common";

export const simulationInputSchema = structuralOutputSchema;
export const simulationOutputSchema = stubOutputSchema("simulation");

export const simulationStage: StageImplementation = {
  name: "simulation",
  inputSchema: simulationInputSchema,
  outputSchema: simulationOutputSchema,
  modelKey: "persona_simulator",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("simulation") };
  },
};
