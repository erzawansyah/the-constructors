/** simulation output schema. Fixture values are TEST ONLY. **Validates: Requirements FR-SIM-27** */
import { describe, expect, it } from "vitest";
import { simulationOutputSchema } from "../schemas";

const statement = { text: "TEST ONLY statement.", citations: ["w-1"], modelKnowledge: false, emptySearchBasis: [] };
const report = {
  brief: {
    requestText: "TEST ONLY request",
    creatorRole: "scientist",
    constructName: "TEST ONLY construct",
    checklist: { construct_definition: "a", target_population: "b", intended_dimensions: "c", time_frame: "d", context_of_use: "e" },
    clinical: { classification: "non_clinical", gateChoice: null, constructSource: "request" },
    interviewTurns: 1,
  },
  framework: {
    definition: statement,
    dimensions: [{ id: "d1", name: "TEST ONLY dim", definition: statement, indicators: [{ id: "d1.i1", description: statement }] }],
  },
  existingScales: [],
  existingScaleGate: { asked: false, choice: null, interruptId: null },
  orbitingConstructs: [],
  theoryChoices: [],
  works: [],
};
const rehearsal = {
  rehearsalId: "123e4567-e89b-42d3-a456-426614174000",
  outcome: "success",
  personaCount: 10,
  converged: true,
  loadingsPositive: 5,
  itemCount: 6,
  rehearsalPassed: true,
};
const out = (over: Record<string, unknown>) => ({
  report,
  responseFormat: { min_option: 1, max_option: 2, options: [{ value: 1, label: "A" }, { value: 2, label: "B" }] },
  round: 0,
  selectedItemIds: ["it-1"],
  skipped: false,
  rehearsal,
  copyKeys: { label: "labels.simulation", ladder: "validity_ladder.technical_rehearsal" },
  ...over,
});

describe("simulationOutputSchema", () => {
  it("accepts a run and a skip", () => {
    expect(simulationOutputSchema.safeParse(out({})).success).toBe(true);
    expect(simulationOutputSchema.safeParse(out({ skipped: true, rehearsal: null })).success).toBe(true);
  });
  it("rejects extra keys", () => {
    expect(simulationOutputSchema.safeParse(out({ extra: 1 })).success).toBe(false);
  });
  it("rejects a non-null rehearsal when skipped is true", () => {
    expect(simulationOutputSchema.safeParse(out({ skipped: true })).success).toBe(false);
  });
  it("rejects a null rehearsal when skipped is false", () => {
    expect(simulationOutputSchema.safeParse(out({ rehearsal: null })).success).toBe(false);
  });
});
