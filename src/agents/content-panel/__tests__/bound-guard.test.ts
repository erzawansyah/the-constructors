/**
 * Feature: content-panel, task 6.4a. Bound guard.
 * Validates: FR-PANEL-28, FR-PANEL-30, FR-PANEL-34, FR-PANEL-35.
 *
 * A stage returns no `loop_back` of any reason while `ctx.boundReached` is
 * set, because the orchestrator throws `InvalidLoopBack`. Uses item-pool's
 * real `planCoverage` and its in-memory store. Config values are TEST ONLY
 * (see panel-fixtures.ts). No network, no billable call.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { get } from "@/lib/config/get";
import { useTempDirs } from "@/lib/config/__tests__/fixtures";
import { stageOutcomeSchema } from "@/pipeline/outcomes";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import {
  planCoverage,
  type CoveragePlan,
  type PlanCoverageArgs,
} from "../../pool/coverage";
import { coverageDecisionSubject } from "../../pool/subjects";
import type { PanelOutcome } from "../panel";
import {
  HIGHLY,
  NOT_RELEVANT,
  RUN_ID,
  makePanelHarness,
  relevanceSteps,
  writePanelConfig,
} from "./panel-fixtures";

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

const ALL_HIGH = [HIGHLY, HIGHLY, HIGHLY, HIGHLY];
/** it-1 rated not relevant by every judge. */
const IT1_FAILS = [NOT_RELEVANT, HIGHLY, HIGHLY, HIGHLY];
/** TEST ONLY: d2 holds one item, so a minimum of 2 leaves d2 deficient. */
const MIN_TWO = { min_items_per_dimension: 2 } as const;
const PANEL_REVISION = { reason: "panel_revision" } as const;
const TOO_FEW = { reason: "too_few_items" } as const;
const INTERRUPT_ID = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY

function scripts(...perJudge: string[][]) {
  return Object.fromEntries(
    perJudge.map((answers, i) => [
      `judge_${i + 1}`,
      relevanceSteps(...answers),
    ]),
  );
}

/** Real `planCoverage`, with every returned plan recorded. */
function recordingPlan() {
  const plans: CoveragePlan[] = [];
  return {
    plans,
    planCoverage: (args: PlanCoverageArgs): CoveragePlan => {
      const plan = planCoverage(args);
      plans.push(plan);
      return plan;
    },
  };
}

function checked(outcome: PanelOutcome): PanelOutcome {
  expect(stageOutcomeSchema.safeParse(outcome).success).toBe(true);
  return outcome;
}

async function revisionRequests(
  h: Awaited<ReturnType<typeof makePanelHarness>>,
): Promise<number> {
  const { record } = await h.pool.load(RUN_ID);
  return record.entries.filter((e) => e.kind === "revision_request").length;
}

describe("Bound guard: no loop_back while boundReached is set", () => {
  it("no loop_back when ctx.boundReached has reason panel_revision and an item fails", async () => {
    const config = writePanelConfig(dirs);
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });
    const outcome = checked(
      await h.core.run(
        h.ctx({ resumeState: { loopRound: 2 }, boundReached: PANEL_REVISION }),
      ),
    );
    expect(outcome.kind).not.toBe("loop_back");
    expect(outcome.kind).toBe("completed");
    if (outcome.kind !== "completed") return;
    expect(outcome.output.droppedItemIds).toEqual(["it-1"]);
    expect(await revisionRequests(h)).toBe(0);
    expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(1);
  });

  it("no loop_back when ctx.boundReached has reason too_few_items and a dimension is below the minimum", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    // Business: the committee continues.
    const business = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), {
      config,
    });
    const b = checked(
      await business.core.run(
        business.ctx({ creatorRole: "business", boundReached: TOO_FEW }),
      ),
    );
    expect(b.kind).not.toBe("loop_back");
    expect(b.kind).toBe("completed");
    // Scientist: asked, never looped.
    const scientist = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), {
      config,
    });
    const s = checked(
      await scientist.core.run(scientist.ctx({ boundReached: TOO_FEW })),
    );
    expect(s.kind).not.toBe("loop_back");
    expect(s.kind).toBe("ask");
  });

  it("Scientist is offered only merge and drop when boundReached is set, whatever its reason", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    const labels = [
      get("copy", "pool.option_merge", config),
      get("copy", "pool.option_drop", config),
    ];
    for (const bound of [PANEL_REVISION, TOO_FEW]) {
      const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
      const outcome = checked(await h.core.run(h.ctx({ boundReached: bound })));
      expect(outcome.kind).toBe("ask");
      if (outcome.kind !== "ask") continue;
      expect(outcome.options).toEqual(labels);
    }
  });

  it("Business gets a continue Committee_Decision and no loop_back when boundReached is set", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    const spy = recordingPlan();
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), {
      config,
      planCoverage: spy.planCoverage,
    });
    const outcome = checked(
      await h.core.run(
        h.ctx({ creatorRole: "business", boundReached: PANEL_REVISION }),
      ),
    );
    expect(outcome.kind).not.toBe("loop_back");
    expect(outcome.kind).toBe("completed");
    expect(h.decisions.rows).toHaveLength(1);
    expect(h.decisions.rows[0]).toMatchObject({
      dimensionId: "d2",
      choice: "continue",
      stage: "content_panel",
    });
    expect(spy.plans[0]).toMatchObject({ kind: "decided", outcome: "pass" });
  });

  it("a rewrite decision of this round with boundReached set plans pass", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    const spy = recordingPlan();
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), {
      config,
      planCoverage: spy.planCoverage,
    });
    const decision = {
      dimensionId: "d2",
      choice: "rewrite",
      toDimensionId: null,
      decidedBy: "creator",
      round: 1,
      stage: "content_panel",
      interruptId: INTERRUPT_ID,
      decisionId: null,
    } as const;
    await h.pool.appendEntries(RUN_ID, null, [
      {
        kind: "coverage_decision",
        subject: coverageDecisionSubject(decision),
        payload: decision,
      },
    ]);
    const outcome = checked(
      await h.core.run(
        h.ctx({ resumeState: { loopRound: 1 }, boundReached: PANEL_REVISION }),
      ),
    );
    expect(spy.plans).toHaveLength(1);
    expect(spy.plans[0]).toMatchObject({ kind: "decided", outcome: "pass" });
    expect(outcome.kind).not.toBe("loop_back");
    expect(outcome.kind).toBe("completed");
  });

  it("with boundReached undefined and a dimension below the minimum the stage may return loop_back too_few_items", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    const h = await makePanelHarness(scripts(ALL_HIGH, ALL_HIGH), { config });
    const outcome = checked(
      await h.core.run(h.ctx({ creatorRole: "business" })),
    );
    expect(outcome).toEqual({ kind: "loop_back", reason: "too_few_items" });
  });

  it("resume after an ask sees boundReached undefined: failing items dropped in the first attempt stay dropped, so no panel_revision loop_back and no second revision_request", async () => {
    const config = writePanelConfig(dirs, { procedure: MIN_TWO });
    const h = await makePanelHarness(scripts(IT1_FAILS, IT1_FAILS), { config });

    // First attempt, bound reached: it-1 is dropped, d2 is below the minimum.
    const first = checked(
      await h.core.run(
        h.ctx({ resumeState: { loopRound: 1 }, boundReached: PANEL_REVISION }),
      ),
    );
    expect(first.kind).toBe("ask");
    if (first.kind !== "ask") return;
    expect(first.options).not.toBeNull();
    const labels = first.options as string[];
    const dropLabel = get("copy", "pool.option_drop", config);
    expect(labels).toContain(dropLabel);
    expect(await h.dropped.listForRun(RUN_ID)).toHaveLength(1);
    expect(await revisionRequests(h)).toBe(0);

    // Resume: the orchestrator keeps boundReached in memory only.
    h.interrupts.answered = {
      id: INTERRUPT_ID,
      purpose: first.purpose,
      options: labels,
      answer: dropLabel,
    };
    const second = checked(
      await h.core.run(
        h.ctx({ resumeState: { loopRound: 1 }, answer: dropLabel }),
      ),
    );
    expect(second.kind).not.toBe("loop_back");
    expect(second.kind).toBe("completed");
    if (second.kind !== "completed") return;
    // droppedItemIds lists this attempt's drops only (design: "dropped in this attempt").
    expect(second.output.droppedItemIds).toEqual(["it-4"]);
    expect(second.output.activeItemIds).toEqual(["it-2", "it-3"]);
    expect(await revisionRequests(h)).toBe(0);
    const { record } = await h.pool.load(RUN_ID);
    expect(record.items["it-1"]?.status).toBe("dropped");
    expect(h.totalCalls()).toBe(8); // nothing rated again
  });
});
