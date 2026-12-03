// Feature: literature-agent, Property 7: The Research_Loop never exceeds its bound and traces each request
// Validates: Requirements 3.5, 3.15, 12.1
/**
 * Property 7 for `runToolLoopStructuredCall` (literature-agent design,
 * "Correctness Properties"). The model is a scripted Fake_Model in a
 * hand-built BuiltModel; the tool is a fake `FunctionTool`; no provider is
 * constructed and no network call is made.
 *
 * What is checked for any bound and any script:
 * - model requests (`fake.streamCount`, `requests` of the result) <= bound;
 * - one `onModelRequest` record per model request, numbered 1..n (the
 *   Trace_Record per request of Requirement 12.1 is written from these);
 * - the result is `turn_limit` exactly when the bound was reached without
 *   valid structured output, otherwise `output` with the valid value.
 *
 * Script steps are consumed one per model request. `structured_output_attempts`
 * is a large TEST ONLY value, so the attempts limit never ends a run and the
 * turn bound is the only limit under test.
 *
 * Config comes from a temp dir that holds a copy of the committed model config
 * with `structured_output_attempts` replaced by a TEST ONLY value; the
 * committed `app-config/` is never modified.
 *
 * fast-check names used (`fc.array`, `fc.constantFrom`, `fc.integer`,
 * `fc.record`, `fc.assert`, `fc.asyncProperty`) were checked against the
 * installed fast-check types (node_modules/fast-check/lib/types57).
 *
 * Seed: fixed at 20260707 (TEST ONLY) so failures reproduce.
 */
import { FunctionTool } from "@strands-agents/sdk";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { clearConfigCache } from "@/lib/config";
import {
  makeTempDir,
  readCommittedConfigText,
  removeDir,
  writeConfigText,
} from "@/lib/config/__tests__/fixtures";
import type { BuiltModel } from "../models/targets";
import {
  FatalLatch,
  runToolLoopStructuredCall,
  type LoopRequestRecord,
} from "../structured/tool-loop-call";
import { FakeModel, step, type FakeStep } from "./fake-model";

const SEED = 20260707; // TEST ONLY
const NUM_RUNS = 100;
/** TEST ONLY: large enough that the attempts limit never ends a run. */
const TEST_ONLY_ATTEMPTS = 1000;
const TOOL_NAME = "test_only_tool";
const UNGROUNDED = "test only ungrounded";
const GROUNDED = "test only grounded";

type StepKind =
  "toolOk" | "toolThrows" | "text" | "badSchema" | "ungrounded" | "valid";
const STEP_KINDS: readonly StepKind[] = [
  "toolOk",
  "toolThrows",
  "text",
  "badSchema",
  "ungrounded",
  "valid",
];

/** Draft schema with a stand-in grounding refinement. */
const DRAFT_SCHEMA = z
  .object({ answer: z.string() })
  .superRefine((value, ctx) => {
    if (value.answer === UNGROUNDED) {
      ctx.addIssue({ code: "custom", message: "TEST ONLY not grounded" });
    }
  });

function toFakeStep(kind: StepKind): FakeStep {
  switch (kind) {
    case "toolOk":
    case "toolThrows":
      return step.tool({}, { toolName: TOOL_NAME });
    case "text":
      return step.text("TEST ONLY plain text");
    case "badSchema":
      return step.tool(
        { answer: 5 },
        { toolName: "strands_structured_output" },
      );
    case "ungrounded":
      return step.tool(
        { answer: UNGROUNDED },
        { toolName: "strands_structured_output" },
      );
    case "valid":
      return step.tool(
        { answer: GROUNDED },
        { toolName: "strands_structured_output" },
      );
  }
}

function makeTool(kindOf: () => StepKind | undefined): {
  tool: FunctionTool;
  calls: () => number;
} {
  let calls = 0;
  const tool = new FunctionTool({
    name: TOOL_NAME,
    description: "TEST ONLY fake tool",
    callback: () => {
      calls += 1;
      if (kindOf() === "toolThrows") throw new Error("TEST ONLY tool failure");
      return { ok: true };
    },
  });
  return { tool, calls: () => calls };
}

describe("literature-agent tool loop properties", () => {
  describe("Property 7: The Research_Loop never exceeds its bound and traces each request", () => {
    let dir = "";

    beforeAll(() => {
      dir = makeTempDir();
      const text = readCommittedConfigText("model").replace(
        /^structured_output_attempts:.*$/m,
        `structured_output_attempts: ${TEST_ONLY_ATTEMPTS} # TEST ONLY`,
      );
      expect(text).toContain(
        `structured_output_attempts: ${TEST_ONLY_ATTEMPTS}`,
      );
      writeConfigText(dir, "model", text);
    });

    afterAll(() => {
      clearConfigCache();
      removeDir(dir);
    });

    it("requests <= bound, one record per request, turn_limit iff no valid output within the bound", async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 8 }),
          fc.array(fc.constantFrom(...STEP_KINDS), { maxLength: 12 }),
          fc.constantFrom(...STEP_KINDS),
          async (bound, prefix, terminal) => {
            // The terminal step repeats once the script is used up.
            const kinds: readonly StepKind[] = [...prefix, terminal];
            const fake = new FakeModel(kinds.map(toFakeStep), {
              repeatLast: true,
            });
            const built: BuiltModel = {
              model: fake,
              target: { kind: "stage", stage: "literature" },
              vendor: "anthropic",
              modelId: "test-only-fake-model",
              settings: {
                temperature: 0.5,
                maxTokens: 100,
                timeoutSeconds: 10,
              }, // TEST ONLY
            };
            const records: LoopRequestRecord[] = [];
            const { tool } = makeTool(() => kinds[records.length - 1]);

            const result = await runToolLoopStructuredCall({
              built,
              systemPrompt: "TEST ONLY system prompt",
              input: "TEST ONLY input",
              schema: DRAFT_SCHEMA,
              tools: [tool],
              turnLimit: bound,
              latch: new FatalLatch(),
              onModelRequest: async (record) => {
                records.push(record);
              },
              config: { configDir: dir },
            });

            // Bound and tracing.
            expect(fake.streamCount).toBeLessThanOrEqual(bound);
            expect(result.requests).toBe(fake.streamCount);
            expect(records.length).toBe(fake.streamCount);
            expect(records.map((r) => r.index)).toEqual(
              records.map((_, i) => i + 1),
            );

            // Outcome: the first valid step sits at request firstValid + 1.
            const firstValid = kinds.indexOf("valid");
            const reachable = firstValid >= 0 && firstValid + 1 <= bound;
            if (reachable) {
              expect(result.kind).toBe("output");
              if (result.kind === "output") {
                expect(result.value).toEqual({ answer: GROUNDED });
                expect(result.requests).toBe(firstValid + 1);
              }
            } else {
              expect(result.kind).toBe("turn_limit");
              expect(result.requests).toBe(bound);
            }
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS, verbose: true },
      );
    });
  });
});
