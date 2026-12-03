/**
 * Property 12 of structural-and-rehearsal, plus the no-digit check.
 * fast-check names used: fc.assert, fc.property, fc.double, fc.stringMatching, fc.array. Seed fixed, values TEST ONLY.
 * **Validates: Requirements FR-SIM-14**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bandOf, describePersona } from "../persona-text";

const SEED = 20260101; // TEST ONLY
const RUNS = 100; // TEST ONLY
const RANK = { low: 0, mid: 1, high: 2 } as const;
const num = (min: number, max: number) => fc.double({ min, max, noNaN: true });

describe("persona-text", () => {
  // Feature: structural-and-rehearsal, Property 12: Band
  it("Property 12: bandOf is monotone and the bands partition the line", () => {
    fc.assert(
      fc.property(num(-50, 50), num(-50, 50), num(-50, 50), num(0.1, 10), num(-3, 3), num(0.001, 3), (v1, v2, mean, sd, cutLow, gap) => {
        const cutHigh = cutLow + gap;
        const [lo, hi] = v1 <= v2 ? [v1, v2] : [v2, v1];
        expect(RANK[bandOf(lo, mean, sd, cutLow, cutHigh)]).toBeLessThanOrEqual(RANK[bandOf(hi, mean, sd, cutLow, cutHigh)]);
        const b = bandOf(v1, mean, sd, cutLow, cutHigh);
        const z = (v1 - mean) / sd;
        expect(b).toBe(z < cutLow ? "low" : z > cutHigh ? "high" : "mid");
      }),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  it("the description holds no digit added by code", () => {
    fc.assert(
      fc.property(
        fc.array(fc.stringMatching(/^[A-Za-z ]{1,20}[A-Za-z]$/), { minLength: 1, maxLength: 5 }),
        fc.array(num(-5, 5), { minLength: 5, maxLength: 5 }),
        (defs, values) => {
          const dimensions = defs.map((definition, i) => ({ id: `d${i}`, definition }));
          const latent: Record<string, number> = {};
          dimensions.forEach((d, i) => (latent[d.id] = values[i]!));
          const lines = describePersona({
            latent,
            dimensions,
            mean: 0,
            sd: 1,
            cutLow: -0.5,
            cutHigh: 0.5,
            bandText: { low: "TEST ONLY low text", mid: "TEST ONLY mid text", high: "TEST ONLY high text" },
          });
          expect(lines).toHaveLength(dimensions.length);
          for (const line of lines) expect(line).not.toMatch(/\d/);
        },
      ),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  it("a missing latent value throws", () => {
    expect(() =>
      describePersona({
        latent: {}, dimensions: [{ id: "d", definition: "x" }], mean: 0, sd: 1, cutLow: -1, cutHigh: 1,
        bandText: { low: "a", mid: "b", high: "c" },
      }),
    ).toThrow(/missing/);
  });
});
