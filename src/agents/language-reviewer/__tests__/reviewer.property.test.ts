/**
 * Feature: item-pool, task 9.4. Language_Reviewer properties 14 to 18.
 *
 * Pure-enough: a scripted Fake_Model, MemoryPoolStore, a fake clock and a
 * temporary TEST ONLY config; no network. The limit is 1, so the scripted
 * calls run in a fixed order. Generators were checked against the installed
 * fast-check 4.x types (fc.array, fc.constantFrom, fc.integer, fc.record,
 * fc.asyncProperty).
 *
 * Seed: fixed at 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { beforeEach, describe, it } from "vitest";

import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { FakeStep } from "../../__tests__/fake-model";
import {
  RUN_ID,
  makeReviewHarness,
  runArgs,
  script,
  writeReviewConfig,
  type SeedItem,
} from "./helpers";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS } as const;

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

type Rule = "keep_flagged" | "drop";
type DefectAnswer = "no" | "yes" | "uncertain";
type AttrAnswer = "no" | "yes" | "uncertain";
type NegAnswer = "none" | "single" | "multiple" | "uncertain";

interface ItemPlan {
  readonly db: DefectAnswer; // double_barreled: defect
  readonly neg: NegAnswer; // negation: negation_multiple (defect) is active
  readonly dir: AttrAnswer; // direction: attribute
}

const itemPlanArb: fc.Arbitrary<ItemPlan> = fc.record({
  db: fc.constantFrom<DefectAnswer>("no", "yes", "uncertain"),
  neg: fc.constantFrom<NegAnswer>("none", "single", "multiple", "uncertain"),
  dir: fc.constantFrom<AttrAnswer>("no", "yes", "uncertain"),
});

/** Item texts are distinct and contain the quote `item`, so every quote is valid. */
function itemsFor(n: number): SeedItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `it-${i + 1}`,
    dimensionId: "d1",
    indicatorId: "d1.i1",
    text: `TEST ONLY item ${i + 1}`,
  }));
}

const QUOTE = "item";

function stepFor(key: string, answer: string): FakeStep {
  if (key === "negation") return script.answer(key, answer);
  return answer === "uncertain"
    ? script.answer(key, "uncertain")
    : script.bool(key, answer === "yes");
}

interface ExpectedItem {
  readonly calls: number; // decision calls made
  readonly quotes: number;
  readonly dropReason: string | null;
  readonly steps: FakeStep[];
}

/** Applies the drop rule to one item plan. The model of the stage, written independently of reviewer.ts. */
function expectItem(plan: ItemPlan, rule: Rule): ExpectedItem {
  const keys: [string, string][] = [
    ["double_barreled", plan.db],
    ["negation", plan.neg],
    ["direction", plan.dir],
  ];
  const steps: FakeStep[] = [];
  let calls = 0;
  let quotes = 0;
  for (const [key, answer] of keys) {
    steps.push(stepFor(key, answer));
    calls += 1;
    const raised =
      key === "negation"
        ? answer === "multiple" // negation_single is not active
        : answer === "yes";
    if (raised) {
      steps.push(script.quote(QUOTE));
      quotes += 1;
    }
    const defect = key === "double_barreled" || key === "negation";
    if (defect && raised) {
      return {
        calls,
        quotes,
        dropReason: key === "negation" ? "negation_multiple" : key,
        steps,
      };
    }
    if (defect && answer === "uncertain" && rule === "drop") {
      const flag = key === "negation" ? "negation_multiple" : key;
      return { calls, quotes, dropReason: `${flag}_uncertain`, steps };
    }
  }
  return { calls, quotes, dropReason: null, steps };
}

const scenarioArb = fc.record({
  plans: fc.array(itemPlanArb, { minLength: 1, maxLength: 4 }),
  rule: fc.constantFrom<Rule>("keep_flagged", "drop"),
});

async function runScenario(s: { plans: ItemPlan[]; rule: Rule }) {
  const items = itemsFor(s.plans.length);
  const expected = s.plans.map((p) => expectItem(p, s.rule));
  const steps = expected.flatMap((e) => e.steps);
  const config = writeReviewConfig(dirs, { rule: s.rule });
  const h = await makeReviewHarness(steps, config, { items });
  const changed = items.map((i) => i.id);
  const result = await h.reviewer.run({
    ...runArgs(changed),
    input: { ...runArgs(changed).input, activeItemIds: changed },
  });
  return { items, expected, steps, config, h, result, changed };
}

describe("Language_Reviewer properties", () => {
  /**
   * Property 14: Drop rule. An item is dropped exactly when a defect flag is
   * raised, or a defect decision is uncertain under `drop`; an attribute never drops.
   * **Validates: Requirements FR-LANG-2.1, FR-LANG-2.2, FR-LANG-2.3**
   */
  it("Property 14: drop rule", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const { items, expected, h, result } = await runScenario(s);
        if (result.kind !== "completed") return false;
        const record = await h.pool.load(RUN_ID);
        const rows = await h.dropped.listForRun(RUN_ID);
        return items.every((item, i) => {
          const reason = expected[i]?.dropReason ?? null;
          const status = record.items[item.id]?.status;
          const row = rows.filter((r) => r.itemRef === `${item.id}@v1`);
          return reason === null
            ? status === "active" && row.length === 0
            : status === "dropped" &&
                row.length === 1 &&
                row[0]?.reason === reason &&
                row[0]?.stage === "language_reviewer";
        });
      }),
      PARAMS,
    );
  });

  /**
   * Property 15: Uncertain is preserved. An uncertain answer is stored as
   * uncertain, never as a boolean or an option, and under `keep_flagged` it
   * never drops by itself.
   * **Validates: Requirements FR-LANG-2.5, FR-LANG-2.6**
   */
  it("Property 15: uncertain is preserved", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const { items, expected, h, result } = await runScenario(s);
        if (result.kind !== "completed") return false;
        const record = await h.pool.load(RUN_ID);
        for (let i = 0; i < items.length; i += 1) {
          const plan = s.plans[i];
          const item = items[i];
          if (plan === undefined || item === undefined) return false;
          const asked = ["double_barreled", "negation", "direction"] as const;
          const answers = [plan.db, plan.neg, plan.dir];
          const reached = expected[i]?.calls ?? 0;
          for (let k = 0; k < reached; k += 1) {
            const key = asked[k];
            const payload = record.entries.flatMap((e) =>
              e.kind === "language_flag" &&
              e.payload.part === "decision" &&
              e.payload.itemId === item.id &&
              e.payload.decisionKey === key
                ? [e.payload]
                : [],
            )[0];
            if (payload === undefined) return false;
            const isUncertain = answers[k] === "uncertain";
            if ((payload.answer.kind === "uncertain") !== isUncertain)
              return false;
            if (isUncertain && payload.flags.some((f) => f.raised))
              return false;
          }
          // Under keep_flagged an item with only uncertain answers stays active.
          const onlyUncertain = [plan.db, plan.neg, plan.dir].every(
            (a) =>
              a === "uncertain" || a === "no" || a === "none" || a === "single",
          );
          if (s.rule === "keep_flagged" && onlyUncertain) {
            if (record.items[item.id]?.status !== "active") return false;
          }
        }
        return true;
      }),
      PARAMS,
    );
  });

  /**
   * Property 16: Call count. Decision calls equal the keys asked before each
   * item's drop or the end, plus one quote call per raised answer; the model
   * is called exactly that many times.
   * **Validates: Requirements FR-LANG-1.9, FR-LANG-3.2**
   */
  it("Property 16: call count", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const { expected, h, result } = await runScenario(s);
        if (result.kind !== "completed") return false;
        const decisions = expected.reduce((n, e) => n + e.calls, 0);
        const quotes = expected.reduce((n, e) => n + e.quotes, 0);
        const skipped = expected.reduce((n, e) => n + (3 - e.calls), 0);
        const m = result.output.metrics;
        return (
          h.model.streamCount === decisions + quotes &&
          m.decisions === decisions &&
          m.quotes === quotes &&
          m.skippedAfterDrop === skipped &&
          m.reused === 0
        );
      }),
      PARAMS,
    );
  });

  /**
   * Property 17: A second attempt makes zero calls. After a completed
   * attempt, the same input over the same stores makes no model call, builds
   * no model, adds no entry and returns the same output.
   * **Validates: Requirements FR-LANG-5.6**
   */
  it("Property 17: a second attempt makes zero calls", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const { h, result, config, changed } = await runScenario(s);
        if (result.kind !== "completed") return false;
        const before = (await h.pool.load(RUN_ID)).entries.length;
        const rowsBefore = (await h.dropped.listForRun(RUN_ID)).length;
        const again = await makeReviewHarness([], config, {
          pool: h.pool,
          dropped: h.dropped,
          seed: false,
        });
        const second = await again.reviewer.run({
          ...runArgs(changed),
          input: { ...runArgs(changed).input, activeItemIds: changed },
        });
        const after = (await h.pool.load(RUN_ID)).entries.length;
        const rowsAfter = (await h.dropped.listForRun(RUN_ID)).length;
        return (
          second.kind === "completed" &&
          again.model.streamCount === 0 &&
          again.builds.count === 0 &&
          after === before &&
          rowsAfter === rowsBefore &&
          JSON.stringify(second.output.activeItemIds) ===
            JSON.stringify(result.output.activeItemIds)
        );
      }),
      PARAMS,
    );
  });

  /**
   * Property 18: A stored quote is a substring of the item text. Any quote
   * the model returns that is not in the text fails the attempt; every stored
   * quote occurs in the text of its item.
   * **Validates: Requirements FR-LANG-3.2**
   */
  it("Property 18: a stored quote is a substring of the item text", async () => {
    const quoteArb = fc.oneof(
      fc.constantFrom("item", "TEST ONLY", "TEST ONLY item", "ONLY  item"), // whitespace may differ
      fc.string({ minLength: 1, maxLength: 12 }),
    );
    await fc.assert(
      fc.asyncProperty(quoteArb, async (quote) => {
        const config = writeReviewConfig(dirs);
        const h = await makeReviewHarness(
          [script.bool("double_barreled", true), script.quote(quote)],
          config,
          { modelOptions: { repeatLast: true } },
        );
        const outcome = await h.reviewer.run(runArgs(["it-1"])).then(
          () => "ok" as const,
          () => "failed" as const,
        );
        const record = await h.pool.load(RUN_ID);
        const quotes = record.entries.flatMap((e) =>
          e.kind === "language_flag" && e.payload.part === "quote"
            ? [e.payload.quote]
            : [],
        );
        const text = "TEST ONLY item 1";
        const norm = (s: string) => s.replace(/\s+/g, " ").trim();
        const inText = norm(quote) !== "" && norm(text).includes(norm(quote));
        return outcome === "ok"
          ? inText &&
              quotes.length === 1 &&
              norm(text).includes(norm(quotes[0] ?? "\u0000"))
          : !inText && quotes.length === 0;
      }),
      PARAMS,
    );
  });
});
