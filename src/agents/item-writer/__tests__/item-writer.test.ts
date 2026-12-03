/**
 * Feature: item-pool, task 6.6. Item_Writer core tests.
 * Validates: FR-ITEM-2.5, 3.2 to 3.6, 4.1, 5.1, 7.1, 7.2, 8.1 to 8.3, 10.4,
 * 12.1 to 12.7, 13.1 to 13.5.
 *
 * Fake_Models, MemoryPoolStore, MemoryDroppedItemWriter, a fake clock and a
 * temporary config directory. Every config value is TEST ONLY.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@/lib/config";
import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { step } from "../../__tests__/fake-model";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import { StructuredCallError } from "../../structured/structured-call";
import { planPool } from "../plan";
import {
  RUN_ID,
  adaptiveTexts,
  args,
  genItems,
  makeHarness,
  reviseStep,
  testReport,
  writeTestConfig,
  CONFIG_HASH,
} from "./helpers";

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

// With the TEST ONLY defaults the plan is d1.i1: 2, d1.i2: 2, d2.i1: 4.
const INITIAL_STEPS = () => [
  genItems("TEST ONLY item 1", "TEST ONLY item 2"),
  genItems("TEST ONLY item 3", "TEST ONLY item 4"),
  genItems(
    "TEST ONLY item 5",
    "TEST ONLY item 6",
    "TEST ONLY item 7",
    "TEST ONLY item 8",
  ),
];

describe("Item_Writer initial pool", () => {
  it("throws ConfigError for a null response_format before any model call", async () => {
    const config = writeTestConfig(dirs, { responseFormat: null });
    const h = makeHarness(INITIAL_STEPS(), config);
    await expect(h.writer.run(args(testReport()))).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
  });

  it("returns pool_too_large with zero calls when the plan exceeds max_pool_size", async () => {
    const config = writeTestConfig(dirs, { maxPoolSize: 7 }); // TEST ONLY; plan total is 8
    const h = makeHarness(INITIAL_STEPS(), config);
    const result = await h.writer.run(args(testReport()));
    expect(result).toEqual({ kind: "pool_too_large", poolSize: 8, maxPoolSize: 7 });
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
  });

  it("calls the model once per indicator in framework order and stores the items", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness(INITIAL_STEPS(), config);
    const result = await h.writer.run(args(testReport()));
    expect(result.kind).toBe("completed");
    expect(h.model.streamCount).toBe(3);
    expect(h.builds.count).toBe(1);
    const record = await h.pool.load(RUN_ID);
    expect(record.itemIds).toEqual([
      "it-1", "it-2", "it-3", "it-4", "it-5", "it-6", "it-7", "it-8",
    ]);
    const indicators = record.itemIds.map((id) => record.items[id]?.current.indicatorId);
    expect(indicators).toEqual([
      "d1.i1", "d1.i1", "d1.i2", "d1.i2", "d2.i1", "d2.i1", "d2.i1", "d2.i1",
    ]);
    if (result.kind === "completed") {
      expect(result.output.activeItemIds).toEqual(record.itemIds);
      expect(result.output.changedItemIds).toEqual(record.itemIds);
      expect(result.output.plan).toEqual(
        planPool({
          dimensions: [
            { id: "d1", indicatorIds: ["d1.i1", "d1.i2"] },
            { id: "d2", indicatorIds: ["d2.i1"] },
          ],
          targetPerDimension: 2,
          multiplier: 2,
          rounding: "ceil",
        }),
      );
    }
  });

  it("assigns ids, dimension, direction, origin and round in code", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness(INITIAL_STEPS(), config);
    await h.writer.run(args(testReport(), 3));
    const record = await h.pool.load(RUN_ID);
    const first = record.items["it-1"]?.current;
    expect(first).toEqual({
      itemId: "it-1",
      version: 1,
      text: "TEST ONLY item 1",
      dimensionId: "d1",
      indicatorId: "d1.i1",
      direction: "aligned",
      feature: "behaviour",
      context: "global",
      origin: "ai_initial",
      round: 3,
      basedOnVersion: null,
    });
    expect(record.items["it-5"]?.current.dimensionId).toBe("d2");
  });

  it("fails the structured attempt when the item count is wrong", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness([genItems("TEST ONLY item 1")], config, {
      repeatLast: true,
    });
    await expect(h.writer.run(args(testReport()))).rejects.toBeInstanceOf(
      StructuredCallError,
    );
    const record = await h.pool.load(RUN_ID);
    expect(record.itemIds).toEqual([]);
  });

  it("drops a duplicate text, stores it as dropped and writes a dropped_items row", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness(
      [
        genItems("TEST ONLY item 1", "TEST ONLY item 2"),
        genItems("  test only   ITEM 1 ", "TEST ONLY item 4"),
        genItems("TEST ONLY item 5", "TEST ONLY item 6", "TEST ONLY item 7", "TEST ONLY item 8"),
      ],
      config,
    );
    const result = await h.writer.run(args(testReport()));
    const record = await h.pool.load(RUN_ID);
    expect(record.items["it-3"]?.status).toBe("dropped");
    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows).toEqual([
      {
        runId: RUN_ID,
        itemRef: "it-3@v1",
        stage: "item_writer",
        reason: "duplicate_text",
        metricValues: { duplicateOf: "it-1" },
        thresholdValue: null,
        configHash: CONFIG_HASH,
      },
    ]);
    if (result.kind === "completed") {
      expect(result.output.activeItemIds).not.toContain("it-3");
    }
  });

  it("resumes after a mid-way failure and calls only for the missing indicators", async () => {
    const config = writeTestConfig(dirs);
    const first = makeHarness(
      [
        genItems("TEST ONLY item 1", "TEST ONLY item 2"),
        step.error(new Error("TEST ONLY provider error")),
      ],
      config,
    );
    await expect(first.writer.run(args(testReport()))).rejects.toThrow();
    expect(first.model.streamCount).toBe(2);

    const second = makeHarness(
      [
        genItems("TEST ONLY item 3", "TEST ONLY item 4"),
        genItems("TEST ONLY item 5", "TEST ONLY item 6", "TEST ONLY item 7", "TEST ONLY item 8"),
      ],
      config,
      {},
      { pool: first.pool, dropped: first.dropped },
    );
    const result = await second.writer.run(args(testReport()));
    expect(result.kind).toBe("completed");
    expect(second.model.streamCount).toBe(2);
    const record = await second.pool.load(RUN_ID);
    expect(record.itemIds).toHaveLength(8);
    expect(record.items["it-3"]?.current.indicatorId).toBe("d1.i2");
  });
});

describe("Item_Writer revision and added items", () => {
  async function initialPool(config: ReturnType<typeof writeTestConfig>) {
    const h = makeHarness(INITIAL_STEPS(), config);
    await h.writer.run(args(testReport()));
    return h;
  }

  it("revises a requested item, keeps old versions and sets basedOnVersion", async () => {
    const config = writeTestConfig(dirs);
    const base = await initialPool(config);
    await base.pool.append(RUN_ID, null, [
      {
        kind: "revision_request",
        subject: "it-2@v1",
        payload: { itemId: "it-2", version: 1, round: 0, failed: ["relevance"] },
      },
    ]);
    const h = makeHarness([reviseStep("TEST ONLY revised item 2")], config, {}, {
      pool: base.pool,
      dropped: base.dropped,
    });
    const result = await h.writer.run(args(testReport(), 1));
    expect(h.model.streamCount).toBe(1);
    const record = await h.pool.load(RUN_ID);
    const item = record.items["it-2"];
    expect(item?.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(item?.versions[0]?.text).toBe("TEST ONLY item 2");
    expect(item?.current).toMatchObject({
      version: 2,
      text: "TEST ONLY revised item 2",
      origin: "ai_revision",
      basedOnVersion: 1,
      round: 1,
      indicatorId: "d1.i1",
      feature: "feeling",
      context: "specific",
    });
    if (result.kind === "completed") {
      expect(result.output.changedItemIds).toEqual(["it-2"]);
    }
  });

  it("adds items for a rewrite decision using planAdded counts", async () => {
    const config = writeTestConfig(dirs);
    const base = await initialPool(config);
    await base.pool.append(RUN_ID, null, [
      {
        kind: "item_status",
        subject: "it-1:dropped:content_panel:r0",
        payload: {
          itemId: "it-1",
          status: "dropped",
          stage: "content_panel",
          reason: "TEST ONLY",
          round: 0,
        },
      },
      {
        kind: "item_status",
        subject: "it-2:dropped:content_panel:r0",
        payload: {
          itemId: "it-2",
          status: "dropped",
          stage: "content_panel",
          reason: "TEST ONLY",
          round: 0,
        },
      },
      {
        kind: "item_status",
        subject: "it-3:dropped:content_panel:r0",
        payload: {
          itemId: "it-3",
          status: "dropped",
          stage: "content_panel",
          reason: "TEST ONLY",
          round: 0,
        },
      },
      {
        kind: "coverage_decision",
        subject: "d1#r0",
        payload: {
          dimensionId: "d1",
          choice: "rewrite",
          toDimensionId: null,
          decidedBy: "creator",
          round: 0,
          stage: "content_panel",
          interruptId: null,
          decisionId: null,
        },
      },
    ]);
    // d1 pool target 4, one active item left (it-4): 3 to add, split 2 and 1.
    const h = makeHarness(
      [
        genItems("TEST ONLY added 9", "TEST ONLY added 10"),
        genItems("TEST ONLY added 11"),
      ],
      config,
      {},
      { pool: base.pool, dropped: base.dropped },
    );
    const result = await h.writer.run(args(testReport(), 1));
    expect(h.model.streamCount).toBe(2);
    const record = await h.pool.load(RUN_ID);
    const added = record.itemIds
      .map((id) => record.items[id]?.current)
      .filter((v) => v?.origin === "ai_added");
    expect(added.map((v) => [v?.itemId, v?.indicatorId, v?.dimensionId])).toEqual([
      ["it-9", "d1.i1", "d1"],
      ["it-10", "d1.i1", "d1"],
      ["it-11", "d1.i2", "d1"],
    ]);
    if (result.kind === "completed") {
      expect(result.output.changedItemIds).toEqual(["it-9", "it-10", "it-11"]);
    }
  });

  it("returns pool_too_large before any call when added items exceed max_pool_size", async () => {
    const base = await initialPool(writeTestConfig(dirs));
    await base.pool.append(RUN_ID, null, [
      {
        kind: "coverage_decision",
        subject: "d1#r0",
        payload: {
          dimensionId: "d1",
          choice: "rewrite",
          toDimensionId: null,
          decidedBy: "creator",
          round: 0,
          stage: "content_panel",
          interruptId: null,
          decisionId: null,
        },
      },
    ]);
    // 8 active, d1 already holds its target of 4, so planAdded adds at least 1: 9 > 8.
    const config = writeTestConfig(dirs, { maxPoolSize: 8 }); // TEST ONLY
    const h = makeHarness([genItems("TEST ONLY added")], config, {}, {
      pool: base.pool,
      dropped: base.dropped,
    });
    const result = await h.writer.run(args(testReport(), 1));
    expect(result).toEqual({ kind: "pool_too_large", poolSize: 9, maxPoolSize: 8 });
    expect(h.model.streamCount).toBe(0);
  });
});

describe("Item_Writer traces and prompts", () => {
  it("writes one Trace_Record per call with the indicator and call kind set", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness(INITIAL_STEPS(), config);
    await h.writer.run(args(testReport()));
    const records = h.sink.records();
    expect(records.map((r) => r.indicator)).toEqual(["d1.i1", "d1.i2", "d2.i1"]);
    expect(records.every((r) => r.criterionKey === "item_generation")).toBe(true);
    expect(records.every((r) => r.runId === RUN_ID && r.errorMessage === null)).toBe(true);
  });

  it("puts untrusted text in data blocks and no config value in the prompt", async () => {
    const config = writeTestConfig(dirs);
    const h = makeHarness(INITIAL_STEPS(), config);
    await h.writer.run(args(testReport()));
    const text = h.model.userText(0);
    for (const tag of ["construct_context", "target", "response_format", "adaptive_items"]) {
      expect(text).toContain(`<${tag}>`);
      expect(text).toContain(`</${tag}>`);
    }
    // Only the count and response-format labels appear; no pool multiplier, rounding or limit.
    expect(text).not.toMatch(/pool_multiplier|pool_rounding|max_pool_size|target_items/);
    expect(adaptiveTexts(h.model, 0)).toEqual([]);
  });
});
