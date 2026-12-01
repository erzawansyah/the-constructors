/** Stub_Stage: simulation. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const simulationInputSchema = stubInputSchema("structural_screening");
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
