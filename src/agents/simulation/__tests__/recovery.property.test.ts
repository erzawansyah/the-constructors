/**
 * Property 13 of structural-and-rehearsal plus examples.
 * fast-check names used: fc.assert, fc.property, fc.array, fc.record, fc.constantFrom, fc.double, fc.option. Seed fixed, values TEST ONLY.
 * No fit cut-off is asserted; fit indices are TEST ONLY nulls.
 * **Validates: Requirements FR-SIM-23**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CfaSuccess } from "../../../lib/r-service/schemas";
import { recoveryCheck } from "../recovery";

const SEED = 20260101; // TEST ONLY
const RUNS = 100; // TEST ONLY

function cfa(loadings: CfaSuccess["loadings"], factor_correlations: CfaSuccess["factor_correlations"]): CfaSuccess {
  return {
    status: "success",
    fit_variant: "standard",
    fit_indices: { chisq: null, df: null, pvalue: null, cfi: null, tli: null, rmsea: null, rmsea_ci_lower: null, rmsea_ci_upper: null, srmr: null },
    loadings,
    factor_correlations,
    warnings: [],
  };
}

describe("recoveryCheck", () => {
  // Feature: structural-and-rehearsal, Property 13: Recovery
  it("Property 13: counts, null handling and pair key order", () => {
    const loadingArb = fc.option(fc.double({ min: -1, max: 1, noNaN: true }), { nil: null });
    fc.assert(
      fc.property(
        fc.array(fc.record({ loading: loadingArb, byRId: fc.boolean() }), { minLength: 1, maxLength: 12 }),
        fc.double({ min: -0.9, max: 0.9, noNaN: true }),
        fc.option(fc.double({ min: -1, max: 1, noNaN: true }), { nil: null }),
        fc.boolean(),
        (specs, planted, est, reversed) => {
          const itemDimension: Record<string, string> = {};
          const row: Record<string, number | null> = {};
          specs.forEach((s, i) => {
            const id = `it-${i + 1}`;
            itemDimension[id] = "d1";
            row[s.byRId ? `it_${i + 1}` : id] = s.loading;
          });
          const key = reversed ? "d2_d1" : "d1_d2";
          const out = recoveryCheck({
            cfa: cfa({ d1: row }, { [key]: est }),
            itemDimension,
            dimensionIds: ["d1", "d2"],
            plantedCorrelation: planted,
          });
          expect(out.itemCount).toBe(specs.length);
          expect(out.loadingsPositive).toBeGreaterThanOrEqual(0);
          expect(out.loadingsPositive).toBeLessThanOrEqual(out.itemCount);
          out.items.forEach((it, i) => {
            const l = specs[i]!.loading;
            expect(it.loading).toBe(l);
            expect(it.positive).toBe(l === null ? null : l > 0);
          });
          expect(out.loadingsPositive).toBe(specs.filter((s) => s.loading !== null && s.loading > 0).length);
          expect(out.pairs).toHaveLength(1);
          expect(out.pairs[0]!.estimated).toBe(est);
          if (est === null) expect(out.pairs[0]!.absDiff).toBeNull();
          else expect(Math.abs(out.pairs[0]!.absDiff! - Math.abs(est - planted))).toBeLessThanOrEqual(1e-12);
        },
      ),
      { seed: SEED, numRuns: RUNS, verbose: true },
    );
  });

  it("a loading of 0 is not positive", () => {
    const out = recoveryCheck({ cfa: cfa({ d1: { it_1: 0 } }, {}), itemDimension: { "it-1": "d1" }, dimensionIds: ["d1"], plantedCorrelation: 0.3 });
    expect(out.items[0]).toMatchObject({ loading: 0, positive: false });
    expect(out.loadingsPositive).toBe(0);
  });

  it("a missing pair gives null, not 0", () => {
    const out = recoveryCheck({ cfa: cfa({}, {}), itemDimension: { "it-1": "d1" }, dimensionIds: ["d1", "d2"], plantedCorrelation: 0.3 });
    expect(out.pairs[0]).toMatchObject({ estimated: null, absDiff: null });
    expect(out.items[0]).toMatchObject({ loading: null, positive: null });
  });
});
