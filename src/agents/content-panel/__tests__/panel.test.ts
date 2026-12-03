/**
 * Feature: content-panel, task 6.3. Content_Panel core unit tests.
 * Validates: FR-PANEL-05 to FR-PANEL-16, FR-PANEL-24 to FR-PANEL-37.
 *
 * Fake_Model judges, MemorySink, in-memory pool and dropped-items fakes, fake
 * interrupt and decision ports, a temporary config directory. Every config and
 * copy value is TEST ONLY (see panel-fixtures.ts). No network, no billable call.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@/lib/config";
import { get } from "@/lib/config/get";
import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { step } from "../../__tests__/fake-model";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { ItemVersion } from "../../pool/schemas";
import { itemVersionSubject } from "../../pool/subjects";
import type { PanelOutcome } from "../panel";
import { contentPanelOutputSchema, type ContentPanelOutput } from "../schemas";
import {
  CONFIG_HASH,
  DISTINCTIVENESS_OPTIONS,
  HIGHLY,
  NOT_RELEVANT,
  PASS_COVERAGE,
  RUN_ID,
  SEED_ITEMS,
  STAGE_RESULT_ID,
  UNCERTAIN,
  distinctivenessStep,
  makePanelHarness,
  relevanceStep,
  relevanceSteps,
  writePanelConfig,
} from "./panel-fixtures";

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

const ALL_HIGH = [HIGHLY, HIGHLY, HIGHLY, HIGHLY];
/** it-1 rated not relevant by every judge, the other three items highly relevant. */
const IT1_FAILS = [NOT_RELEVANT, HIGHLY, HIGHLY, HIGHLY];
const FAILED_BOTH = ["i_cvi_below_threshold", "kappa_star_below_threshold"];
const REVISION = { reason: "panel_revision" } as const;

function scripts(...perJudge: string[][]) {
  return Object.fromEntries(
    perJudge.map((answers, i) => [
      `judge_${i + 1}`,
      relevanceSteps(...answers),
    ]),
  );
}

function completedOf(outcome: PanelOutcome): ContentPanelOutput {
  if (outcome.kind !== "completed") {
    throw new Error(`expected completed, got ${outcome.kind}`);
  }
  return outcome.output;
}

function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [k, v]) => text.split(`{${k}}`).join(v),
    template,
  );
}

describe("Content_Panel config and panel checks", () => {
  it("reads every config key before the first model call", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { i_cvi_threshold: null },
    });
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    await expect(h.core.run(h.ctx())).rejects.toBeInstanceOf(ConfigError);
    expect(h.totalCalls()).toBe(0);
    expect(h.builds).toEqual({});
  });

  it("one-vendor panel fails before any model call", async () => {
    const config = writePanelConfig(dirs, {
      judgeVendors: ["anthropic", "anthropic"],
    });
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    await expect(h.core.run(h.ctx())).rejects.toBeInstanceOf(ConfigError);
    expect(h.totalCalls()).toBe(0);
    expect(h.builds).toEqual({});
  });
});

describe("Content_Panel rating calls", () => {
  it("one relevance call per judge per rateable item", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    completedOf(await h.core.run(h.ctx()));
    expect(h.models["judge_1"]?.streamCount).toBe(4);
    expect(h.models["judge_2"]?.streamCount).toBe(4);
    expect(h.builds).toEqual({ judge_1: 1, judge_2: 1 });
    expect(h.sink.records().map((r) => r.criterionKey)).toEqual(
      Array<string>(8).fill("relevance"),
    );
  });

  it("no distinctiveness call when mode is off", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { distinctiveness_mode: "off" },
    });
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    completedOf(await h.core.run(h.ctx()));
    expect(
      h.sink
        .records()
        .some((r) => r.criterionKey?.startsWith("distinctiveness")),
    ).toBe(false);
    expect(h.totalCalls()).toBe(8);
  });

  it("one call per judge item and target when mode is record, targets in order", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { distinctiveness_mode: "record" },
    });
    const same = DISTINCTIVENESS_OPTIONS[0] as string;
    // Targets: own dimension first, then the other dimension.
    const perItem = (own: string, other: string) => [
      relevanceStep(HIGHLY),
      distinctivenessStep(own, same),
      distinctivenessStep(other, same),
    ];
    const judgeScript = [
      ...perItem("d1", "d2"),
      ...perItem("d1", "d2"),
      ...perItem("d1", "d2"),
      ...perItem("d2", "d1"),
    ];
    const h = await makePanelHarness(
      { judge_1: judgeScript, judge_2: judgeScript },
      { config },
    );
    completedOf(await h.core.run(h.ctx()));
    expect(h.totalCalls()).toBe(24);
    const keys = h.sink
      .records()
      .filter((r) => r.judgeId === "judge_1")
      .map((r) => `${r.itemId}:${r.criterionKey}`);
    expect(keys).toEqual([
      "it-1:relevance",
      "it-1:distinctiveness:d1",
      "it-1:distinctiveness:d2",
      "it-2:relevance",
      "it-2:distinctiveness:d1",
      "it-2:distinctiveness:d2",
      "it-3:relevance",
      "it-3:distinctiveness:d1",
      "it-3:distinctiveness:d2",
      "it-4:relevance",
      "it-4:distinctiveness:d2",
      "it-4:distinctiveness:d1",
    ]);
  });

  it("uncertain is stored as uncertain and never counted relevant", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(
      scripts(ALL_HIGH, [UNCERTAIN, HIGHLY, HIGHLY, HIGHLY]),
      { config },
    );
    const outcome = await h.core.run(h.ctx());
    const { ratings } = await h.pool.load(RUN_ID);
    expect(ratings["judge_2:it-1@v1:relevance"]).toMatchObject({
      answer: UNCERTAIN,
    });
    expect(ratings["panel:it-1@v1:verdict"]).toMatchObject({
      a: 1,
      n: 2,
      uncertain: 1,
      iCvi: 0.5,
      verdict: "fail",
    });
    expect(outcome).toEqual({ kind: "loop_back", reason: "panel_revision" });
  });

  it("answer outside options fails the attempt and stores nothing", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(
      {
        judge_1: [
          relevanceStep("TEST ONLY not an option"),
          ...relevanceSteps(HIGHLY),
        ],
        judge_2: relevanceSteps(...ALL_HIGH),
      },
      { config },
    );
    await expect(h.core.run(h.ctx())).rejects.toThrow();
    const { ratings } = await h.pool.load(RUN_ID);
    expect(Object.keys(ratings)).toEqual([]);
  });

  it("exclude_from_denominator leaves n smaller and reports the uncertain count", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { uncertain_rule: "exclude_from_denominator" },
    });
    const h = await makePanelHarness(
      scripts(ALL_HIGH, [UNCERTAIN, HIGHLY, HIGHLY, HIGHLY]),
      { config },
    );
    const output = completedOf(await h.core.run(h.ctx()));
    expect(output.uncertainRule).toBe("exclude_from_denominator");
    expect(output.items.find((i) => i.itemId === "it-1")).toMatchObject({
      a: 1,
      n: 1,
      uncertain: 1,
      iCvi: 1,
      verdict: "pass",
    });
  });
});

describe("Content_Panel verdicts and the revision loop", () => {
  it("verdict entry holds indices thresholds and failed criteria", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    await h.core.run(h.ctx());
    const { ratings } = await h.pool.load(RUN_ID);
    const verdict = ratings["panel:it-1@v1:verdict"];
    expect(verdict).toMatchObject({
      criterion: "verdict",
      itemId: "it-1",
      version: 1,
      round: 0,
      a: 0,
      n: 2,
      uncertain: 0,
      uncertainRule: "count_as_not_relevant",
      iCvi: 0,
      thresholds: {
        iCvi: 0.7,
        iCviCmp: "gte",
        kappaStar: 0.5,
        kappaStarCmp: "gt",
      },
      verdict: "fail",
      failed: FAILED_BOTH,
    });
    expect(verdict?.["pc"]).toBeCloseTo(0.25, 12);
    expect(verdict?.["kappaStar"]).toBeCloseTo(-1 / 3, 12);
    expect(ratings["panel:it-2@v1:verdict"]).toMatchObject({
      verdict: "pass",
      failed: [],
      iCvi: 1,
      kappaStar: 1,
    });
  });

  it("failing item appends revision_request and returns loop_back panel_revision", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    const outcome = await h.core.run(h.ctx());
    expect(outcome).toEqual({ kind: "loop_back", reason: "panel_revision" });
    const record = (await h.pool.load(RUN_ID)).record;
    const requests = record.entries.filter(
      (e) => e.kind === "revision_request",
    );
    expect(requests).toHaveLength(1);
    expect(h.planCalls).toHaveLength(0);
  });

  it("no loop_back when boundReached is panel_revision", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    const outcome = await h.core.run(h.ctx({ boundReached: REVISION }));
    expect(outcome.kind).toBe("completed");
    expect(completedOf(outcome).droppedItemIds).toEqual(["it-1"]);
    const record = (await h.pool.load(RUN_ID)).record;
    expect(record.entries.some((e) => e.kind === "revision_request")).toBe(
      false,
    );
  });

  it("no loop_back when boundReached is too_few_items", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    const outcome = await h.core.run(
      h.ctx({ boundReached: { reason: "too_few_items" } }),
    );
    expect(outcome.kind).toBe("completed");
    expect(completedOf(outcome).droppedItemIds).toEqual(["it-1"]);
  });

  it("bound drops failing items with every dropped_items field", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    await h.core.run(h.ctx({ boundReached: REVISION }));
    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runId: RUN_ID,
      itemRef: "it-1@v1",
      stage: "content_panel",
      reason: "i_cvi_below_threshold",
      thresholdValue: 0.7,
      configHash: CONFIG_HASH,
      metricValues: { i_cvi: 0, n: 2, a: 0, uncertain: 0, round: 0 },
    });
    expect(rows[0]?.metricValues?.["kappa_star"]).toBeCloseTo(-1 / 3, 12);
    const record = (await h.pool.load(RUN_ID)).record;
    expect(record.items["it-1"]?.status).toBe("dropped");
    const status = record.entries.find((e) => e.kind === "item_status");
    expect(status?.payload).toEqual({
      itemId: "it-1",
      status: "dropped",
      stage: "content_panel",
      reason: "i_cvi_below_threshold",
      round: 0,
    });
  });

  it("drop writes the first failed criterion as reason and its threshold", async () => {
    // TEST ONLY: three judges, a = 2 of 3. I-CVI 2/3 passes 0.5, k* is below 0.5.
    const config = writePanelConfig(dirs, {
      judgeCount: 3,
      procedure: { i_cvi_threshold: 0.5 },
    });
    const split = [HIGHLY, HIGHLY, HIGHLY, HIGHLY];
    const odd = [NOT_RELEVANT, HIGHLY, HIGHLY, HIGHLY];
    const h = await makePanelHarness(scripts(split, split, odd), { config });
    await h.core.run(h.ctx({ boundReached: REVISION }));
    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      itemRef: "it-1@v1",
      reason: "kappa_star_below_threshold",
      thresholdValue: 0.5,
    });
  });

  it("earlier versions and ratings stay after a revision", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    expect((await h.core.run(h.ctx())).kind).toBe("loop_back");

    const v2 = reviseItem1(2);
    await h.pool.memoryStore.append(RUN_ID, STAGE_RESULT_ID, [
      { kind: "item_version", subject: itemVersionSubject(v2), payload: v2 },
    ]);
    const second = await makePanelHarness(scripts([HIGHLY], [HIGHLY]), {
      config,
      pool: h.pool,
      seed: false,
    });
    const outcome = await second.core.run(
      second.ctx({ resumeState: { loopRound: 1 } }),
    );
    const output = completedOf(outcome);
    expect(second.totalCalls()).toBe(2);
    const { record, ratings } = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.versions.map((v) => v.version)).toEqual([
      1, 2,
    ]);
    expect(Object.keys(ratings)).toEqual(
      expect.arrayContaining([
        "judge_1:it-1@v1:relevance",
        "judge_2:it-1@v1:relevance",
        "panel:it-1@v1:verdict",
        "judge_1:it-1@v2:relevance",
        "judge_2:it-1@v2:relevance",
        "panel:it-1@v2:verdict",
      ]),
    );
    expect(record.entries.some((e) => e.kind === "revision_request")).toBe(
      true,
    );
    expect(output.items.find((i) => i.itemId === "it-1")).toMatchObject({
      version: 2,
      verdict: "pass",
    });
  });

  it("retry after a mid-attempt failure reuses stored ratings and calls the model only for missing ones", async () => {
    const config = writePanelConfig(dirs);
    const first = await makePanelHarness(
      {
        judge_1: relevanceSteps(HIGHLY, HIGHLY),
        judge_2: [
          relevanceStep(HIGHLY),
          step.error(new Error("TEST ONLY boom")),
        ],
      },
      { config },
    );
    await expect(first.core.run(first.ctx())).rejects.toThrow("TEST ONLY boom");
    expect(Object.keys((await first.pool.load(RUN_ID)).ratings)).toEqual([
      "judge_1:it-1@v1:relevance",
      "judge_2:it-1@v1:relevance",
      "judge_1:it-2@v1:relevance",
    ]);

    const retry = await makePanelHarness(
      {
        judge_1: relevanceSteps(HIGHLY, HIGHLY), // it-3, it-4
        judge_2: relevanceSteps(HIGHLY, HIGHLY, HIGHLY), // it-2, it-3, it-4
      },
      { config, pool: first.pool, seed: false },
    );
    completedOf(await retry.core.run(retry.ctx()));
    expect(retry.models["judge_1"]?.streamCount).toBe(2);
    expect(retry.models["judge_2"]?.streamCount).toBe(3);
  });

  it("dropped item_ref is <itemId>@v<version>", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    expect((await h.core.run(h.ctx())).kind).toBe("loop_back");
    const v2 = reviseItem1(2);
    await h.pool.memoryStore.append(RUN_ID, STAGE_RESULT_ID, [
      { kind: "item_version", subject: itemVersionSubject(v2), payload: v2 },
    ]);
    const second = await makePanelHarness(
      scripts([NOT_RELEVANT], [NOT_RELEVANT]),
      {
        config,
        pool: h.pool,
        dropped: h.dropped,
        seed: false,
      },
    );
    await second.core.run(
      second.ctx({ resumeState: { loopRound: 1 }, boundReached: REVISION }),
    );
    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows.map((r) => r.itemRef)).toEqual(["it-1@v2"]);
  });

  it("revision_request payload holds only itemId, version, round and failed", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    await h.core.run(h.ctx());
    const request = (await h.pool.load(RUN_ID)).record.entries.find(
      (e) => e.kind === "revision_request",
    );
    expect(request?.payload).toEqual({
      itemId: "it-1",
      version: 1,
      round: 0,
      failed: FAILED_BOTH,
    });
  });
});

describe("Content_Panel coverage gate", () => {
  it("planCoverage receives boundReached true when ctx.boundReached is set, whatever its reason", async () => {
    const config = writePanelConfig(dirs);
    for (const reason of ["panel_revision", "too_few_items"] as const) {
      const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
      await h.core.run(h.ctx({ boundReached: { reason } }));
      expect(h.planCalls).toHaveLength(1);
      expect(h.planCalls[0]?.boundReached).toBe(true);
    }
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    await h.core.run(h.ctx());
    expect(h.planCalls[0]?.boundReached).toBe(false);
  });

  it("coverage ask plan maps to an ask outcome with the pool copy keys", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { min_items_per_dimension: 2 },
    });
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    const outcome = await h.core.run(h.ctx());
    expect(outcome).toEqual({
      kind: "ask",
      purpose: "coverage:d2",
      question: fill(get("copy", "pool.coverage_question", config), {
        dimension_name: "TEST ONLY dimension two",
        active_count: "1",
        minimum: "2",
      }),
      options: [
        get("copy", "pool.option_rewrite", config),
        get("copy", "pool.option_merge", config),
        get("copy", "pool.option_drop", config),
      ],
    });
  });

  it("coverage decided plan appends its entries and writes its dropped and committee rows", async () => {
    const config = writePanelConfig(dirs, {
      procedure: { min_items_per_dimension: 2 },
    });

    // Scientist answers "drop" for d2: dropped row, item_status and coverage_decision.
    const labels = [
      get("copy", "pool.option_rewrite", config),
      get("copy", "pool.option_merge", config),
      get("copy", "pool.option_drop", config),
    ];
    const s = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    expect((await s.core.run(s.ctx())).kind).toBe("ask");
    s.interrupts.answered = {
      id: "00000000-0000-4000-8000-0000000000a1", // TEST ONLY
      purpose: "coverage:d2",
      options: labels,
      answer: labels[2] as string,
    };
    const resumed = completedOf(
      await s.core.run(s.ctx({ answer: labels[2] as string })),
    );
    expect(resumed.droppedItemIds).toEqual(["it-4"]);
    expect(await s.dropped.listForRun(RUN_ID)).toEqual([
      {
        runId: RUN_ID,
        itemRef: "it-4@v1",
        stage: "content_panel",
        reason: "dimension_dropped",
        metricValues: { dimension_id: "d2" },
        thresholdValue: null,
        configHash: CONFIG_HASH,
      },
    ]);
    const entries = (await s.pool.load(RUN_ID)).record.entries;
    expect(entries.some((e) => e.kind === "coverage_decision")).toBe(true);
    expect((await s.pool.load(RUN_ID)).record.items["it-4"]?.status).toBe(
      "dropped",
    );

    // Business creator: the committee decides, one agent_decisions row, loop_back.
    const b = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    const outcome = await b.core.run(b.ctx({ creatorRole: "business" }));
    expect(outcome).toEqual({ kind: "loop_back", reason: "too_few_items" });
    expect(b.decisions.rows).toEqual([
      {
        runId: RUN_ID,
        stageResultId: STAGE_RESULT_ID,
        stage: "content_panel",
        dimensionId: "d2",
        choice: "rewrite",
        round: 0,
        rationale: fill(get("copy", "pool.committee_rationale", config), {
          dimension_name: "TEST ONLY dimension two",
          active_count: "1",
          minimum: "2",
          choice: get("copy", "pool.option_rewrite", config),
        }),
        configHash: CONFIG_HASH,
      },
    ]);
    const decision = (await b.pool.load(RUN_ID)).record.entries.find(
      (e) => e.kind === "coverage_decision",
    );
    expect(decision?.payload).toMatchObject({
      dimensionId: "d2",
      choice: "rewrite",
      decidedBy: "committee",
    });
  });
});

describe("Content_Panel output and trace", () => {
  it("output validates and holds panel, s-cvi/ave, attainable values and null c and d", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), {
      config,
      planCoverage: PASS_COVERAGE,
    });
    const output = completedOf(await h.core.run(h.ctx()));
    expect(contentPanelOutputSchema.safeParse(output).success).toBe(true);
    expect(output.panel).toEqual([
      { judgeId: "judge_1", vendor: "anthropic", modelId: "test-only-model-1" },
      { judgeId: "judge_2", vendor: "openai", modelId: "test-only-model-2" },
    ]);
    expect(output.attainableICviValues).toEqual([0, 0.5, 1]);
    expect(output.sCviAve).toBe(1);
    expect(output.sCviMeetsThreshold).toBe(true);
    expect(output.items).toHaveLength(4);
    for (const item of output.items) {
      expect(item.c).toBeNull();
      expect(item.d).toBeNull();
      expect(item.verdict).toBe("pass");
    }
    expect(output.activeItemIds).toEqual(["it-1", "it-2", "it-3", "it-4"]);
    expect(output.copyKeys).toEqual({
      label: "labels.llm_content_screening",
      statement: "statements.llm_judges",
    });
  });

  it("trace records carry judge id item id and indicator", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    await h.core.run(h.ctx());
    const records = h.sink.records();
    expect(records).toHaveLength(8);
    const seen = records.map((r) => `${r.judgeId}|${r.itemId}|${r.indicator}`);
    const expected = ["judge_1", "judge_2"].flatMap((j) =>
      SEED_ITEMS.map((i) => `${j}|${i.id}|${i.indicatorId}`),
    );
    expect([...seen].sort()).toEqual([...expected].sort());
    for (const r of records) {
      expect(r.runId).toBe(RUN_ID);
      expect(r.stage).toBe("content_panel");
    }
  });

  // Adapter test 7.1 covers: "stage_results model columns stay null". The core
  // writes no stage_results row, so nothing here can assert it.
  it.skip("stage_results model columns stay null", () => {});
});

/** TEST ONLY revision of it-1: version `version`, based on the one before. */
function reviseItem1(version: number): ItemVersion {
  return {
    itemId: "it-1",
    version,
    text: "TEST ONLY item 1 revised",
    dimensionId: "d1",
    indicatorId: "d1.i1",
    direction: "aligned",
    feature: "behaviour",
    context: "global",
    origin: "ai_revision",
    round: version - 1,
    basedOnVersion: version - 1,
  };
}
