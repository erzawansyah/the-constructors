import { describe, expect, it } from "vitest";

import {
  activeCountByDimension,
  buildPoolRecord,
  effectiveDimensionOf,
  openRevisionRequests,
  openRewriteDimensions,
  storedInitialCounts,
} from "../record";
import {
  decisionEntry,
  decisionPayload,
  itemVersion,
  requestEntry,
  statusEntry,
  statusPayload,
  versionEntry,
} from "./fixtures";

describe("buildPoolRecord errors", () => {
  it("rejects a duplicate (kind, subject), naming the entry", () => {
    expect(() =>
      buildPoolRecord([
        versionEntry(1, itemVersion(1, 1)),
        versionEntry(2, itemVersion(1, 1)),
      ]),
    ).toThrow(/Duplicate.*seq 2, kind item_version, subject it-1@v1/);
  });

  it("rejects a wrong subject, naming the entry", () => {
    const e = { ...versionEntry(1, itemVersion(1, 1)), subject: "it-1@v9" };
    expect(() => buildPoolRecord([e])).toThrow(
      /seq 1, kind item_version, subject it-1@v9.*it-1@v1/,
    );
  });

  it("rejects a version gap, naming the entry", () => {
    expect(() =>
      buildPoolRecord([
        versionEntry(1, itemVersion(1, 1)),
        versionEntry(2, itemVersion(1, 3)),
      ]),
    ).toThrow(/Version gap for item it-1.*seq 2, kind item_version/);
  });

  it("rejects an item_status for an unknown item", () => {
    expect(() =>
      buildPoolRecord([statusEntry(1, statusPayload("it-7", "dropped"))]),
    ).toThrow(/unknown item it-7/);
  });

  it("rejects a revision request for a missing version", () => {
    expect(() =>
      buildPoolRecord([
        versionEntry(1, itemVersion(1, 1)),
        requestEntry(2, { itemId: "it-1", version: 2, round: 0, failed: ["c"] }),
      ]),
    ).toThrow(/missing version 2 of item it-1/);
  });
});

describe("effective dimension", () => {
  it("follows a merge decision one level", () => {
    const r = buildPoolRecord([
      versionEntry(1, itemVersion(1, 1)),
      versionEntry(
        2,
        itemVersion(2, 1, { dimensionId: "d3", indicatorId: "d3.i1" }),
      ),
      decisionEntry(3, decisionPayload("d1", "merge", 0, "d2")),
    ]);
    const first = r.items["it-1"];
    const second = r.items["it-2"];
    if (!first || !second) throw new Error("missing item");
    expect(effectiveDimensionOf(r, first)).toBe("d2");
    expect(effectiveDimensionOf(r, second)).toBe("d3");
    expect(activeCountByDimension(r)).toEqual({ d2: 1, d3: 1 });
  });
});

describe("open requests and rewrite decisions", () => {
  const base = [
    versionEntry(1, itemVersion(1, 1)),
    versionEntry(2, itemVersion(1, 2)),
  ];

  it("closes a request once a newer version exists", () => {
    const r = buildPoolRecord([
      ...base,
      requestEntry(3, { itemId: "it-1", version: 1, round: 0, failed: ["c"] }),
      requestEntry(4, { itemId: "it-1", version: 2, round: 1, failed: ["c"] }),
    ]);
    expect(openRevisionRequests(r).map((q) => q.version)).toEqual([2]);
  });

  it("keeps a rewrite decision open until a later ai_added item exists", () => {
    const decision = decisionEntry(1, decisionPayload("d1", "rewrite", 1));
    const added = (round: number) =>
      versionEntry(
        2,
        itemVersion(1, 1, { origin: "ai_added", round }),
      );
    expect(openRewriteDimensions(buildPoolRecord([decision])).length).toBe(1);
    expect(
      openRewriteDimensions(buildPoolRecord([decision, added(1)])).length,
    ).toBe(1);
    expect(
      openRewriteDimensions(buildPoolRecord([decision, added(2)])).length,
    ).toBe(0);
  });

  it("ignores non-rewrite decisions", () => {
    const r = buildPoolRecord([
      decisionEntry(1, decisionPayload("d1", "drop", 0)),
    ]);
    expect(openRewriteDimensions(r)).toEqual([]);
  });
});

describe("storedInitialCounts", () => {
  it("counts ai_initial items by indicator, including dropped ones", () => {
    const r = buildPoolRecord([
      versionEntry(1, itemVersion(1, 1)),
      versionEntry(2, itemVersion(2, 1)),
      statusEntry(3, statusPayload("it-2", "dropped")),
      versionEntry(4, itemVersion(3, 1, { origin: "ai_added" })),
    ]);
    expect(storedInitialCounts(r)).toEqual({ "d1.i1": 2 });
  });
});
