/**
 * Property 6 of structural-and-rehearsal. fast-check names used: fc.assert,
 * fc.property, fc.integer, fc.double, fc.option, fc.record, fc.array,
 * fc.uniqueArray, fc.constantFrom. Seed is a fixed TEST ONLY constant. The
 * comparator below is written from the definitions, not copied from the code.
 *
 * **Validates: Requirements FR-STRUCT-31, FR-STRUCT-32, FR-STRUCT-33, FR-STRUCT-34**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  selectFinal,
  type SelectionCandidate,
  type SelectionCriterion,
} from "../selection";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const DIMS = ["d1", "d2", "d3"]; // TEST ONLY
const CRITERIA: readonly SelectionCriterion[] = [
  "i_cvi",
  "kappa_star",
  "stability",
  "attribute_flags",
];

// Coarse grid so ties happen often.
const score = fc.option(fc.integer({ min: 0, max: 3 }).map((n) => n / 4), { nil: null });

const caseArb = fc
  .record({
    n: fc.integer({ min: 0, max: 14 }),
    target: fc.integer({ min: 1, max: 5 }),
    order: fc.uniqueArray(fc.constantFrom(...CRITERIA), { minLength: 1, maxLength: 4 }),
  })
  .chain(({ n, target, order }) =>
    fc.record({
      target: fc.constant(target),
      order: fc.constant(order),
      rows: fc.array(
        fc.record({
          dimensionId: fc.constantFrom(...DIMS),
          iCvi: score,
          kappaStar: score,
          stability: score,
          attributeFlagCount: fc.integer({ min: 0, max: 2 }),
          shuffleKey: fc.integer(),
        }),
        { minLength: n, maxLength: n },
      ),
    }),
  );

/** Independent comparator: negative when a ranks before b. */
function expected(
  order: readonly SelectionCriterion[],
  a: SelectionCandidate,
  b: SelectionCandidate,
): number {
  const hi = (x: number | null, y: number | null): number =>
    x === y ? 0 : x === null ? 1 : y === null ? -1 : x > y ? -1 : 1;
  for (const c of order) {
    const d =
      c === "i_cvi"
        ? hi(a.iCvi, b.iCvi)
        : c === "kappa_star"
          ? hi(a.kappaStar, b.kappaStar)
          : c === "stability"
            ? hi(a.stability, b.stability)
            : Math.sign(a.attributeFlagCount - b.attributeFlagCount);
    if (d !== 0) return d;
  }
  return Number(a.itemId.slice(3)) < Number(b.itemId.slice(3)) ? -1 : 1;
}

describe("selection properties", () => {
  // Feature: structural-and-rehearsal, Property 6: Selection
  it("Property 6: size, partition, permutation invariance, ranking and null last", () => {
    fc.assert(
      fc.property(caseArb, ({ target, order, rows }) => {
        const candidates: SelectionCandidate[] = rows.map((r, i) => ({
          itemId: `it-${i + 1}`,
          dimensionId: r.dimensionId,
          iCvi: r.iCvi,
          kappaStar: r.kappaStar,
          stability: r.stability,
          attributeFlagCount: r.attributeFlagCount,
        }));
        const res = selectFinal({ candidates, dimensionOrder: DIMS, order, target });

        for (const dim of res.dimensions) {
          const inDim = candidates.filter((c) => c.dimensionId === dim.dimensionId);
          expect(dim.selected.length).toBe(Math.min(target, inDim.length));
          const union = [...dim.selected, ...dim.reserve];
          expect(new Set(union).size).toBe(union.length);
          expect([...union].sort()).toEqual(inDim.map((c) => c.itemId).sort());
          expect(dim.ranking.map((c) => c.itemId)).toEqual(union);
          for (let i = 0; i < dim.ranking.length; i++) {
            for (let j = i + 1; j < dim.ranking.length; j++) {
              expect(expected(order, dim.ranking[i], dim.ranking[j])).toBeLessThan(0);
            }
          }
        }
        // Dimensions with candidates all appear, in dimensionOrder.
        const present = DIMS.filter((d) => candidates.some((c) => c.dimensionId === d));
        expect(res.dimensions.map((d) => d.dimensionId)).toEqual(present);

        const permuted = candidates
          .map((c, i) => ({ c, k: rows[i].shuffleKey }))
          .sort((x, y) => x.k - y.k)
          .map((x) => x.c);
        expect(selectFinal({ candidates: permuted, dimensionOrder: DIMS, order, target })).toEqual(
          res,
        );
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
