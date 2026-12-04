/** Structural schema tests. Values are TEST ONLY. */
import { describe, expect, it } from "vitest";

import {
  resultSubject,
  selectionPayloadSchema,
  selectionSubject,
  structuralOutputSchema,
  structuralResultPayloadSchema,
} from "../schemas";

const resultPayload = () => ({
  round: 0,
  configHash: "abc",
  embedding: {
    provider: "test-provider",
    model: "test-model",
    dimensions: 3,
    batchCount: 1,
    latencyMs: 5,
    tokenUsage: { inputTokens: 10 },
  },
  rCall: { durationMs: 7 },
  itemIds: ["it-1", "it-2"],
  intendedDimensions: [0, 1],
  response: {
    status: "success" as const,
    uva: { removed_items: [], removed_wto_scores: {}, reason: "r", last_pass_discarded: false },
    bootega: {
      removed_items: [],
      removed_stability_scores: {},
      reason: "r",
      stability_per_item: { "it-1": 0.5, "it-2": null },
    },
    retained_items: ["it-1", "it-2"],
    nmi: { initial: null, final: 0.5 },
  },
});

const selectionPayload = () => ({
  round: 1,
  order: ["i_cvi", "attribute_flags"] as ("i_cvi" | "attribute_flags")[],
  target: 2,
  dimensions: [
    {
      dimensionId: "d1",
      selected: ["it-1"],
      reserve: ["it-2"],
      ranking: [
        { itemId: "it-1", iCvi: 0.5, kappaStar: null, stability: 0.9, attributeFlagCount: 0 },
        { itemId: "it-2", iCvi: null, kappaStar: null, stability: null, attributeFlagCount: 1 },
      ],
    },
  ],
});

describe("structural subjects", () => {
  it("builds ega#r<round> and final#r<round>", () => {
    expect(resultSubject(0)).toBe("ega#r0");
    expect(selectionSubject(2)).toBe("final#r2");
  });
});

describe("structural payload schemas", () => {
  it("the result payload round trips", () => {
    const p = structuralResultPayloadSchema.parse(resultPayload());
    expect(structuralResultPayloadSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it("the selection payload round trips", () => {
    const p = selectionPayloadSchema.parse(selectionPayload());
    expect(selectionPayloadSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it("both payload schemas reject an extra key", () => {
    expect(
      structuralResultPayloadSchema.safeParse({ ...resultPayload(), extra: 1 }).success,
    ).toBe(false);
    expect(selectionPayloadSchema.safeParse({ ...selectionPayload(), extra: 1 }).success).toBe(
      false,
    );
  });

  it("the selection payload rejects an unknown criterion and an empty order", () => {
    expect(selectionPayloadSchema.safeParse({ ...selectionPayload(), order: ["x"] }).success).toBe(
      false,
    );
    expect(selectionPayloadSchema.safeParse({ ...selectionPayload(), order: [] }).success).toBe(
      false,
    );
  });
});

describe("structuralOutputSchema", () => {
  it("rejects an extra key", () => {
    expect(structuralOutputSchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it("rejects a wrong copy key, naming the field", () => {
    const result = structuralOutputSchema.safeParse({
      copyKeys: { label: "labels.other", statement: "statements.structural_screening" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some((i) => i.path[0] === "copyKeys" && i.path[1] === "label"),
      ).toBe(true);
    }
  });
});
