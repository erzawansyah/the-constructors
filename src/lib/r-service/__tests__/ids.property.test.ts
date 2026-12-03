/**
 * Property 2 of structural-and-rehearsal. fast-check names used: fc.assert,
 * fc.property, fc.integer, fc.uniqueArray. Seed is a fixed TEST ONLY constant.
 *
 * **Validates: Requirements FR-STRUCT-21, FR-SIM-20**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fromRItemId, toRItemId } from "../ids";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

describe("item id alias properties", () => {
  // Feature: structural-and-rehearsal, Property 2: R item id alias
  it("Property 2: round trip, valid R identifier, injective over a generated set", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 1_000_000 }), { minLength: 1, maxLength: 30 }),
        (nums) => {
          const ids = nums.map((n) => `it-${n}`);
          const aliases = ids.map(toRItemId);
          ids.forEach((id, i) => {
            expect(fromRItemId(aliases[i])).toBe(id);
            expect(aliases[i]).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
          });
          expect(new Set(aliases).size).toBe(ids.length);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
