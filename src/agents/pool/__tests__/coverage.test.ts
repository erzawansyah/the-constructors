/** TEST ONLY fixtures and minimum; the gate reads no config. */
import { describe, expect, it } from "vitest";

import {
  applyCoverageAnswer,
  planCoverage,
  type DimensionRef,
} from "../coverage";
import { buildPoolRecord, type PoolRecord } from "../record";
import type { PoolEntry } from "../schemas";
import {
  decisionEntry,
  decisionPayload,
  itemVersion,
  statusEntry,
  statusPayload,
  versionEntry,
} from "./fixtures";

const MINIMUM = 3; // TEST ONLY
const DIMS: readonly DimensionRef[] = [
  { id: "d1", name: "TEST ONLY Alpha" },
  { id: "d2", name: "TEST ONLY Beta" },
  { id: "d3", name: "TEST ONLY Gamma" },
];

/** counts: active items per dimension, in order d1, d2, ... */
function poolWith(counts: number[], extra: PoolEntry[] = []): PoolRecord {
  const entries: PoolEntry[] = [];
  let n = 0;
  counts.forEach((c, di) => {
    for (let i = 0; i < c; i++) {
      n++;
      entries.push(
        versionEntry(
          entries.length + 1,
          itemVersion(n, 1, {
            dimensionId: `d${di + 1}`,
            indicatorId: `d${di + 1}.i1`,
          }),
        ),
      );
    }
  });
  extra.forEach((e) => entries.push({ ...e, seq: entries.length + 1 }));
  return buildPoolRecord(entries);
}

const base = {
  minimum: MINIMUM,
  round: 1,
  stage: "content_panel" as const,
  dimensions: DIMS,
};

describe("planCoverage", () => {
  it("passes when no dimension is deficient, for both roles and bound states", () => {
    const record = poolWith([3, 4, 3]);
    for (const creatorRole of ["scientist", "business"] as const) {
      for (const boundReached of [false, true]) {
        expect(
          planCoverage({ ...base, record, creatorRole, boundReached }),
        ).toEqual({ kind: "pass" });
      }
    }
  });

  it("scientist, bound not reached: asks rewrite, merge, drop for the first deficient dimension", () => {
    const plan = planCoverage({
      ...base,
      record: poolWith([3, 2, 1]),
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(plan).toEqual({
      kind: "ask",
      purpose: "coverage:d2",
      dimensionId: "d2",
      activeCount: 2,
      minimum: MINIMUM,
      step: "choice",
      options: ["rewrite", "merge", "drop"],
    });
  });

  it("scientist, bound reached: only merge and drop", () => {
    const plan = planCoverage({
      ...base,
      record: poolWith([1, 3, 3]),
      creatorRole: "scientist",
      boundReached: true,
    });
    expect(plan).toMatchObject({
      kind: "ask",
      step: "choice",
      options: ["merge", "drop"],
    });
  });

  it("omits merge for a one-dimension scale", () => {
    const one = [{ id: "d1", name: "TEST ONLY Alpha" }];
    const record = poolWith([1]);
    const open = planCoverage({
      ...base,
      dimensions: one,
      record,
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(open).toMatchObject({ options: ["rewrite", "drop"] });
    const bound = planCoverage({
      ...base,
      dimensions: one,
      record,
      creatorRole: "scientist",
      boundReached: true,
    });
    expect(bound).toMatchObject({ options: ["drop"] });
  });

  it("scientist: asks the next undecided dimension once the first has a decision this round", () => {
    const record = poolWith(
      [1, 1, 3],
      [decisionEntry(0, decisionPayload("d1", "rewrite", 1))],
    );
    const plan = planCoverage({
      ...base,
      record,
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(plan).toMatchObject({ kind: "ask", dimensionId: "d2" });
  });

  it("scientist: a decision of another round does not count", () => {
    const record = poolWith(
      [1, 3, 3],
      [decisionEntry(0, decisionPayload("d1", "rewrite", 0))],
    );
    const plan = planCoverage({
      ...base,
      record,
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(plan).toMatchObject({ kind: "ask", dimensionId: "d1" });
  });

  it("scientist: all deficient decided, one rewrite -> loop_back; at the bound -> pass", () => {
    const record = poolWith(
      [1, 2, 3],
      [
        decisionEntry(0, decisionPayload("d1", "rewrite", 1)),
        decisionEntry(0, decisionPayload("d2", "continue", 1)),
      ],
    );
    const open = planCoverage({
      ...base,
      record,
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(open).toEqual({
      kind: "decided",
      outcome: "loop_back",
      entries: [],
      dropped: [],
      committee: [],
    });
    const bound = planCoverage({
      ...base,
      record,
      creatorRole: "scientist",
      boundReached: true,
    });
    expect(bound).toEqual({
      kind: "decided",
      outcome: "pass",
      entries: [],
      dropped: [],
      committee: [],
    });
  });

  it("scientist: all deficient decided and none is rewrite -> pass", () => {
    const record = poolWith(
      [1, 3, 3],
      [decisionEntry(0, decisionPayload("d1", "continue", 1))],
    );
    const plan = planCoverage({
      ...base,
      record,
      creatorRole: "scientist",
      boundReached: false,
    });
    expect(plan).toMatchObject({ kind: "decided", outcome: "pass" });
  });

  it("business, bound not reached: committee rewrite per deficient dimension and loop_back", () => {
    const plan = planCoverage({
      ...base,
      record: poolWith([1, 3, 2]),
      creatorRole: "business",
      boundReached: false,
    });
    expect(plan.kind).toBe("decided");
    if (plan.kind !== "decided") return;
    expect(plan.outcome).toBe("loop_back");
    expect(
      plan.entries.map((e) =>
        e.kind === "coverage_decision"
          ? [e.payload.dimensionId, e.payload.choice, e.payload.decidedBy]
          : null,
      ),
    ).toEqual([
      ["d1", "rewrite", "committee"],
      ["d3", "rewrite", "committee"],
    ]);
    expect(plan.committee).toEqual([
      {
        dimensionId: "d1",
        dimensionName: "TEST ONLY Alpha",
        choice: "rewrite",
        activeCount: 1,
        minimum: MINIMUM,
        round: 1,
        stage: "content_panel",
      },
      {
        dimensionId: "d3",
        dimensionName: "TEST ONLY Gamma",
        choice: "rewrite",
        activeCount: 2,
        minimum: MINIMUM,
        round: 1,
        stage: "content_panel",
      },
    ]);
  });

  it("business, bound reached: committee continue and pass, never loop_back", () => {
    const plan = planCoverage({
      ...base,
      record: poolWith([1, 3, 3]),
      creatorRole: "business",
      boundReached: true,
    });
    expect(plan).toMatchObject({
      kind: "decided",
      outcome: "pass",
      committee: [{ dimensionId: "d1", choice: "continue" }],
    });
    if (plan.kind === "decided") {
      expect(plan.entries).toHaveLength(1);
    }
  });

  it("business: a repeat call after the decisions are stored plans no new entries", () => {
    const first = planCoverage({
      ...base,
      record: poolWith([1, 3, 3]),
      creatorRole: "business",
      boundReached: false,
    });
    if (first.kind !== "decided") throw new Error("expected decided");
    const stored = first.entries.map(
      (e, i) => ({ ...e, seq: 0 + i }) as PoolEntry,
    );
    const again = planCoverage({
      ...base,
      record: poolWith([1, 3, 3], stored),
      creatorRole: "business",
      boundReached: false,
    });
    expect(again).toEqual({
      kind: "decided",
      outcome: "loop_back",
      entries: [],
      dropped: [],
      committee: [],
    });
  });

  it("ignores dropped and merged-away dimensions and counts merged items in the target", () => {
    const record = poolWith(
      [1, 2, 1],
      [
        decisionEntry(0, decisionPayload("d1", "merge", 0, "d2")),
        decisionEntry(0, decisionPayload("d3", "drop", 0)),
      ],
    );
    // d1 merged into d2: d2 has 1 + 2 = 3 active; d1 and d3 are out.
    expect(
      planCoverage({
        ...base,
        record,
        creatorRole: "scientist",
        boundReached: false,
      }),
    ).toEqual({ kind: "pass" });
  });

  it("rejects a negative minimum", () => {
    expect(() =>
      planCoverage({
        ...base,
        minimum: -1,
        record: poolWith([1]),
        creatorRole: "scientist",
        boundReached: false,
      }),
    ).toThrow(/minimum/);
  });
});

describe("applyCoverageAnswer", () => {
  const SHOWN = ["TEST ONLY rewrite", "TEST ONLY merge", "TEST ONLY drop"];
  const IID = "00000000-0000-4000-8000-0000000000aa";
  const args = (
    record: PoolRecord,
    purpose: string,
    answer: string,
    options = SHOWN,
  ) => ({
    record,
    purpose,
    answer,
    options,
    round: 1,
    stage: "content_panel" as const,
    interruptId: IID,
    dimensions: DIMS,
  });

  it("rewrite -> one creator coverage_decision", () => {
    const out = applyCoverageAnswer(
      args(poolWith([1, 3, 3]), "coverage:d1", SHOWN[0] ?? ""),
    );
    expect(out.dropped).toEqual([]);
    expect(out.followUp).toBeNull();
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]).toMatchObject({
      kind: "coverage_decision",
      subject: "d1#r1",
      payload: {
        dimensionId: "d1",
        choice: "rewrite",
        toDimensionId: null,
        decidedBy: "creator",
        round: 1,
        interruptId: IID,
      },
    });
  });

  it("merge at the choice step -> no entry and a merge_target follow-up", () => {
    const out = applyCoverageAnswer(
      args(poolWith([1, 3, 3]), "coverage:d1", SHOWN[1] ?? ""),
    );
    expect(out.entries).toEqual([]);
    expect(out.followUp).toEqual({
      kind: "ask",
      purpose: "coverage_merge:d1",
      dimensionId: "d1",
      step: "merge_target",
      targets: [
        { dimensionId: "d2", name: "TEST ONLY Beta" },
        { dimensionId: "d3", name: "TEST ONLY Gamma" },
      ],
    });
  });

  it("two-step merge: the target answer becomes a merge decision", () => {
    const out = applyCoverageAnswer(
      args(poolWith([1, 3, 3]), "coverage_merge:d1", "TEST ONLY Gamma", [
        "TEST ONLY Beta",
        "TEST ONLY Gamma",
      ]),
    );
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]).toMatchObject({
      kind: "coverage_decision",
      payload: {
        dimensionId: "d1",
        choice: "merge",
        toDimensionId: "d3",
        decidedBy: "creator",
      },
    });
  });

  it("drop -> item_status dropped per active item, dropped rows and a drop decision", () => {
    const record = poolWith([2, 3, 3]);
    const out = applyCoverageAnswer(
      args(record, "coverage:d1", SHOWN[2] ?? ""),
    );
    expect(out.entries.map((e) => e.kind)).toEqual([
      "item_status",
      "item_status",
      "coverage_decision",
    ]);
    expect(out.entries[0]).toMatchObject({
      payload: {
        itemId: "it-1",
        status: "dropped",
        stage: "content_panel",
        reason: "dimension_dropped",
        round: 1,
      },
    });
    expect(out.dropped).toEqual([
      {
        itemRef: "it-1@v1",
        stage: "content_panel",
        reason: "dimension_dropped",
        metricValues: { dimension_id: "d1" },
        thresholdValue: null,
      },
      {
        itemRef: "it-2@v1",
        stage: "content_panel",
        reason: "dimension_dropped",
        metricValues: { dimension_id: "d1" },
        thresholdValue: null,
      },
    ]);
    // the stored result closes the dimension
    const stored = out.entries.map(
      (e, i) => ({ ...e, seq: record.maxSeq + 1 + i }) as PoolEntry,
    );
    const after = buildPoolRecord([...record.entries, ...stored]);
    expect(
      planCoverage({
        ...base,
        record: after,
        creatorRole: "scientist",
        boundReached: false,
      }),
    ).toEqual({ kind: "pass" });
  });

  it("drop skips items that are already not active", () => {
    const record = buildPoolRecord([
      versionEntry(1, itemVersion(1, 1)),
      versionEntry(2, itemVersion(2, 1)),
      statusEntry(3, statusPayload("it-2", "dropped")),
    ]);
    const out = applyCoverageAnswer(
      args(record, "coverage:d1", SHOWN[2] ?? ""),
    );
    expect(out.dropped.map((d) => d.itemRef)).toEqual(["it-1@v1"]);
  });

  it("uses optionKinds for the two-option bound case", () => {
    const out = applyCoverageAnswer({
      ...args(poolWith([1, 3, 3]), "coverage:d1", "A", ["A", "B"]),
      optionKinds: ["merge", "drop"],
    });
    expect(out.followUp).toMatchObject({ step: "merge_target" });
    expect(() =>
      applyCoverageAnswer(
        args(poolWith([1, 3, 3]), "coverage:d1", "A", ["A", "B"]),
      ),
    ).toThrow(/optionKinds/);
  });

  it("an answer outside the options throws naming the purpose", () => {
    expect(() =>
      applyCoverageAnswer(
        args(poolWith([1, 3, 3]), "coverage:d1", "TEST ONLY other"),
      ),
    ).toThrow(/coverage:d1/);
  });

  it("a question already decided this round throws naming the purpose", () => {
    const record = poolWith(
      [1, 3, 3],
      [decisionEntry(0, decisionPayload("d1", "rewrite", 1))],
    );
    expect(() =>
      applyCoverageAnswer(args(record, "coverage:d1", SHOWN[0] ?? "")),
    ).toThrow(/coverage:d1/);
  });

  it("an unknown purpose throws naming the interrupt row", () => {
    expect(() =>
      applyCoverageAnswer(args(poolWith([1]), "other", "x")),
    ).toThrow(new RegExp(IID));
  });
});
