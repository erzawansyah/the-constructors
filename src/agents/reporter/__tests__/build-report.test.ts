/**
 * Tests for src/agents/reporter/build-report.ts (report-and-review task 3.1).
 * Fixtures are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 * Names verified against fast-check 4.x: fc.assert, fc.property, fc.subarray, fc.boolean.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { buildRunReport } from "../build-report";
import { runReportSchema } from "../schemas";
import type { ReportSource } from "../source";
import {
  emptySelectionSource,
  fullSource,
  skippedRehearsalSource,
  testLiteratureReport,
  testStructuralOutput,
  TEST_GENERATED_AT,
} from "./fixtures";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

describe("buildRunReport", () => {
  it("fills every section for a full source", () => {
    const r = buildRunReport(fullSource(), TEST_GENERATED_AT);
    expect(r.tier).toBe(3);
    expect(r.items.map((i) => i.itemId)).toEqual(["it-1", "it-2", "it-3"]);
    expect(r.items[0].dimensionName).toBe("TEST ONLY Alpha");
    expect(r.reserve.map((i) => i.itemId)).toEqual(["it-4"]);
    expect(r.dropped).toHaveLength(1);
    expect(r.dropped[0]).toMatchObject({ itemRef: "it-5@v1", itemText: "TEST ONLY item five" });
    expect(r.flags).toEqual([
      expect.objectContaining({ itemId: "it-1", flag: "absolute_term", quote: "TEST ONLY quote" }),
    ]);
    expect(r.panel?.items.map((i) => i.itemId)).toEqual(["it-1", "it-2", "it-3"]);
    expect(r.panel?.items[0].c).toBeNull();
    expect(r.structural?.removed.uva).toEqual([
      { itemId: "it-5", metricValues: { partner: "it-3", wto: 0.5 } },
    ]);
    expect(r.rehearsal).toMatchObject({ skipped: false, labelText: "TEST ONLY rehearsal label" });
    expect(r.models).toHaveLength(1);
    expect(r.models[0].calls).toBe(4);
    expect(r.disclaimers.business).toBeNull();
    expect(r.generatedAt).toBe(TEST_GENERATED_AT);
  });

  it("business role carries the business disclaimer key", () => {
    const r = buildRunReport({ ...fullSource(), creatorRole: "business" }, TEST_GENERATED_AT);
    expect(r.disclaimers.business).toBe("business_disclaimer");
  });

  it("skipped rehearsal gives tier 2 and an empty rehearsal section", () => {
    const r = buildRunReport(skippedRehearsalSource(), TEST_GENERATED_AT);
    expect(r.tier).toBe(2);
    expect(r.rehearsal).toEqual({
      skipped: true,
      labelText: null,
      outcome: null,
      personaCount: null,
      converged: null,
      results: null,
    });
    expect(r.evidence[2]).toMatchObject({ evidence: false, skipped: true });
  });

  it("keeps a null nmi.initial as null", () => {
    const base = fullSource();
    const source: ReportSource = {
      ...base,
      structural: {
        attemptId: base.structural!.attemptId,
        output: {
          ...testStructuralOutput(testLiteratureReport()),
          nmi: { initial: null, final: 0.5 },
        },
      },
    };
    expect(buildRunReport(source, TEST_GENERATED_AT).structural?.nmi).toEqual({
      initial: null,
      final: 0.5,
    });
  });

  it("an empty selection gives no items and tier 1", () => {
    const r = buildRunReport(emptySelectionSource(), TEST_GENERATED_AT);
    expect(r.items).toEqual([]);
    expect(r.tier).toBe(1);
  });

  it("lists a dropped row once", () => {
    const r = buildRunReport(fullSource(), TEST_GENERATED_AT);
    expect(r.dropped.filter((d) => d.itemRef === "it-5@v1")).toHaveLength(1);
  });

  // Feature: report-and-review, Property 2: Report totality
  it("Property 2: output parses and survives a JSON round trip", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (skipped, business) => {
        const base = skipped ? skippedRehearsalSource() : fullSource();
        const r = buildRunReport(
          { ...base, creatorRole: business ? "business" : "scientist" },
          TEST_GENERATED_AT,
        );
        expect(runReportSchema.parse(JSON.parse(JSON.stringify(r)))).toEqual(r);
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });

  // Feature: report-and-review, Property 3: Dropped exactness
  it("Property 3: every source dropped row appears once, in order", () => {
    fc.assert(
      fc.property(fc.array(fc.nat({ max: 3 }), { maxLength: 6 }), (versions) => {
        const base = fullSource();
        const dropped = versions.map((v, i) => ({
          ...base.dropped[0],
          item_ref: `it-5@v${v + 1}`,
          reason: `reason-${i}`,
          created_at: `2026-01-01T00:00:0${i}.000Z`,
        }));
        const r = buildRunReport({ ...base, dropped }, TEST_GENERATED_AT);
        expect(r.dropped.map((d) => [d.itemRef, d.reason])).toEqual(
          dropped.map((d) => [d.item_ref, d.reason]),
        );
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });

  // Feature: report-and-review, Property 5: Determinism
  it("Property 5: the same input gives deeply equal reports", () => {
    fc.assert(
      fc.property(fc.boolean(), (skipped) => {
        const make = () => (skipped ? skippedRehearsalSource() : fullSource());
        expect(buildRunReport(make(), TEST_GENERATED_AT)).toEqual(
          buildRunReport(make(), TEST_GENERATED_AT),
        );
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});
