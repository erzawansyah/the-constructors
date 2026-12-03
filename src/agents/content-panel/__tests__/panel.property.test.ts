/**
 * Feature: content-panel, task 6.4. Properties 7, 8 and 9 of the Content_Panel core.
 * fast-check names verified against node_modules/fast-check (fc.assert,
 * fc.asyncProperty, fc.integer, fc.boolean, fc.array, fc.constantFrom).
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 *
 * Generated: a pool of 1 to 4 items (prefix of SEED_ITEMS), 2 or 3 Fake_Model
 * Judges, and one answer per Judge and item (a configured option or
 * 'uncertain'). `planCoverage` is the always-`pass` stub, so only the panel's
 * own loop_back decision is observed. Config comes from `writePanelConfig`.
 *
 * Property 9 inspects every message recorded by each Judge's Fake_Model. The
 * answer strings are the TEST ONLY option texts of `panel-fixtures.ts`; the
 * word 'uncertain' is excluded from the leak check because it may legitimately
 * appear in prompt text.
 */
import * as fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";

import { useTempDirs } from "@/lib/config/__tests__/fixtures";
import type { LoadOptions } from "@/lib/config";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import { panelRatingPayloadSchema } from "../schemas";
import type { PanelOutcome } from "../panel";
import {
  PASS_COVERAGE,
  RELEVANCE_OPTIONS,
  RUN_ID,
  SEED_ITEMS,
  UNCERTAIN,
  makePanelHarness,
  relevanceSteps,
  writePanelConfig,
  type PanelHarness,
} from "./panel-fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const MAX_ITEMS = 4;
const MAX_JUDGES = 3;

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

const answerArb = fc.constantFrom<string>(...RELEVANCE_OPTIONS, UNCERTAIN);

interface Scenario {
  itemCount: number;
  judgeCount: 2 | 3;
  /** answers[judge][item]; sliced to the generated sizes. */
  answers: string[][];
  bound: boolean;
}

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  itemCount: fc.integer({ min: 1, max: MAX_ITEMS }),
  judgeCount: fc.constantFrom<2 | 3>(2, 3),
  answers: fc.array(
    fc.array(answerArb, { minLength: MAX_ITEMS, maxLength: MAX_ITEMS }),
    { minLength: MAX_JUDGES, maxLength: MAX_JUDGES },
  ),
  bound: fc.boolean(),
});

/** Config directories are written once per judge count, not once per run. */
function configs(): Record<2 | 3, LoadOptions> {
  return {
    2: writePanelConfig(dirs, { judgeCount: 2 }),
    3: writePanelConfig(dirs, { judgeCount: 3 }),
  };
}

function scriptsOf(s: Scenario): Record<string, ReturnType<typeof relevanceSteps>> {
  const out: Record<string, ReturnType<typeof relevanceSteps>> = {};
  for (let j = 0; j < s.judgeCount; j++) {
    out[`judge_${j + 1}`] = relevanceSteps(
      ...(s.answers[j] as string[]).slice(0, s.itemCount),
    );
  }
  return out;
}

function harnessOf(
  s: Scenario,
  config: LoadOptions,
  shared?: Pick<PanelHarness, "pool" | "dropped" | "decisions">,
): Promise<PanelHarness> {
  return makePanelHarness(
    shared === undefined
      ? scriptsOf(s)
      : Object.fromEntries(
          Array.from({ length: s.judgeCount }, (_, j) => [`judge_${j + 1}`, []]),
        ),
    {
      config,
      items: SEED_ITEMS.slice(0, s.itemCount),
      planCoverage: PASS_COVERAGE,
      ...(shared === undefined ? {} : { ...shared, seed: false }),
    },
  );
}

const boundOf = (s: Scenario) =>
  s.bound ? ({ boundReached: { reason: "panel_revision" } } as const) : {};

async function failingVerdictCount(h: PanelHarness): Promise<number> {
  const { ratings } = await h.pool.load(RUN_ID);
  return Object.values(ratings).filter((raw) => {
    const p = panelRatingPayloadSchema.parse(raw);
    return p.criterion === "verdict" && p.verdict === "fail";
  }).length;
}

function textOf(messages: readonly unknown[]): string {
  return messages
    .map((m) =>
      ((m as { content?: { text?: string }[] }).content ?? [])
        .map((b) => b.text ?? "")
        .join(""),
    )
    .join("\n");
}

describe("Content_Panel core properties", () => {
  // Feature: content-panel, Property 7: loop_back only when a failing item exists and no bound is reached
  it("Property 7: loop_back panel_revision iff a failing item exists and boundReached is undefined", async () => {
    // **Validates: Requirements FR-PANEL-28, FR-PANEL-30**
    const cfg = configs();
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        resetRejectedPairsForTests();
        const h = await harnessOf(s, cfg[s.judgeCount]);
        const outcome: PanelOutcome = await h.core.run(h.ctx(boundOf(s)));
        const failing = await failingVerdictCount(h);
        if (s.bound) {
          expect(outcome.kind).not.toBe("loop_back");
        } else if (failing > 0) {
          expect(outcome).toEqual({ kind: "loop_back", reason: "panel_revision" });
        } else {
          expect(outcome.kind).not.toBe("loop_back");
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: content-panel, Property 8: a second identical attempt makes no model call and adds no entry
  it("Property 8: a second identical attempt on the same store makes zero model calls and adds no entry", async () => {
    // **Validates: Requirements FR-PANEL-13, FR-PANEL-33**
    const cfg = configs();
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        resetRejectedPairsForTests();
        const first = await harnessOf(s, cfg[s.judgeCount]);
        const firstOutcome = await first.core.run(first.ctx(boundOf(s)));
        const before = (await first.pool.load(RUN_ID)).record.entries;
        const snapshot = JSON.stringify(before);

        const second = await harnessOf(s, cfg[s.judgeCount], {
          pool: first.pool,
          dropped: first.dropped,
          decisions: first.decisions,
        });
        const secondOutcome = await second.core.run(second.ctx(boundOf(s)));
        const after = (await second.pool.load(RUN_ID)).record.entries;

        expect(second.totalCalls()).toBe(0);
        expect(after.length).toBe(before.length);
        expect(JSON.stringify(after)).toBe(snapshot);
        expect(secondOutcome.kind).toBe(firstOutcome.kind);
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: content-panel, Property 9: a Judge never sees another Judge's answer
  it("Property 9: no model input contains an answer given by another Judge for the same item", async () => {
    // **Validates: Requirements FR-PANEL-11**
    const cfg = configs();
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        resetRejectedPairsForTests();
        const h = await harnessOf(s, cfg[s.judgeCount]);
        await h.core.run(h.ctx(boundOf(s)));
        for (let j = 0; j < s.judgeCount; j++) {
          const model = h.models[`judge_${j + 1}`];
          expect(model).toBeDefined();
          // One relevance call per item, in pool order (mode is off).
          expect(model?.messages.length).toBe(s.itemCount);
          for (let k = 0; k < s.itemCount; k++) {
            const text = textOf(model?.messages[k] ?? []);
            for (let other = 0; other < s.judgeCount; other++) {
              if (other === j) continue;
              const answer = (s.answers[other] as string[])[k] as string;
              if (answer === UNCERTAIN) continue;
              expect(text).not.toContain(answer);
            }
          }
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  it("sanity: the generators cover the declared bounds", () => {
    expect(SEED_ITEMS.length).toBeGreaterThanOrEqual(MAX_ITEMS);
  });
});
