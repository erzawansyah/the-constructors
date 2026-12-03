import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { searchTerm } from "../search-term";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY

describe("searchTerm properties", () => {
  // Feature: catalog-respondent, Property 4: no edge whitespace and at most max code points
  it("no edge whitespace and at most max code points", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), fc.integer({ min: 1, max: 40 }), (q, max) => {
        const out = searchTerm(q, max);
        expect(out).toBe(out.trim());
        expect(Array.from(out).length).toBeLessThanOrEqual(max);
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});
