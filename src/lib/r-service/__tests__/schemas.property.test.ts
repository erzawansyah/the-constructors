/**
 * Property 1 of structural-and-rehearsal. fast-check names used (verified
 * against the installed package): fc.assert, fc.property, fc.double,
 * fc.integer, fc.array, fc.dictionary, fc.option, fc.record, fc.constantFrom,
 * fc.string, fc.oneof, fc.constant. Seed is a fixed TEST ONLY constant.
 *
 * **Validates: Requirements FR-STRUCT-09**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cfaResponseSchema, egaResponseSchema } from "../schemas";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

/** Finite, never -0 (JSON writes -0 as 0). */
const finite = fc
  .double({ noNaN: true, noDefaultInfinity: true })
  .map((x) => (x === 0 ? 0 : x));
const nullableNum = fc.option(finite, { nil: null });
const rId = fc.integer({ min: 1, max: 500 }).map((n) => `it_${n}`);
const ids = fc.array(rId, { maxLength: 6 });
const scoreMap = (v: fc.Arbitrary<number | null>) =>
  fc.dictionary(rId, v, { maxKeys: 6 });
const text = fc.string({ maxLength: 20 });

const egaArb = fc.record({
  status: fc.constant("success" as const),
  uva: fc.record({
    removed_items: ids,
    removed_wto_scores: fc.dictionary(
      rId,
      fc.record({
        redundant_with: fc.option(rId, { nil: null }),
        wto: nullableNum,
      }),
      { maxKeys: 6 },
    ),
    reason: text,
    last_pass_discarded: fc.boolean(),
  }),
  bootega: fc.record({
    removed_items: ids,
    removed_stability_scores: scoreMap(nullableNum),
    reason: text,
    stability_per_item: scoreMap(nullableNum),
  }),
  retained_items: ids,
  nmi: fc.record({ initial: nullableNum, final: nullableNum }),
});

const cfaSuccessArb = fc.record({
  status: fc.constant("success" as const),
  fit_variant: fc.constantFrom("scaled_robust" as const, "standard" as const),
  fit_indices: fc.record({
    chisq: nullableNum,
    df: nullableNum,
    pvalue: nullableNum,
    cfi: nullableNum,
    tli: nullableNum,
    rmsea: nullableNum,
    rmsea_ci_lower: nullableNum,
    rmsea_ci_upper: nullableNum,
    srmr: nullableNum,
  }),
  loadings: fc.dictionary(
    fc.constantFrom("F1", "F2", "F3"),
    scoreMap(nullableNum),
    {
      maxKeys: 3,
    },
  ),
  factor_correlations: fc.dictionary(
    fc.constantFrom("F1_F2", "F2_F1", "F1_F3", "F3_F2"),
    nullableNum,
  ),
  warnings: fc.array(text, { maxLength: 3 }),
});

const cfaWarningArb = fc.record({
  status: fc.constant("warning" as const),
  message: text,
  partial_fit_indices: fc.dictionary(
    fc.constantFrom("chisq", "cfi", "rmsea"),
    nullableNum,
  ),
  lavaan_warnings: fc.array(text, { maxLength: 3 }),
});

describe("r-service schemas properties", () => {
  // Feature: structural-and-rehearsal, Property 1: R response round trip
  it("Property 1: parse(JSON round trip of x) equals x for /ega and /cfa responses", () => {
    const arb = fc.oneof(
      egaArb.map((x) => ({ kind: "ega" as const, x })),
      cfaSuccessArb.map((x) => ({ kind: "cfa" as const, x })),
      cfaWarningArb.map((x) => ({ kind: "cfa" as const, x })),
    );
    fc.assert(
      fc.property(arb, (c) => {
        const wire: unknown = JSON.parse(JSON.stringify(c.x));
        if (c.kind === "ega") {
          expect(egaResponseSchema.parse(wire)).toEqual(c.x);
        } else {
          expect(cfaResponseSchema.parse(wire)).toEqual(c.x);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
