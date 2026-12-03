/**
 * Properties 1 to 3 of content-panel (design.md "Correctness properties").
 * fast-check names verified against node_modules/fast-check (fc.assert,
 * fc.property, fc.integer, fc.array, fc.constantFrom, fc.subarray, fc.chain).
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 *
 * **Validates: Requirements FR-PANEL-17, FR-PANEL-18, FR-PANEL-19, FR-PANEL-21**
 */
import fc from "fast-check";
import { describe, it, expect } from "vitest";

import { chanceAgreement, iCvi, modifiedKappa, tally } from "../indices";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const OPTIONS = ["1", "2", "3", "4"]; // TEST ONLY

/** n in 1..50 and a in 0..n. */
const nAArb = fc
  .integer({ min: 1, max: 50 })
  .chain((n) => fc.tuple(fc.constant(n), fc.integer({ min: 0, max: n })));

describe("content-panel indices properties", () => {
  // Feature: content-panel, Property 1: index ranges and k* bounds
  it("Property 1: I-CVI in [0,1]; Pc in (0,1]; k* at most I-CVI when Pc < 1; A = N gives k* = 1", () => {
    fc.assert(
      fc.property(nAArb, ([n, a]) => {
        const i = iCvi({ a, n, uncertain: 0 });
        expect(i).not.toBeNull();
        expect(i as number).toBeGreaterThanOrEqual(0);
        expect(i as number).toBeLessThanOrEqual(1);
        const pc = chanceAgreement(n, a);
        expect(pc).toBeGreaterThan(0);
        expect(pc).toBeLessThanOrEqual(1);
        const k = modifiedKappa(i as number, pc);
        if (pc < 1) {
          expect(k).not.toBeNull();
          expect(k as number).toBeLessThanOrEqual(i as number);
        }
        if (a === n) {
          expect(modifiedKappa(i as number, pc)).toBe(1);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: content-panel, Property 2: I-CVI monotone in A for fixed N
  it("Property 2: for fixed N, raising A never lowers I-CVI", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }).chain((n) =>
          fc
            .tuple(fc.integer({ min: 0, max: n }), fc.integer({ min: 0, max: n }))
            .map(([x, y]) => ({ n, lo: Math.min(x, y), hi: Math.max(x, y) })),
        ),
        ({ n, lo, hi }) => {
          const low = iCvi({ a: lo, n, uncertain: 0 }) as number;
          const high = iCvi({ a: hi, n, uncertain: 0 }) as number;
          expect(high).toBeGreaterThanOrEqual(low);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: content-panel, Property 3: tally counts
  it("Property 3: tally never counts uncertain as relevant; n follows the rule; uncertain count is exact", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...OPTIONS, "uncertain"), { maxLength: 50 }),
        fc.subarray([...OPTIONS, "uncertain"]),
        fc.constantFrom("count_as_not_relevant", "exclude_from_denominator" as const),
        (answers, relevantList, rule) => {
          const relevant = new Set(relevantList);
          const t = tally(answers, relevant, rule as "count_as_not_relevant" | "exclude_from_denominator");
          const uncertain = answers.filter((x) => x === "uncertain").length;
          const expectedA = answers.filter((x) => x !== "uncertain" && relevant.has(x)).length;
          expect(t.uncertain).toBe(uncertain);
          expect(t.a).toBe(expectedA);
          expect(t.n).toBe(
            rule === "exclude_from_denominator" ? answers.length - uncertain : answers.length,
          );
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
