/**
 * Property 4 of content-panel. Names verified against node_modules/fast-check
 * (fc.assert, fc.property, fc.integer, fc.constantFrom, fc.option, fc.record).
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 * Values sit on a 0.1 grid so ties with a threshold are common.
 *
 * **Validates: Requirements FR-PANEL-24, FR-PANEL-25**
 */
import fc from "fast-check";
import { describe, it, expect } from "vitest";

import { panelVerdict, type Comparison } from "../verdict";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY

const gridArb = fc.integer({ min: 0, max: 10 }).map((x) => x / 10);
const nullableGridArb = fc.option(gridArb, { nil: null });
const cmpArb = fc.constantFrom<Comparison>("gte", "gt");

const meets = (v: number, t: number, c: Comparison) => (c === "gte" ? v >= t : v > t);

describe("content-panel verdict properties", () => {
  // Feature: content-panel, Property 4: panelVerdict
  it("Property 4: pass iff every criterion meets its threshold; failed empty iff pass; n = 0 gives only no_valid_ratings", () => {
    fc.assert(
      fc.property(
        fc.record({
          iCvi: nullableGridArb,
          kappaStar: nullableGridArb,
          n: fc.integer({ min: 0, max: 8 }),
          pc: fc.option(fc.constantFrom(0.25, 0.5, 1), { nil: null }),
        }),
        fc.record({
          iCvi: gridArb,
          iCviCmp: cmpArb,
          kappaStar: gridArb,
          kappaStarCmp: cmpArb,
        }),
        (v, t) => {
          const r = panelVerdict(v, t);
          expect(r.verdict === "pass").toBe(r.failed.length === 0);
          if (v.n === 0) {
            expect(r.verdict).toBe("fail");
            expect(r.failed).toEqual(["no_valid_ratings"]);
            return;
          }
          const iOk = v.iCvi !== null && meets(v.iCvi, t.iCvi, t.iCviCmp);
          const kOk =
            v.pc !== 1 && v.kappaStar !== null && meets(v.kappaStar, t.kappaStar, t.kappaStarCmp);
          const expectPass = v.pc !== 1 && iOk && kOk;
          expect(r.verdict).toBe(expectPass ? "pass" : "fail");
          expect(r.failed).not.toContain("no_valid_ratings");
          if (v.pc === 1) expect(r.failed).toContain("kappa_star_undefined");
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
