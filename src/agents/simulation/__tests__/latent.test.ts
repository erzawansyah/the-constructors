/** latent: admissibility, k = 1, determinism. Values are TEST ONLY. **Validates: Requirements FR-SIM-07, FR-SIM-08, FR-SIM-09** */
import { describe, expect, it } from "vitest";
import { sampleLatent } from "../latent";

const base = { seed: 20260101, count: 5, mean: 0, sd: 1 }; // TEST ONLY

describe("sampleLatent", () => {
  it("inadmissible correlation names the bound", () => {
    // k = 3: need -0.5 < r < 1
    expect(() => sampleLatent({ ...base, dimensionIds: ["a", "b", "c"], correlation: -0.5 })).toThrow(
      /not admissible for 3 dimensions: need -0.5 < r < 1/,
    );
    expect(() => sampleLatent({ ...base, dimensionIds: ["a", "b"], correlation: 1 })).toThrow(RangeError);
  });

  it("k = 1 ignores the correlation", () => {
    const a = sampleLatent({ ...base, dimensionIds: ["a"], correlation: 5 });
    const b = sampleLatent({ ...base, dimensionIds: ["a"], correlation: 0 });
    expect(a).toEqual(b);
    expect(a).toHaveLength(5);
  });

  it("same seed gives the same vectors", () => {
    const args = { ...base, dimensionIds: ["a", "b"], correlation: 0.3 };
    expect(sampleLatent(args)).toEqual(sampleLatent(args));
  });
});
