// Feature: interviewer-agent, Property 2: The Rejected_Pair_Memory is idempotent and isolated per pair
/**
 * Property test for the Rejected_Pair_Memory through `decide()`.
 *
 * **Validates: Requirements 1.7, 1.8, 1.9, 1.10, 1.18, 1.19**
 *
 * A generated sequence of `decide()` calls runs over several (vendor, model id)
 * pairs. Each call has a scripted primary outcome: an answer, a
 * Provider_Rejection (ModelError with cause status 400), the no-tool-call shape
 * (text reply), or another provider error (ModelError with cause status 500).
 * The Fake_Model counts the requests per pair. Expected behaviour:
 *  - a pair is remembered after its first Provider_Rejection, and not by any
 *    other outcome (1.7, 1.10);
 *  - after that, a call for the pair sends no primary request and records the
 *    skip message with `fallbackUsed` true (1.8, 1.18);
 *  - another pair is unaffected (1.9, 1.19).
 *
 * fast-check 4.11.0 names used (`fc.assert`, `fc.property`, `fc.array`,
 * `fc.record`, `fc.constantFrom`) were checked in
 * node_modules/fast-check/lib/fast-check.d.ts.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the
 * seed of decide.property.test.ts.
 */
import { ModelError } from "@strands-agents/sdk";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import type { LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import type { Criterion } from "../decision/criterion";
import { decide, type CallContext } from "../decision/decide";
import {
  isRejectedPair,
  resetRejectedPairsForTests,
} from "../decision/rejected-pairs";
import type { BuiltModel, ModelTarget } from "../models/targets";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import { MemorySink } from "../trace/sink";
import { FakeModel, step, type FakeStep } from "./fake-model";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const TEST_ATTEMPTS = 2; // TEST ONLY

/** TEST ONLY pairs. */
const PAIRS = [
  { vendor: "test-only-vendor-a", modelId: "test-only-model-1" },
  { vendor: "test-only-vendor-a", modelId: "test-only-model-2" },
  { vendor: "test-only-vendor-b", modelId: "test-only-model-1" },
] as const;

type Outcome = "answer" | "rejection" | "noToolCall" | "otherError";
const OUTCOMES: readonly Outcome[] = [
  "answer",
  "rejection",
  "noToolCall",
  "otherError",
];

const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "item_writer" };
const CONTEXT: CallContext = {
  runId: null,
  stageResultId: null,
  itemId: null,
  indicator: null,
};
const CRITERION: Criterion = {
  key: "testOnlyKey",
  question: "test-only question?",
  choices: ["alpha", "beta"],
  allowUncertain: true,
};
const PROMPT = { kind: "probe", text: "test-only system prompt" } as const;
const SKIP_PREFIX = "Forced tool choice skipped";

const answerStep = (): FakeStep =>
  step.tool({ [CRITERION.key]: { answer: "alpha" } });
const fallbackStep = (): FakeStep => step.tool({ answer: "beta" });

function scriptFor(outcome: Outcome, skipped: boolean): FakeStep[] {
  if (skipped) return [fallbackStep()];
  switch (outcome) {
    case "answer":
      return [answerStep()];
    case "rejection":
      return [
        step.error(
          new ModelError("test-only rejection", { cause: { status: 400 } }),
        ),
        fallbackStep(),
      ];
    case "noToolCall":
      return [step.text("test-only prose"), fallbackStep()];
    case "otherError":
      return [
        step.error(
          new ModelError("test-only other error", { cause: { status: 500 } }),
        ),
      ];
  }
}

describe("interviewer-agent Property 2: Rejected_Pair_Memory", () => {
  const temp = useTempDirs();

  beforeEach(() => {
    resetRejectedPairsForTests();
  });

  function configDir(): LoadOptions {
    const dir = temp.makeTempDir();
    const config = YAML.parse(readCommittedConfigText("model")) as Record<
      string,
      unknown
    >;
    config[STRUCTURED_OUTPUT_ATTEMPTS_KEY] = TEST_ATTEMPTS;
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  it("is idempotent per pair and isolated across pairs", async () => {
    const config = configDir();
    const calls = fc.array(
      fc.record({
        pair: fc.constantFrom(0, 1, 2),
        outcome: fc.constantFrom(...OUTCOMES),
      }),
      { minLength: 1, maxLength: 12 },
    );

    await fc.assert(
      fc.asyncProperty(calls, async (sequence) => {
        resetRejectedPairsForTests();
        const expectedRemembered = new Set<number>();
        const primaryRequests = [0, 0, 0];
        const expectedPrimary = [0, 0, 0];

        for (const { pair, outcome } of sequence) {
          const pairDef = PAIRS[pair]!;
          const skipped = expectedRemembered.has(pair);
          const fake = new FakeModel(scriptFor(outcome, skipped));
          const built: BuiltModel = {
            model: fake,
            target: STAGE_TARGET,
            // The memory keys on the exact string; the cast keeps vendor spellings out of this file.
            vendor: pairDef.vendor as BuiltModel["vendor"],
            modelId: pairDef.modelId,
            settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
          };
          const sink = new MemorySink();

          let threw = false;
          try {
            await decide({
              built,
              prompt: PROMPT,
              input: "test-only input",
              criterion: CRITERION,
              context: CONTEXT,
              sink,
              config,
            });
          } catch {
            threw = true;
          }

          const records = sink.records();
          expect(records).toHaveLength(1);
          const record = records[0]!;

          if (skipped) {
            // No primary request: the only request is the fallback (1.8, 1.18).
            expect(fake.streamCount).toBe(1);
            expect(threw).toBe(false);
            expect(record.fallbackUsed).toBe(true);
            expect(record.errorMessage?.startsWith(SKIP_PREFIX)).toBe(true);
            expect(record.tokenUsage?.primary ?? null).toBeNull();
          } else {
            primaryRequests[pair] = primaryRequests[pair]! + 1;
            expectedPrimary[pair] = expectedPrimary[pair]! + 1;
            expect(threw).toBe(outcome === "otherError");
            expect(record.fallbackUsed).toBe(
              outcome === "rejection" || outcome === "noToolCall",
            );
            if (outcome === "rejection") expectedRemembered.add(pair);
          }

          // Memory state matches the model for every pair (1.7, 1.9, 1.10, 1.19).
          PAIRS.forEach((p, index) => {
            expect(isRejectedPair(p.vendor, p.modelId)).toBe(
              expectedRemembered.has(index),
            );
          });
        }

        // A remembered pair saw exactly the primary requests made up to and
        // including its first rejection, and none after (1.18).
        expect(primaryRequests).toEqual(expectedPrimary);
        for (const pair of expectedRemembered) {
          const firstRejection = sequence.findIndex(
            (c) => c.pair === pair && c.outcome === "rejection",
          );
          const upTo = sequence
            .slice(0, firstRejection + 1)
            .filter((c) => c.pair === pair).length;
          expect(primaryRequests[pair]).toBe(upTo);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
