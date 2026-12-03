/**
 * Item_Writer properties 6, 7 and 8 (item-pool task 6.6).
 *
 * fast-check names used (`fc.assert`, `fc.asyncProperty`, `fc.array`,
 * `fc.string`, `fc.constantFrom`, `fc.integer`, `fc.tuple`) were checked
 * against the installed fast-check types, as in the other agent property
 * tests. All fixtures and config values are TEST ONLY. Seed: fixed at
 * 20260101 (TEST ONLY), the constant of the other agent property tests.
 *
 * **Validates: Requirements FR-ITEM-5.2, FR-ITEM-7.1, FR-ITEM-7.2, FR-ITEM-12.7**
 */
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";

import { useTempDirs } from "@/lib/config/__tests__/fixtures";

import { step, type FakeStep } from "../../__tests__/fake-model";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import {
  RUN_ID,
  adaptiveTexts,
  args,
  makeHarness,
  testReport,
  writeTestConfig,
} from "./helpers";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;
// Counts per generation call under the TEST ONLY config: d1.i1, d1.i2, d2.i1.
const COUNTS = [2, 2, 4] as const;
const TOTAL = 8;

const dirs = useTempDirs();

beforeEach(() => {
  resetRejectedPairsForTests();
});

const featureArb = fc.constantFrom(
  "behaviour",
  "feeling",
  "cognition",
  "preference",
  "self_belief",
);
const contextArb = fc.constantFrom("global", "specific");

/** TOTAL written items: a free body (markup characters allowed), feature and context. */
const writtenArb = fc.array(
  fc.record({
    body: fc.string({ maxLength: 30 }),
    feature: featureArb,
    context: contextArb,
  }),
  { minLength: TOTAL, maxLength: TOTAL },
);

type Written = { body: string; feature: string; context: string };

/** Unique, non-duplicate texts: the position prefix keeps normalized texts distinct. */
function textsOf(written: readonly Written[]): string[] {
  return written.map((w, i) => `TEST ONLY #${i + 1} ${w.body}`);
}

function scriptOf(written: readonly Written[]): FakeStep[] {
  const texts = textsOf(written);
  const steps: FakeStep[] = [];
  let at = 0;
  for (const count of COUNTS) {
    steps.push(
      step.tool({
        items: written.slice(at, at + count).map((w, j) => ({
          text: texts[at + j],
          feature: w.feature,
          context: w.context,
        })),
      }),
    );
    at += count;
  }
  return steps;
}

describe("item-pool Item_Writer properties", () => {
  // Feature: item-pool, Property 6: One direction only
  it("Property 6: every stored item is aligned and a model-written direction is rejected", async () => {
    const config = writeTestConfig(dirs);
    await fc.assert(
      fc.asyncProperty(
        writtenArb,
        fc.constantFrom("reverse", "aligned", "negative"),
        async (written, direction) => {
          // Aligned path: the model writes no direction; every stored version is aligned.
          const ok = makeHarness(scriptOf(written), config);
          await ok.writer.run(args(testReport()));
          const record = await ok.pool.load(RUN_ID);
          expect(record.itemIds).toHaveLength(TOTAL);
          for (const id of record.itemIds) {
            for (const v of record.items[id]?.versions ?? []) {
              expect(v.direction).toBe("aligned");
            }
          }

          // A model that writes a direction field fails the structured attempt; nothing is stored.
          const bad = makeHarness(
            [
              step.tool({
                items: [
                  { text: "TEST ONLY x", feature: "behaviour", context: "global", direction },
                  { text: "TEST ONLY y", feature: "behaviour", context: "global", direction },
                ],
              }),
            ],
            config,
            { repeatLast: true },
          );
          await expect(bad.writer.run(args(testReport()))).rejects.toThrow();
          expect((await bad.pool.load(RUN_ID)).itemIds).toEqual([]);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: item-pool, Property 7: The n-th Adaptive_Block holds exactly the earlier texts
  it("Property 7: the n-th generation call sees exactly the texts of calls before it", async () => {
    const config = writeTestConfig(dirs);
    await fc.assert(
      fc.asyncProperty(writtenArb, async (written) => {
        const texts = textsOf(written);
        const h = makeHarness(scriptOf(written), config);
        await h.writer.run(args(testReport()));
        expect(h.model.streamCount).toBe(COUNTS.length);
        let before = 0;
        COUNTS.forEach((count, n) => {
          expect(adaptiveTexts(h.model, n)).toEqual(texts.slice(0, before));
          before += count;
        });
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  // Feature: item-pool, Property 8: A complete pool with no open request makes zero model calls
  it("Property 8: a rerun on a complete pool with no open request makes zero model calls", async () => {
    const config = writeTestConfig(dirs);
    await fc.assert(
      fc.asyncProperty(
        writtenArb,
        fc.integer({ min: 0, max: 5 }),
        async (written, round) => {
          const first = makeHarness(scriptOf(written), config);
          const done = await first.writer.run(args(testReport(), round));
          const before = (await first.pool.load(RUN_ID)).entries.length;

          const again = makeHarness([], config, {}, {
            pool: first.pool,
            dropped: first.dropped,
          });
          const result = await again.writer.run(args(testReport(), round));
          expect(again.model.streamCount).toBe(0);
          expect(again.builds.count).toBe(0);
          expect(result.kind).toBe("completed");
          expect((await first.pool.load(RUN_ID)).entries).toHaveLength(before);
          if (done.kind === "completed" && result.kind === "completed") {
            expect(result.output.activeItemIds).toEqual(done.output.activeItemIds);
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
