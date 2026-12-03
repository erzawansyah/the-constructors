import { describe, expect, it } from "vitest";

import { poolEntrySchema, itemVersionSchema } from "../schemas";
import {
  TEST_UUID,
  decisionPayload,
  itemVersion,
  statusPayload,
} from "./fixtures";

const validEntries: Record<string, unknown> = {
  item_version: {
    seq: 1,
    kind: "item_version",
    subject: "it-1@v1",
    payload: itemVersion(1, 1),
  },
  item_status: {
    seq: 2,
    kind: "item_status",
    subject: "s",
    payload: statusPayload("it-1", "dropped"),
  },
  language_flag: {
    seq: 3,
    kind: "language_flag",
    subject: "scale#r0:k",
    payload: {
      part: "decision",
      scope: "scale",
      itemId: null,
      version: null,
      dimensionId: null,
      decisionKey: "TEST_ONLY_key",
      flags: [{ flag: "TEST_ONLY_flag", kind: "defect", raised: true }],
      round: 0,
      answer: { kind: "boolean", value: true },
      uncertainRule: null,
      criterionVersion: "TEST ONLY",
      modelId: "TEST ONLY model",
    },
  },
  revision_request: {
    seq: 4,
    kind: "revision_request",
    subject: "it-1@v1",
    payload: { itemId: "it-1", version: 1, round: 0, failed: ["TEST_ONLY"] },
  },
  coverage_decision: {
    seq: 5,
    kind: "coverage_decision",
    subject: "d1#r0",
    payload: {
      ...decisionPayload("d1", "rewrite", 0),
      interruptId: TEST_UUID,
    },
  },
  panel_rating: {
    seq: 6,
    kind: "panel_rating",
    subject: "panel:it-1@v1:verdict",
    payload: { any: "thing" },
  },
  structural_result: {
    seq: 7,
    kind: "structural_result",
    subject: "x",
    payload: { any: 1 },
  },
  selection: { seq: 8, kind: "selection", subject: "x", payload: {} },
};

describe("poolEntrySchema", () => {
  it.each(Object.keys(validEntries))("parses a valid %s entry", (kind) => {
    expect(poolEntrySchema.safeParse(validEntries[kind]).success).toBe(true);
  });

  it("covers all eight kinds", () => {
    expect(Object.keys(validEntries)).toHaveLength(8);
  });

  it.each(Object.keys(validEntries))(
    "rejects an unknown top-level key on %s",
    (kind) => {
      const e = { ...(validEntries[kind] as object), extra: 1 };
      expect(poolEntrySchema.safeParse(e).success).toBe(false);
    },
  );

  it.each([
    "item_version",
    "item_status",
    "language_flag",
    "revision_request",
    "coverage_decision",
  ])("rejects an unknown payload key on %s", (kind) => {
    const e = validEntries[kind] as { payload: object };
    const bad = { ...e, payload: { ...e.payload, extra: 1 } };
    expect(poolEntrySchema.safeParse(bad).success).toBe(false);
  });

  it("rejects a direction other than aligned and a reverse field", () => {
    expect(
      itemVersionSchema.safeParse({ ...itemVersion(1, 1), direction: "reverse" })
        .success,
    ).toBe(false);
    expect(
      itemVersionSchema.safeParse({ ...itemVersion(1, 1), reverse: true })
        .success,
    ).toBe(false);
  });

  it("checks the dimension and indicator id patterns", () => {
    for (const d of ["d0", "D1", "d01", "x", ""]) {
      expect(
        itemVersionSchema.safeParse({ ...itemVersion(1, 1), dimensionId: d })
          .success,
      ).toBe(false);
    }
    for (const i of ["d1", "d1.i0", "d1.i", "i1", "d1.i01"]) {
      expect(
        itemVersionSchema.safeParse({ ...itemVersion(1, 1), indicatorId: i })
          .success,
      ).toBe(false);
    }
    expect(
      itemVersionSchema.safeParse({
        ...itemVersion(1, 1),
        dimensionId: "d12",
        indicatorId: "d12.i3",
      }).success,
    ).toBe(true);
  });

  it.each(["panel_rating", "structural_result", "selection"])(
    "%s accepts any JSON object and rejects a non-object",
    (kind) => {
      const base = { seq: 1, kind, subject: "panel:it-1@v1:verdict" };
      for (const payload of [{}, { a: [1, { b: null }] }]) {
        expect(poolEntrySchema.safeParse({ ...base, payload }).success).toBe(
          true,
        );
      }
      for (const payload of [[], "x", 5, null, true]) {
        expect(poolEntrySchema.safeParse({ ...base, payload }).success).toBe(
          false,
        );
      }
    },
  );
});
