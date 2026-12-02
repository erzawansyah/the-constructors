/**
 * Tests for the retry of a completed toolUse stop that carries no tool block
 * (structured-output path of runStructuredCall, traced call and decide()
 * fallback), plus a property test of the attempt bound.
 *
 * Models are scripted Fake_Models; no network call is made. Every fixture
 * value is TEST ONLY. Seed: fixed at 20260102 (TEST ONLY).
 */
import { ModelError } from "@strands-agents/sdk";
import fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { z } from "zod";
import type { LoadOptions } from "@/lib/config";
import {
  makeTempDir,
  readCommittedConfigText,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";
import type { Criterion } from "../decision/criterion";
import { decide, type CallContext } from "../decision/decide";
import {
  rememberRejectedPair,
  resetRejectedPairsForTests,
} from "../decision/rejected-pairs";
import type { BuiltModel, ModelTarget } from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
  runStructuredCall,
} from "../structured/structured-call";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import { MemorySink } from "../trace/sink";
import { FakeModel, step, type FakeStep } from "./fake-model";

const SEED = 20260102; // TEST ONLY
const NUM_RUNS = 100;
const ATTEMPT_VALUES = [1, 2, 3, 4, 5] as const; // TEST ONLY
const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "item_writer" };
const schema = z.object({ label: z.string() });
const VALID_ANSWER = { label: "test-only-label" };
const INVALID_ANSWER = { label: 42 };
const CONTEXT: CallContext = {
  runId: "00000000-0000-4000-8000-000000000001",
  stageResultId: "00000000-0000-4000-8000-000000000002",
  itemId: "test-only-item",
  indicator: "test-only-indicator",
};
const CRITERION: Criterion = {
  key: "testOnlyKey",
  question: "test-only question?",
  choices: ["alpha", "beta"],
  allowUncertain: false,
};

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: STAGE_TARGET,
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
  };
}

const dirs = new Map<number, LoadOptions>();
const created: string[] = [];

beforeAll(() => {
  for (const attempts of ATTEMPT_VALUES) {
    const dir = makeTempDir();
    created.push(dir);
    const config = YAML.parse(readCommittedConfigText("model")) as Record<
      string,
      unknown
    >;
    config[STRUCTURED_OUTPUT_ATTEMPTS_KEY] = attempts;
    writeConfigFile(dir, "model", config);
    dirs.set(attempts, { configDir: dir });
  }
});

afterAll(() => {
  for (const dir of created) removeDir(dir);
});

beforeEach(() => {
  resetRejectedPairsForTests();
});

function configWith(attempts: number): LoadOptions {
  const found = dirs.get(attempts);
  if (found === undefined) throw new Error(`no config for ${attempts}`);
  return found;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function call(fake: FakeModel, attempts: number) {
  return runStructuredCall({
    built: builtFor(fake),
    systemPrompt: "test-only system prompt",
    input: "test-only input",
    schema,
    config: configWith(attempts),
  });
}

describe("runStructuredCall: toolUse stop without a tool block", () => {
  it("retries and then succeeds, naming the missing block in the notes", async () => {
    const fake = new FakeModel([step.noToolBlock(), step.tool(VALID_ANSWER)]);
    const result = await call(fake, 3);
    expect(result.value).toEqual(VALID_ANSWER);
    expect(fake.streamCount).toBe(2);
    expect(result.retryNotes).toHaveLength(1);
    expect(result.retryNotes[0]).toContain("no tool use block");
  });

  it("fails with the attempts-limit error when the bound is reached", async () => {
    const fake = new FakeModel([step.noToolBlock()], { repeatLast: true });
    const error = await rejection(call(fake, 3));
    expect(error).toBeInstanceOf(StructuredCallError);
    const failure = error as StructuredCallError;
    expect(failure.stopReason).toBe("limitStructuredOutputAttempts");
    expect(failure.configKey).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
    expect(failure.message).toContain("failed attempts");
    expect(failure.retryNotes).toHaveLength(3);
    expect(fake.streamCount).toBe(3);
  });

  it("counts a schema failure and a dropped block against the same bound", async () => {
    const fake = new FakeModel(
      [step.tool(INVALID_ANSWER), step.noToolBlock(), step.noToolBlock()],
      { repeatLast: true },
    );
    const error = await rejection(call(fake, 3));
    expect(error).toBeInstanceOf(StructuredCallError);
    expect(fake.streamCount).toBeLessThanOrEqual(3);
  });

  it("does not retry any other error", async () => {
    const fake = new FakeModel(
      [step.error(new Error("test-only failure")), step.tool(VALID_ANSWER)],
    );
    const error = await rejection(call(fake, 3));
    expect(error).toBeInstanceOf(StructuredCallError);
    expect((error as StructuredCallError).retryNotes).toEqual([]);
    expect(fake.streamCount).toBe(1);
  });

  it("does not retry a ModelError", async () => {
    const fake = new FakeModel(
      [step.error(new ModelError("test-only model error")), step.tool(VALID_ANSWER)],
    );
    await rejection(call(fake, 3));
    expect(fake.streamCount).toBe(1);
  });

  it("does not retry a text-only reply", async () => {
    const fake = new FakeModel([step.text("test-only text")], {
      repeatLast: true,
    });
    const error = await rejection(call(fake, 3));
    expect(error).toBeInstanceOf(StructuredCallError);
    expect((error as StructuredCallError).retryNotes).toEqual([]);
  });
});

describe("traced call and decide() record the retries", () => {
  it("writes one record per retried attempt before the final record", async () => {
    const fake = new FakeModel([
      step.noToolBlock(),
      step.noToolBlock(),
      step.tool(VALID_ANSWER),
    ]);
    const sink = new MemorySink();
    await runTracedStructuredCall({
      built: builtFor(fake),
      prompt: {
        stage: "interviewer",
        version: "test-only-version",
        text: "test-only system prompt",
      },
      input: "test-only input",
      schema,
      callKind: "interview_question",
      context: CONTEXT,
      sink,
      config: configWith(3),
    });
    const records = sink.records();
    expect(records).toHaveLength(3);
    expect(records[0]?.errorMessage).toContain("no tool use block");
    expect(records[1]?.errorMessage).toContain("no tool use block");
    expect(records[2]?.errorMessage).toBeNull();
  });

  it("writes the retry records and the error record when the bound is reached", async () => {
    const fake = new FakeModel([step.noToolBlock()], { repeatLast: true });
    const sink = new MemorySink();
    const error = await rejection(
      runTracedStructuredCall({
        built: builtFor(fake),
        prompt: {
          stage: "interviewer",
          version: "test-only-version",
          text: "test-only system prompt",
        },
        input: "test-only input",
        schema,
        callKind: "interview_question",
        context: CONTEXT,
        sink,
        config: configWith(2),
      }),
    );
    expect(error).toBeInstanceOf(StructuredCallError);
    expect(sink.records()).toHaveLength(3);
  });

  it("decide() fallback retries and notes the retries in its single record", async () => {
    const built = builtFor(
      new FakeModel([
        step.noToolBlock(),
        step.tool({ answer: "alpha" }),
      ]),
    );
    rememberRejectedPair(built.vendor, built.modelId);
    const sink = new MemorySink();
    const result = await decide({
      built,
      prompt: { kind: "probe", text: "test-only system prompt" },
      input: "test-only input",
      criterion: CRITERION,
      context: CONTEXT,
      sink,
      config: configWith(3),
    });
    expect(result.answer).toBe("alpha");
    expect(result.fallbackUsed).toBe(true);
    expect(sink.records()).toHaveLength(1);
    expect(sink.records()[0]?.errorMessage).toContain("no tool use block");
  });
});

describe("Property: attempts never exceed structured_output_attempts", () => {
  const scriptStep = fc.constantFrom<"drop" | "valid" | "invalid" | "error">(
    "drop",
    "valid",
    "invalid",
    "error",
  );
  const toStep = (kind: "drop" | "valid" | "invalid" | "error"): FakeStep => {
    switch (kind) {
      case "drop":
        return step.noToolBlock();
      case "valid":
        return step.tool(VALID_ANSWER);
      case "invalid":
        return step.tool(INVALID_ANSWER);
      case "error":
        return step.error(new Error("test-only failure"));
    }
  };

  it("holds for any script and any bound", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...ATTEMPT_VALUES),
        fc.array(scriptStep, { minLength: 1, maxLength: 8 }),
        async (attempts, kinds) => {
          const fake = new FakeModel(kinds.map(toStep), { repeatLast: true });
          try {
            await call(fake, attempts);
          } catch {
            // Failure is allowed; only the number of attempts is asserted.
          }
          expect(fake.streamCount).toBeLessThanOrEqual(attempts);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
