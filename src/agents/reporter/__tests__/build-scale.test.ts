/**
 * Tests for src/agents/reporter/build-scale.ts (report-and-review task 2.3).
 * Fixtures are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 * Names verified against fast-check 4.x: fc.assert, fc.property, fc.subarray.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { buildDraftScale } from "../build-scale";
import { buildRunReport } from "../build-report";
import { ReporterFailure } from "../errors";
import { buildPoolRecord, type PoolEntry } from "../pool-port";
import type { ReportSource } from "../source";
import {
  fullSource,
  testStructuralOutput,
  testLiteratureReport,
  TEST_GENERATED_AT,
} from "./fixtures";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

/** TypeScript mirror of the database integrity rules (FR-REP-15). */
function mirrorAccepts(scale: ReturnType<typeof buildDraftScale>): boolean {
  const ids = scale.items.map((i) => i.id);
  const names = scale.dimensions.map((d) => d.name);
  return (
    new Set(ids).size === ids.length &&
    new Set(names).size === names.length &&
    scale.items.every((i) => !i.reverse_keyed && names.includes(i.dimension))
  );
}

function withEntries(source: ReportSource, extra: PoolEntry[]): ReportSource {
  const maxSeq = source.pool.maxSeq;
  return {
    ...source,
    pool: buildPoolRecord([
      ...source.pool.entries,
      ...extra.map((e, i) => ({ ...e, seq: maxSeq + 1 + i })),
    ]),
  };
}

const decision = (
  dimensionId: string,
  choice: "drop" | "merge",
  toDimensionId: string | null,
): PoolEntry => ({
  seq: 0,
  kind: "coverage_decision",
  subject: `${dimensionId}#r0`,
  payload: {
    dimensionId,
    choice,
    toDimensionId,
    decidedBy: "creator",
    round: 0,
    stage: "content_panel",
    interruptId: null,
    decisionId: null,
  },
});

describe("buildDraftScale", () => {
  it("builds the full fixture: names not ids, ordered, all forward-keyed", () => {
    const source = fullSource();
    const scale = buildDraftScale(buildRunReport(source, TEST_GENERATED_AT), source);
    expect(scale.items.map((i) => i.id)).toEqual(["it-1", "it-2", "it-3"]);
    expect(scale.items.map((i) => i.dimension)).toEqual([
      "TEST ONLY Alpha",
      "TEST ONLY Alpha",
      "TEST ONLY Beta",
    ]);
    expect(scale.name).toBe("TEST ONLY construct");
    expect(mirrorAccepts(scale)).toBe(true);
  });

  it("excludes a dropped dimension and folds a merged one", () => {
    // d3 dropped (no items); d2 merged into d1: it-3 moves to Alpha, Beta leaves the list.
    const source = withEntries(fullSource(), [
      decision("d3", "drop", null),
      decision("d2", "merge", "d1"),
    ]);
    const scale = buildDraftScale(buildRunReport(source, TEST_GENERATED_AT), source);
    expect(scale.dimensions.map((d) => d.name)).toEqual(["TEST ONLY Alpha"]);
    expect(scale.items.every((i) => i.dimension === "TEST ONLY Alpha")).toBe(true);
    expect(mirrorAccepts(scale)).toBe(true);
  });

  it("throws report_dimension_name_clash for a duplicate dimension name", () => {
    const source = fullSource();
    const report = buildRunReport(source, TEST_GENERATED_AT);
    report.framework.dimensions[1].name = report.framework.dimensions[0].name;
    expect(() => buildDraftScale(report, source)).toThrow(ReporterFailure);
    try {
      buildDraftScale(report, source);
    } catch (e) {
      expect((e as ReporterFailure).code).toBe("report_dimension_name_clash");
      expect((e as ReporterFailure).copyKey).toBe("pipeline_run.failed_generic");
    }
  });

  // Feature: report-and-review, Property 4: Draft scale content
  it("Property 4: items are exactly the selected items and satisfy the integrity mirror", () => {
    fc.assert(
      fc.property(fc.subarray(["it-1", "it-2", "it-3"], { minLength: 1 }), (selected) => {
        const base = fullSource();
        const source: ReportSource = {
          ...base,
          structural: {
            attemptId: base.structural!.attemptId,
            output: testStructuralOutput(testLiteratureReport(), selected),
          },
        };
        const scale = buildDraftScale(buildRunReport(source, TEST_GENERATED_AT), source);
        expect(scale.items.map((i) => i.id).sort()).toEqual([...selected].sort());
        expect(scale.items.every((i) => i.reverse_keyed === false)).toBe(true);
        expect(mirrorAccepts(scale)).toBe(true);
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});
