/**
 * Feature: item-pool, Property 5: Pool_Plan counts sum to each Pool_Target, every count at least 1,
 * spread at most 1.
 * fast-check names used (checked against node_modules/fast-check/lib/fast-check.d.ts):
 * fc.assert, fc.property, fc.array, fc.integer, fc.double, fc.constantFrom, fc.record.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing agent property tests.
 *
 * **Validates: Requirements FR-ITEM-4.3**
 */
import fc from "fast-check";
import { describe, it, expect } from "vitest";

import { planPool } from "../plan";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const dimensionsArb = fc
  .array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 6 })
  .map((sizes) =>
    sizes.map((n, d) => ({
      id: `d${d}`,
      indicatorIds: Array.from({ length: n }, (_, i) => `d${d}-i${i}`),
    })),
  );

describe("item-pool plan properties", () => {
  // Feature: item-pool, Property 5: Pool_Plan counts
  it("Property 5: counts sum to the pool target, are at least 1 and differ by at most 1", () => {
    fc.assert(
      fc.property(
        dimensionsArb,
        fc.integer({ min: 1, max: 40 }),
        fc.double({ min: 0.1, max: 5, noNaN: true }),
        fc.constantFrom("ceil", "floor", "round" as const),
        (dimensions, targetPerDimension, multiplier, rounding) => {
          const plan = planPool({
            dimensions,
            targetPerDimension,
            multiplier,
            rounding: rounding as "ceil" | "floor" | "round",
          });
          let total = 0;
          plan.dimensions.forEach((planned, idx) => {
            const counts = planned.indicators.map((i) => i.count);
            expect(counts.reduce((a, b) => a + b, 0)).toBe(planned.poolTarget);
            expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
            expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
            expect(planned.indicators.map((i) => i.indicatorId)).toEqual(
              dimensions[idx]?.indicatorIds,
            );
            total += planned.poolTarget;
          });
          expect(plan.total).toBe(total);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
