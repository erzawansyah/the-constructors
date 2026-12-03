/**
 * Feature: content-panel, task 9.1. Revision loop with fake neighbours.
 * Validates: FR-PANEL-07, FR-PANEL-28, FR-PANEL-29, FR-PANEL-30,
 * FR-PANEL-31, FR-PANEL-32.
 *
 * The item-writer and language-reviewer steps are fakes that append entries
 * straight to the harness pool. Config values are TEST ONLY (panel-fixtures).
 * No network, no billable call.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { ItemStatusPayload, ItemVersion } from "../../pool/schemas";
import { itemStatusSubject, itemVersionSubject } from "../../pool/subjects";
import { ratingSubject, verdictSubject } from "../schemas";
import {
  HIGHLY,
  NOT_RELEVANT,
  RUN_ID,
  SEED_ITEMS,
  STAGE_RESULT_ID,
  makePanelHarness,
  relevanceSteps,
  writePanelConfig,
  type PanelHarness,
} from "./panel-fixtures";

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

/** TEST ONLY: it-1, it-2 (d1) and it-4 (d2). */
const ITEMS = [SEED_ITEMS[0], SEED_ITEMS[1], SEED_ITEMS[3]].flatMap((i) =>
  i === undefined ? [] : [i],
);

/**
 * Both judges, in call order: round 0 rates it-1, it-2, it-4; round 1 rates
 * only it-1@v2.
 */
function scripts(round1: string) {
  const answers = [NOT_RELEVANT, HIGHLY, HIGHLY, round1];
  return {
    judge_1: relevanceSteps(...answers),
    judge_2: relevanceSteps(...answers),
  };
}

/** Fake item-writer step (@v2, ai_revision) and fake language-reviewer step (stays active). */
async function reviseIt1(h: PanelHarness): Promise<void> {
  const v2: ItemVersion = {
    itemId: "it-1",
    version: 2,
    text: "TEST ONLY item 1 revised",
    dimensionId: "d1",
    indicatorId: "d1.i1",
    direction: "aligned",
    feature: "behaviour",
    context: "global",
    origin: "ai_revision",
    round: 1,
    basedOnVersion: 1,
  };
  await h.pool.memoryStore.append(RUN_ID, STAGE_RESULT_ID, [
    { kind: "item_version", subject: itemVersionSubject(v2), payload: v2 },
  ]);
  const active: ItemStatusPayload = {
    itemId: "it-1",
    status: "active",
    stage: "language_reviewer",
    reason: "TEST ONLY no defect",
    round: 1,
  };
  await h.pool.memoryStore.append(RUN_ID, STAGE_RESULT_ID, [
    { kind: "item_status", subject: itemStatusSubject(active), payload: active },
  ]);
}

describe("Revision loop", () => {
  it("round 0 loops back with one revision_request; round 1 rates only @v2 and passes, @v1 ratings stay", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(HIGHLY), {
      config,
      items: ITEMS,
    });

    const first = await h.core.run(h.ctx());
    expect(first).toEqual({ kind: "loop_back", reason: "panel_revision" });
    let loaded = await h.pool.load(RUN_ID);
    const requests = loaded.record.entries.filter(
      (e) => e.kind === "revision_request",
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.payload).toMatchObject({ itemId: "it-1", version: 1 });
    expect(h.totalCalls()).toBe(6);

    await reviseIt1(h);
    const second = await h.core.run(h.ctx({ resumeState: { loopRound: 1 } }));
    expect(second.kind).toBe("completed");
    if (second.kind !== "completed") return;

    // Only it-1@v2 was rated: one more call per judge.
    expect(h.totalCalls()).toBe(8);
    loaded = await h.pool.load(RUN_ID);
    for (const judge of [1, 2]) {
      expect(
        loaded.ratings[ratingSubject(judge, "it-1", 1, "relevance")],
      ).toMatchObject({ answer: NOT_RELEVANT, version: 1 });
      expect(
        loaded.ratings[ratingSubject(judge, "it-1", 2, "relevance")],
      ).toMatchObject({ answer: HIGHLY, version: 2 });
    }
    expect(loaded.ratings[verdictSubject("it-1", 1)]).toMatchObject({
      verdict: "fail",
    });
    expect(loaded.ratings[verdictSubject("it-1", 2)]).toMatchObject({
      verdict: "pass",
    });

    expect(second.output.activeItemIds).toEqual(["it-1", "it-2", "it-4"]);
    expect(second.output.droppedItemIds).toEqual([]);
    expect(second.output.revisionRoundsUsed).toBe(1);
    const byId = Object.fromEntries(
      second.output.items.map((i) => [i.itemId, i]),
    );
    expect(Object.keys(byId).sort()).toEqual(["it-1", "it-2", "it-4"]);
    expect(byId["it-1"]).toMatchObject({ version: 2, verdict: "pass" });
    expect(byId["it-2"]).toMatchObject({ version: 1, verdict: "pass" });
    expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(0);
  });

  it("a revised item that fails again with boundReached set is dropped with one dropped_items row", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(NOT_RELEVANT), {
      config,
      items: ITEMS,
    });

    expect(await h.core.run(h.ctx())).toEqual({
      kind: "loop_back",
      reason: "panel_revision",
    });
    expect(h.planCalls).toHaveLength(0);
    await reviseIt1(h);

    const bound = await h.core.run(
      h.ctx({
        resumeState: { loopRound: 1 },
        boundReached: { reason: "panel_revision" },
      }),
    );
    expect(bound.kind).toBe("completed");
    if (bound.kind !== "completed") return;

    const rows = await h.dropped.listForRun(RUN_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      itemRef: "it-1@v2",
      stage: "content_panel",
      reason: "i_cvi_below_threshold",
    });
    expect(bound.output.droppedItemIds).toEqual(["it-1"]);
    expect(bound.output.activeItemIds).toEqual(["it-2", "it-4"]);
    const { record } = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("dropped");
    expect(
      record.entries.filter((e) => e.kind === "revision_request"),
    ).toHaveLength(1);

    expect(h.planCalls).toHaveLength(1);
    expect(h.planCalls[0]?.boundReached).toBe(true);
  });
});
