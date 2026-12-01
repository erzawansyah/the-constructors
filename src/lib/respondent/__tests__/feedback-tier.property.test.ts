// Feature: ui-shell, Property 3: Exactly one feedback tier
/**
 * Property 3 (Requirements 9.6, 9.7). For every Comparison_Count >= 0 and
 * every pair of boundaries with tier2Min <= tier3Min, `selectFeedbackTier`
 * returns exactly one of 1, 2, 3, matching the Glossary Feedback_Tier
 * definition: tier 1 below tier2Min, tier 2 in [tier2Min, tier3Min), tier 3
 * at or above tier3Min.
 *
 * The oracle evaluates the three Glossary predicates independently and
 * requires exactly one to hold, then requires the function to return that
 * tier. Counts are drawn either freely or near a boundary (offset -2..+2) so
 * the boundary values are hit often. Equal boundaries (empty tier 2) are
 * generated too.
 *
 * All boundary values are TEST ONLY generated integers, not owner decisions.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { selectFeedbackTier } from "../feedback";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 500; // TEST ONLY

/** TEST ONLY boundaries: tier2Min <= tier3Min, both non-negative integers. */
const boundariesArb = fc
  .tuple(fc.nat({ max: 1000 }), fc.nat({ max: 1000 }))
  .map(([a, b]) => ({ tier2Min: Math.min(a, b), tier3Min: Math.max(a, b) }));

const caseArb = boundariesArb.chain(({ tier2Min, tier3Min }) =>
  fc
    .oneof(
      fc.nat({ max: 2000 }),
      fc
        .tuple(fc.constantFrom(tier2Min, tier3Min), fc.integer({ min: -2, max: 2 }))
        .map(([base, offset]) => Math.max(0, base + offset)),
    )
    .map((comparisonCount) => ({ comparisonCount, tier2Min, tier3Min })),
);

describe("Feature: ui-shell, Property 3: Exactly one feedback tier", () => {
  it("returns exactly the one tier whose Glossary range contains the count", () => {
    fc.assert(
      fc.property(caseArb, ({ comparisonCount, tier2Min, tier3Min }) => {
        const inTier1 = comparisonCount < tier2Min;
        const inTier2 = comparisonCount >= tier2Min && comparisonCount < tier3Min;
        const inTier3 = comparisonCount >= tier3Min;
        const matching = [inTier1, inTier2, inTier3].filter(Boolean).length;
        expect(matching).toBe(1);

        const expected = inTier1 ? 1 : inTier2 ? 2 : 3;
        const tier = selectFeedbackTier(comparisonCount, tier2Min, tier3Min);
        expect([1, 2, 3]).toContain(tier);
        expect(tier).toBe(expected);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
