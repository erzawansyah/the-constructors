/**
 * Feature: item-pool, task 9.4. Language_Reviewer core tests.
 * Validates: FR-LANG-1.3, 1.9, 2.1 to 2.6, 3.1 to 3.4, 4.3, 5.1, 5.2, 5.6,
 * 6.5, 7.4 (design "Testing Strategy").
 *
 * Fake_Model, MemoryPoolStore, MemoryDroppedItemWriter, a fake clock and a
 * temporary config directory. Every config value is TEST ONLY. The limit is 1,
 * so the scripted calls run in a fixed order.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@/lib/config";
import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import { PromptTemplateError } from "../../prompt-registry/registry";
import { StructuredCallError } from "../../structured/structured-call";
import { itemStatusSubject } from "../../pool/subjects";
import {
  CONFIG_HASH,
  ITEM_KEYS,
  RUN_ID,
  STAGE_RESULT_ID,
  WIDE_ACTIVE,
  makeReviewHarness,
  runArgs,
  script,
  writeReviewConfig,
} from "./helpers";

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

/** One item with every key answered "no defect". */
const CLEAN = [
  script.bool("double_barreled", false),
  script.answer("negation", "none"),
  script.bool("direction", false),
];

describe("Language_Reviewer validation before any call", () => {
  it("throws ConfigError for a null active_flags before any model call", async () => {
    const config = writeReviewConfig(dirs, { active: null });
    const h = await makeReviewHarness(CLEAN, config);
    await expect(h.reviewer.run(runArgs(["it-1"]))).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
  });

  it("throws ConfigError for a null decisions.max_concurrent before any model call", async () => {
    const config = writeReviewConfig(dirs, { maxConcurrent: null });
    const h = await makeReviewHarness(CLEAN, config);
    await expect(h.reviewer.run(runArgs(["it-1"]))).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
  });

  it("fails before any call when a flag template is missing", async () => {
    const config = writeReviewConfig(dirs);
    const { loadPrompt: real } = await import("../../prompt-registry/registry");
    const h = await makeReviewHarness(CLEAN, config, {
      loadPrompt: (stage, cfg) => {
        if (stage === "language_flag_direction") {
          throw new PromptTemplateError("TEST ONLY missing template", { stage });
        }
        return real(stage, cfg === undefined ? undefined : { config: cfg });
      },
    });
    const result = await h.reviewer.run(runArgs(["it-1"]));
    expect(result).toEqual({
      kind: "flag_config_invalid",
      flag: "direction",
      reason: "no_template",
    });
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
  });

  it("returns flag_config_invalid for an unsupported active flag before any call", async () => {
    const config = writeReviewConfig(dirs, {
      active: ["published_item_similarity"],
    });
    const h = await makeReviewHarness(CLEAN, config);
    const result = await h.reviewer.run(runArgs(["it-1"]));
    expect(result).toEqual({
      kind: "flag_config_invalid",
      flag: "published_item_similarity",
      reason: "unsupported",
    });
    expect(h.model.streamCount).toBe(0);
  });
});

describe("Language_Reviewer decisions", () => {
  it("makes one decide call per item per active key and no quote call", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness([...CLEAN, ...CLEAN], config);
    const result = await h.reviewer.run(runArgs(["it-1", "it-2"]));
    expect(result.kind).toBe("completed");
    expect(h.model.streamCount).toBe(6);
    expect(h.builds.count).toBe(1);
    const keys = h.sink.records().map((r) => r.criterionKey);
    expect(keys).toEqual([...ITEM_KEYS, ...ITEM_KEYS]);
    if (result.kind === "completed") {
      expect(result.output.metrics).toEqual({
        decisions: 6,
        reused: 0,
        uncertain: 0,
        quotes: 0,
        skippedAfterDrop: 0,
      });
      expect(result.output.reviewedItemIds).toEqual(["it-1", "it-2"]);
      expect(result.output.droppedItemIds).toEqual([]);
      expect(result.output.activeItemIds).toEqual(["it-1", "it-2", "it-3", "it-4"]);
    }
  });

  it("drops an item for a raised defect with the dropped_items fields and skips its other keys", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness(
      [script.bool("double_barreled", true), script.quote("item 1")],
      config,
    );
    const result = await h.reviewer.run(runArgs(["it-1"]));
    expect(h.model.streamCount).toBe(2);
    expect(await h.dropped.listForRun(RUN_ID)).toEqual([
      {
        runId: RUN_ID,
        itemRef: "it-1@v1",
        stage: "language_reviewer",
        reason: "double_barreled",
        metricValues: { flag: "double_barreled", answer: true, quote: "item 1" },
        thresholdValue: null,
        configHash: CONFIG_HASH,
      },
    ]);
    const record = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("dropped");
    const status = record.entries.find((e) => e.kind === "item_status");
    expect(status?.payload).toEqual({
      itemId: "it-1",
      status: "dropped",
      stage: "language_reviewer",
      reason: "double_barreled",
      round: 0,
    });
    if (result.kind === "completed") {
      expect(result.output.metrics.skippedAfterDrop).toBe(2);
      expect(result.output.metrics.quotes).toBe(1);
      expect(result.output.droppedItemIds).toEqual(["it-1"]);
      expect(result.output.activeItemIds).toEqual(["it-2", "it-3", "it-4"]);
    }
  });

  it("drops nothing for a raised attribute and still stores its quote", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness(
      [
        script.bool("double_barreled", false),
        script.answer("negation", "none"),
        script.bool("direction", true),
        script.quote("TEST ONLY"),
      ],
      config,
    );
    const result = await h.reviewer.run(runArgs(["it-1"]));
    const record = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("active");
    expect(await h.dropped.listForRun(RUN_ID)).toEqual([]);
    const quote = record.entries.find(
      (e) => e.kind === "language_flag" && e.payload.part === "quote",
    );
    expect(quote?.payload).toMatchObject({
      part: "quote",
      itemId: "it-1",
      version: 1,
      decisionKey: "direction",
      quote: "TEST ONLY",
    });
    if (result.kind === "completed") {
      expect(result.output.droppedItemIds).toEqual([]);
    }
  });

  it("keeps an item with an uncertain defect under keep_flagged and makes no quote call", async () => {
    const config = writeReviewConfig(dirs, { rule: "keep_flagged" });
    const h = await makeReviewHarness(
      [
        script.answer("double_barreled", "uncertain"),
        script.answer("negation", "none"),
        script.bool("direction", false),
      ],
      config,
    );
    const result = await h.reviewer.run(runArgs(["it-1"]));
    expect(h.model.streamCount).toBe(3);
    const record = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("active");
    const decision = record.entries.find(
      (e) =>
        e.kind === "language_flag" &&
        e.payload.part === "decision" &&
        e.payload.decisionKey === "double_barreled",
    );
    expect(decision?.payload).toMatchObject({
      answer: { kind: "uncertain" },
      uncertainRule: "keep_flagged",
    });
    if (result.kind === "completed") {
      expect(result.output.metrics.uncertain).toBe(1);
    }
  });

  it("drops an item with an uncertain defect under drop, with the _uncertain reason", async () => {
    const config = writeReviewConfig(dirs, { rule: "drop" });
    const h = await makeReviewHarness(
      [script.answer("double_barreled", "uncertain")],
      config,
    );
    await h.reviewer.run(runArgs(["it-1"]));
    expect(h.model.streamCount).toBe(1);
    const record = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("dropped");
    expect(await h.dropped.listForRun(RUN_ID)).toEqual([
      {
        runId: RUN_ID,
        itemRef: "it-1@v1",
        stage: "language_reviewer",
        reason: "double_barreled_uncertain",
        metricValues: { flag: "double_barreled", answer: "uncertain", quote: null },
        thresholdValue: null,
        configHash: CONFIG_HASH,
      },
    ]);
  });

  it("stores a negation answer with the active flag only", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness(
      [
        script.bool("double_barreled", false),
        script.answer("negation", "single"), // negation_single is not active
        script.bool("direction", false),
      ],
      config,
    );
    await h.reviewer.run(runArgs(["it-1"]));
    const record = await h.pool.load(RUN_ID);
    const decision = record.entries.find(
      (e) =>
        e.kind === "language_flag" &&
        e.payload.part === "decision" &&
        e.payload.decisionKey === "negation",
    );
    expect(decision?.payload).toMatchObject({
      flags: [{ flag: "negation_multiple", kind: "defect", raised: false }],
      answer: { kind: "option", value: "single" },
    });
    expect(record.items["it-1"]?.status).toBe("active");
  });
});

describe("Language_Reviewer quotes", () => {
  it("fails the structured attempt for a quote that is not in the item text", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness(
      [script.bool("double_barreled", true), script.quote("TEST ONLY not there")],
      config,
      { modelOptions: { repeatLast: true } },
    );
    await expect(h.reviewer.run(runArgs(["it-1"]))).rejects.toBeInstanceOf(
      StructuredCallError,
    );
    const record = await h.pool.load(RUN_ID);
    expect(
      record.entries.some(
        (e) => e.kind === "language_flag" && e.payload.part === "quote",
      ),
    ).toBe(false);
    expect(record.items["it-1"]?.status).toBe("active");
    expect(await h.dropped.listForRun(RUN_ID)).toEqual([]);
  });

  it("stores the decision before the quote; a retry after a failed quote makes no decision call", async () => {
    const config = writeReviewConfig(dirs);
    const first = await makeReviewHarness(
      [script.bool("double_barreled", true), script.quote("not in the text")],
      config,
      { modelOptions: { repeatLast: true } },
    );
    await expect(first.reviewer.run(runArgs(["it-1"]))).rejects.toBeInstanceOf(
      StructuredCallError,
    );
    const stored = await first.pool.load(RUN_ID);
    expect(
      stored.entries.filter(
        (e) => e.kind === "language_flag" && e.payload.part === "decision",
      ),
    ).toHaveLength(1);

    const second = await makeReviewHarness([script.quote("item 1")], config, {
      pool: first.pool,
      dropped: first.dropped,
      seed: false,
    });
    const result = await second.reviewer.run(runArgs(["it-1"]));
    expect(second.model.streamCount).toBe(1); // the quote only
    expect(second.sink.records().map((r) => r.criterionKey)).toEqual([
      "language_trigger",
    ]);
    const record = await second.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("dropped");
    if (result.kind === "completed") {
      expect(result.output.metrics).toMatchObject({
        decisions: 0,
        reused: 1,
        quotes: 1,
      });
    }
  });
});

describe("Language_Reviewer dimension and scale flags", () => {
  it("asks each once per round, after the drops, over the active items only", async () => {
    const config = writeReviewConfig(dirs, { active: WIDE_ACTIVE });
    const h = await makeReviewHarness(
      [
        script.bool("double_barreled", true), // it-1, dropped
        script.quote("item 1"),
        script.bool("double_barreled", false), // it-2
        script.bool("double_barreled", false), // it-3
        script.bool("double_barreled", false), // it-4
        script.bool("surface_redundancy", false), // d1
        script.bool("surface_redundancy", false), // d2
        script.bool("direction_mixed", false), // scale
      ],
      config,
    );
    const ids = ["it-1", "it-2", "it-3", "it-4"];
    const result = await h.reviewer.run(runArgs(ids));
    expect(h.model.streamCount).toBe(8);
    expect(h.sink.records().map((r) => r.criterionKey)).toEqual([
      "double_barreled",
      "language_trigger",
      "double_barreled",
      "double_barreled",
      "double_barreled",
      "surface_redundancy",
      "surface_redundancy",
      "direction_mixed",
    ]);
    // The first dimension call sees it-2 and it-3, not the dropped it-1.
    const firstWide = h.model.userText(5);
    expect(firstWide).toContain("it-2");
    expect(firstWide).toContain("it-3");
    expect(firstWide).not.toContain("it-1");
    expect(firstWide).not.toContain("it-4");
    const scale = h.model.userText(7);
    expect(scale).not.toContain("it-1");
    expect(scale).toContain("it-4");
    expect(result.kind).toBe("completed");

    // A second attempt of the same round reuses all of them.
    const again = await makeReviewHarness([], config, {
      pool: h.pool,
      dropped: h.dropped,
      seed: false,
    });
    const second = await again.reviewer.run(runArgs(ids));
    expect(again.model.streamCount).toBe(0);
    expect(again.builds.count).toBe(0);
    expect(second.kind).toBe("completed");
  });
});

describe("Language_Reviewer empty Review_Set and reconcile", () => {
  it("makes no call for an empty Review_Set", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness([], config);
    const result = await h.reviewer.run(runArgs([]));
    expect(h.model.streamCount).toBe(0);
    expect(h.builds.count).toBe(0);
    expect(result.kind).toBe("completed");
    if (result.kind === "completed") {
      expect(result.output.reviewedItemIds).toEqual([]);
    }
  });

  it("writes the dropped_items row of a stored drop that has none", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness([], config);
    const payload = {
      itemId: "it-1",
      status: "dropped" as const,
      stage: "language_reviewer" as const,
      reason: "double_barreled",
      round: 0,
    };
    await h.pool.append(RUN_ID, STAGE_RESULT_ID, [
      { kind: "item_status", subject: itemStatusSubject(payload), payload },
    ]);
    expect(await h.dropped.listForRun(RUN_ID)).toEqual([]);
    await h.reviewer.run(runArgs([]));
    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runId: RUN_ID,
      itemRef: "it-1@v1",
      stage: "language_reviewer",
      reason: "double_barreled",
      configHash: CONFIG_HASH,
    });
    expect(h.model.streamCount).toBe(0);
    // A second attempt writes nothing more.
    await h.reviewer.run(runArgs([]));
    expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(1);
  });

  it("does not review a dropped item named in the Review_Set", async () => {
    const config = writeReviewConfig(dirs);
    const h = await makeReviewHarness([], config);
    const payload = {
      itemId: "it-1",
      status: "dropped" as const,
      stage: "item_writer" as const,
      reason: "duplicate_text",
      round: 0,
    };
    await h.pool.append(RUN_ID, STAGE_RESULT_ID, [
      { kind: "item_status", subject: itemStatusSubject(payload), payload },
    ]);
    await h.reviewer.run(runArgs(["it-1"]));
    expect(h.model.streamCount).toBe(0);
  });
});
