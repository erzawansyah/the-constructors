import { describe, expect, it } from "vitest";

import { DuplicatePoolEntryError, type PoolStore } from "../../pool/pool-store";
import { buildPoolRecord } from "../../pool/record";
import { MemoryPanelPoolPort, StorePanelPoolPort } from "../pool-port";

// TEST ONLY: fake item and ratings.
const RUN = "run-test";
const itemVersion = {
  kind: "item_version" as const,
  subject: "it-1@v1",
  payload: {
    itemId: "it-1",
    version: 1,
    text: "TEST ONLY item text",
    dimensionId: "d1",
    indicatorId: "d1.i1",
    direction: "aligned" as const,
    feature: "feeling" as const,
    context: "global" as const,
    origin: "ai_initial" as const,
    round: 0,
    basedOnVersion: null,
  },
};
const rating = {
  criterion: "relevance" as const,
  judgeId: "j1",
  vendor: "v",
  modelId: "m",
  itemId: "it-1",
  version: 1,
  answer: "a",
  round: 0,
};

async function setup() {
  const port = new MemoryPanelPoolPort();
  await port.memoryStore.append(RUN, null, [itemVersion]);
  return port;
}

describe("MemoryPanelPoolPort", () => {
  it("appendRating is idempotent and load returns ratings by subject", async () => {
    const port = await setup();
    expect(await port.appendRating(RUN, null, 1, rating)).toBe("written");
    expect(await port.appendRating(RUN, null, 1, rating)).toBe("exists");
    const { record, ratings } = await port.load(RUN);
    expect(record.itemIds).toEqual(["it-1"]);
    expect(Object.keys(ratings)).toEqual(["judge_1:it-1@v1:relevance"]);
  });

  it("writes verdict, revision request and item_status once each", async () => {
    const port = await setup();
    const verdict = {
      criterion: "verdict" as const,
      itemId: "it-1",
      version: 1,
      round: 0,
      a: 1,
      n: 2,
      uncertain: 0,
      uncertainRule: "count_as_not_relevant" as const,
      iCvi: 0.5,
      pc: 0.5,
      kappaStar: 0,
      thresholds: {
        iCvi: 1,
        iCviCmp: "gte" as const,
        kappaStar: 1,
        kappaStarCmp: "gte" as const,
      },
      verdict: "fail" as const,
      failed: ["i_cvi"],
    };
    const req = { itemId: "it-1", version: 1, round: 0, failed: ["i_cvi"] };
    const status = {
      itemId: "it-1",
      status: "dropped" as const,
      stage: "content_panel" as const,
      reason: "i_cvi",
      round: 1,
    };
    for (const _ of [1, 2]) {
      await port.appendVerdict(RUN, null, verdict);
      await port.appendRevisionRequest(RUN, null, req);
      await port.appendDropped(RUN, null, status);
    }
    const { record, ratings } = await port.load(RUN);
    expect(Object.keys(ratings)).toEqual(["panel:it-1@v1:verdict"]);
    expect(record.entries.map((e) => e.kind)).toEqual([
      "item_version",
      "panel_rating",
      "revision_request",
      "item_status",
    ]);
    expect(record.items["it-1"]?.status).toBe("dropped");
  });

  it("appendEntries skips entries already stored", async () => {
    const port = new MemoryPanelPoolPort();
    expect(await port.appendEntries(RUN, null, [itemVersion])).toBe(1);
    expect(await port.appendEntries(RUN, null, [itemVersion])).toBe(0);
  });
});

describe("StorePanelPoolPort with a duplicate race", () => {
  // The store shows an empty pool but rejects the append, subject null as in SupabasePoolStore.
  const racing: PoolStore = {
    load: async () => buildPoolRecord([]),
    append: async (runId, _s, entries) => {
      throw new DuplicatePoolEntryError(runId, entries[0]?.kind ?? "x", null);
    },
  };

  it("treats a single-entry DuplicatePoolEntryError as a no-op", async () => {
    const port = new StorePanelPoolPort(racing);
    expect(await port.appendRating(RUN, null, 1, rating)).toBe("exists");
  });

  it("rethrows other errors", async () => {
    const port = new StorePanelPoolPort({
      ...racing,
      append: async () => {
        throw new Error("boom");
      },
    });
    await expect(port.appendRating(RUN, null, 1, rating)).rejects.toThrow(
      "boom",
    );
  });
});
