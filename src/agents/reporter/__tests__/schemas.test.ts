/**
 * Tests for src/agents/reporter/schemas.ts (report-and-review task 2.2).
 * All fixture values are TEST ONLY.
 */
import { describe, expect, it } from "vitest";

import {
  draftScaleSchema,
  reporterOutputSchema,
  runReportSchema,
  rehearsalResultsSchema,
} from "../schemas";
import { TEST_ONLY_RUN_REPORT, TEST_SCALE_ID } from "./fixtures";

const report = () => structuredClone(TEST_ONLY_RUN_REPORT);

const draft = () => ({
  name: "TEST ONLY n",
  construct_name: "TEST ONLY n",
  items: [
    {
      id: "it-1",
      text: "TEST ONLY t",
      dimension: "TEST ONLY Alpha",
      reverse_keyed: false,
      origin: "ai_initial",
      indicator_id: "d1.i1",
    },
  ],
  dimensions: [{ name: "TEST ONLY Alpha", definition: "TEST ONLY d", indicators: [] }],
  response_format: {
    min_option: 1,
    max_option: 2,
    options: [{ value: 1, label: "TEST ONLY a" }],
  },
  construct_framework: { a: 1 },
});

describe("runReportSchema", () => {
  it("parses the full TEST ONLY report and survives a JSON round trip", () => {
    const parsed = runReportSchema.parse(report());
    expect(runReportSchema.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });

  it("rejects an extra key at the top level and in a nested object", () => {
    expect(runReportSchema.safeParse({ ...report(), extra: 1 }).success).toBe(false);
    const nested = report();
    (nested.brief as Record<string, unknown>).extra = 1;
    expect(runReportSchema.safeParse(nested).success).toBe(false);
  });

  it("rejects tier 4", () => {
    expect(runReportSchema.safeParse({ ...report(), tier: 4 }).success).toBe(false);
    expect(
      reporterOutputSchema.safeParse({ report: report(), scaleId: TEST_SCALE_ID, validityTier: 4 })
        .success,
    ).toBe(false);
  });

  it("accepts the optional Literature_Report fields present and absent", () => {
    const withAll = report();
    withAll.framework.revisedAfterTheory = true;
    withAll.existingScales.found = [
      {
        id: "s1",
        name: "TEST ONLY scale",
        constructMeasured: "TEST ONLY",
        note: "TEST ONLY note",
        workKey: "w-1",
        doi: null,
        doiStatus: "unverified",
        crossrefTitle: null,
        licenseStatus: "unknown",
        catalogScaleId: null,
        match: "uncertain",
      },
    ];
    const alt = { text: "TEST ONLY", citations: [], modelKnowledge: true, emptySearchBasis: [] };
    withAll.theoryChoices = [
      {
        id: "c1",
        point: "TEST ONLY",
        alternatives: [alt, alt],
        briefField: "time_frame",
        briefAlternativeIndex: 0,
        resolution: {
          by: "committee",
          alternativeIndex: 0,
          decisionId: TEST_SCALE_ID,
          followedBrief: true,
          rationale: "TEST ONLY why",
        },
      },
    ];
    expect(runReportSchema.safeParse(withAll).success).toBe(true);

    const without = report();
    without.theoryChoices = [
      {
        id: "c1",
        point: "TEST ONLY",
        alternatives: [alt, alt],
        resolution: { by: "creator", alternativeIndex: 1, interruptId: TEST_SCALE_ID },
      },
    ];
    expect(runReportSchema.safeParse(without).success).toBe(true);
  });

  it("requires c and d to be null", () => {
    const r = report();
    (r.panel!.items[0] as Record<string, unknown>).c = 0;
    expect(runReportSchema.safeParse(r).success).toBe(false);
  });
});

describe("draftScaleSchema", () => {
  it("accepts a valid draft", () => {
    expect(draftScaleSchema.safeParse(draft()).success).toBe(true);
  });

  it("rejects reverse_keyed true and an extra key", () => {
    const d = draft();
    (d.items[0] as Record<string, unknown>).reverse_keyed = true;
    expect(draftScaleSchema.safeParse(d).success).toBe(false);
    expect(draftScaleSchema.safeParse({ ...draft(), extra: 1 }).success).toBe(false);
  });
});

describe("rehearsalResultsSchema", () => {
  it("is the simulation schema: a cfa_error result with null recovery parses", () => {
    expect(
      rehearsalResultsSchema.safeParse({
        outcome: "cfa_error",
        cfa: { status: "error", message: "TEST ONLY", requestId: null },
        recovery: null,
        planted: {
          itemDimension: {},
          correlation: 0.3,
          mean: 0,
          sd: 1,
          distribution: "normal",
          sampling_seed: 1,
        },
        personaCount: 5,
        modelId: "TEST ONLY model",
        itemIdMap: {},
      }).success,
    ).toBe(true);
  });
});
