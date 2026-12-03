/**
 * Property 5 of content-panel. Names verified against node_modules/fast-check
 * (fc.assert, fc.property, fc.integer, fc.tuple, fc.chain).
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 *
 * The report is a TEST ONLY object holding only the fields `comparisonTargets`
 * reads; it is cast because the full Literature_Report is not needed here.
 *
 * **Validates: Requirements FR-PANEL-09**
 */
import fc from "fast-check";
import { describe, it, expect } from "vitest";

import type { LiteratureReport } from "../../literature/schemas";
import { comparisonTargets } from "../targets";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

function makeReport(dims: number, orbiting: number): LiteratureReport {
  return {
    framework: {
      dimensions: Array.from({ length: dims }, (_, i) => ({
        id: `d${i + 1}`,
        name: `TEST ONLY dimension ${i + 1}`,
        definition: { text: `TEST ONLY dimension definition ${i + 1}` },
      })),
    },
    orbitingConstructs: Array.from({ length: orbiting }, (_, i) => ({
      id: `TEST-ONLY-${i}`,
      name: `TEST ONLY orbiting ${i + 1}`,
      definition: { text: `TEST ONLY orbiting definition ${i + 1}` },
    })),
  } as unknown as LiteratureReport;
}

describe("content-panel targets properties", () => {
  // Feature: content-panel, Property 5: comparison targets
  it("Property 5: own dimension first, no duplicates, count = dimensions + orbiting constructs", () => {
    fc.assert(
      fc.property(
        fc
          .tuple(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 6 }))
          .chain(([dims, orbiting]) =>
            fc.tuple(fc.constant(dims), fc.constant(orbiting), fc.integer({ min: 1, max: dims })),
          ),
        ([dims, orbiting, own]) => {
          const targets = comparisonTargets(makeReport(dims, orbiting), `d${own}`);
          expect(targets).toHaveLength(dims + orbiting);
          expect(targets[0]?.id).toBe(`d${own}`);
          expect(targets[0]?.kind).toBe("own");
          const ids = targets.map((t) => t.id);
          expect(new Set(ids).size).toBe(ids.length);
          expect(targets.filter((t) => t.kind === "own")).toHaveLength(1);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
