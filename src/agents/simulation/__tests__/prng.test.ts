/**
 * prng: fixed-seed sequence and finite normal draws. Values are TEST ONLY.
 * **Validates: Requirements FR-SIM-08**
 */
import { describe, expect, it } from "vitest";
import { deriveSeed, mulberry32, normalPair } from "../prng";

describe("prng", () => {
  it("fixed-seed first values stay the same across runs", () => {
    // TEST ONLY: recorded from the first run of the implementation (seed 12345), not derived by hand.
    const next = mulberry32(12345);
    const got = [next(), next(), next(), next(), next()];
    const recorded = [0.9797282677609473, 0.3067522644996643, 0.484205421525985, 0.817934412509203, 0.5094283693470061];
    got.forEach((v, i) => expect(Math.abs(v - recorded[i]!)).toBeLessThanOrEqual(1e-12));
    expect(deriveSeed(12345, 7, 99)).toBe(4071857703);
  });

  it("normalPair never returns a non-finite value for next() returning 0", () => {
    const [a, b] = normalPair(() => 0);
    expect(Number.isFinite(a)).toBe(true);
    expect(Number.isFinite(b)).toBe(true);
  });
});
