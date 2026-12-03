/**
 * Property 6 of content-panel plus examples for the strict output schema.
 * fast-check names verified against node_modules/fast-check (fc.assert,
 * fc.property, fc.oneof, fc.record, fc.integer, fc.double, fc.string,
 * fc.option, fc.constantFrom, fc.array, fc.constant).
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 *
 * **Validates: Requirements FR-PANEL-13, FR-PANEL-37, FR-PANEL-38**
 */
import fc from "fast-check";
import { describe, it, expect } from "vitest";

import {
  contentPanelOutputSchema,
  panelRatingPayloadSchema,
  type PanelRatingPayload,
} from "../schemas";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const itemIdArb = fc.integer({ min: 1, max: 1_000_000 }).map((n) => `it-${n}`);
const versionArb = fc.integer({ min: 1, max: 20 });
const roundArb = fc.integer({ min: 0, max: 20 });
const countArb = fc.integer({ min: 0, max: 50 });
const textArb = fc.string({ minLength: 1, maxLength: 20 });
const unitArb = fc.double({ min: 0, max: 1, noNaN: true }).map((x) => (x === 0 ? 0 : x));
const cmpArb = fc.constantFrom("gte" as const, "gt" as const);

const judgeArb = fc.record({
  judgeId: textArb,
  vendor: textArb,
  modelId: textArb,
  itemId: itemIdArb,
  version: versionArb,
});

const payloadArb: fc.Arbitrary<PanelRatingPayload> = fc.oneof(
  fc
    .tuple(judgeArb, textArb, roundArb)
    .map(([j, answer, round]) => ({ criterion: "relevance" as const, ...j, answer, round })),
  fc.tuple(judgeArb, textArb, textArb, roundArb).map(([j, targetId, answer, round]) => ({
    criterion: "distinctiveness" as const,
    ...j,
    targetId,
    answer,
    round,
  })),
  fc
    .record({
      criterion: fc.constant("verdict" as const),
      itemId: itemIdArb,
      version: versionArb,
      round: roundArb,
      a: countArb,
      n: countArb,
      uncertain: countArb,
      uncertainRule: fc.constantFrom(
        "count_as_not_relevant" as const,
        "exclude_from_denominator" as const,
      ),
      iCvi: fc.option(unitArb, { nil: null }),
      pc: fc.option(unitArb, { nil: null }),
      kappaStar: fc.option(unitArb, { nil: null }),
      thresholds: fc.record({
        iCvi: unitArb,
        iCviCmp: cmpArb,
        kappaStar: unitArb,
        kappaStarCmp: cmpArb,
      }),
      verdict: fc.constantFrom("pass" as const, "fail" as const),
      failed: fc.array(textArb, { maxLength: 3 }),
    }),
);

describe("content-panel schemas properties", () => {
  // Feature: content-panel, Property 6: panel_rating payload round trip
  it("Property 6: serialize, parse, equal", () => {
    fc.assert(
      fc.property(payloadArb, (payload) => {
        const parsed = panelRatingPayloadSchema.parse(JSON.parse(JSON.stringify(payload)));
        expect(parsed).toEqual(payload);
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});

describe("contentPanelOutputSchema strictness", () => {
  /** TEST ONLY: the report and format are left invalid on purpose; the
   * assertions look only at the issues for the keys under test. */
  const base = {
    round: 0,
    items: [
      {
        itemId: "it-1",
        version: 1,
        a: 2,
        n: 2,
        uncertain: 0,
        iCvi: 1,
        kappaStar: 1,
        c: null,
        d: null,
        verdict: "pass",
        failed: [],
        dropped: false,
      },
    ],
  };

  function issuesOf(value: unknown) {
    const r = contentPanelOutputSchema.safeParse(value);
    expect(r.success).toBe(false);
    return r.success ? [] : r.error.issues;
  }

  it("rejects an extra top-level key", () => {
    const issues = issuesOf({ ...base, extra: 1 });
    expect(issues.some((i) => i.code === "unrecognized_keys" && i.path.length === 0)).toBe(true);
  });

  it("rejects an extra key inside an item", () => {
    const issues = issuesOf({ ...base, items: [{ ...base.items[0], extra: 1 }] });
    expect(
      issues.some(
        (i) => i.code === "unrecognized_keys" && i.path.join(".") === "items.0",
      ),
    ).toBe(true);
  });

  it("rejects a non-null c", () => {
    const issues = issuesOf({ ...base, items: [{ ...base.items[0], c: 0.5 }] });
    expect(issues.some((i) => i.path.join(".") === "items.0.c")).toBe(true);
  });

  it("rejects a non-null d", () => {
    const issues = issuesOf({ ...base, items: [{ ...base.items[0], d: 0.5 }] });
    expect(issues.some((i) => i.path.join(".") === "items.0.d")).toBe(true);
  });

  it("accepts null c and d at the item level", () => {
    const issues = issuesOf(base);
    expect(issues.some((i) => /^items\.0\.[cd]$/.test(i.path.join(".")))).toBe(false);
  });
});
