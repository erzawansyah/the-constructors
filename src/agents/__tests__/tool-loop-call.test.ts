/**
 * Unit tests for the tool-loop helper (literature-agent task 9.3).
 *
 * Validates: Requirements 3.5, 3.10, 12.4.
 *
 * Models are scripted Fake_Models and tools are fake `FunctionTool`s; no
 * network call is made. Config fixtures live in temp directories passed
 * through `LoadOptions`. Every fixture value is TEST ONLY.
 */
import { Agent, FunctionTool } from "@strands-agents/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import { z } from "zod";

import { ConfigError, type LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import type { BuiltModel, ModelTarget } from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
  ToolUseBlockMissingError,
} from "../structured/structured-call";
import {
  FatalLatch,
  TracingLoopModel,
  runToolLoopStructuredCall,
  type LoopRequestRecord,
} from "../structured/tool-loop-call";
import { FakeModel, step } from "./fake-model";

/** TEST ONLY bounds. */
const TEST_ATTEMPTS = 2;
const TEST_TURNS = 3;

/** Name of the SDK's structured-output tool (SDK 1.26.0). */
const STRUCTURED_TOOL = "strands_structured_output";
const FAKE_TOOL = "test_only_lookup";

const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "literature" };

/** TEST ONLY answer. */
const schema = z.object({ label: z.string() });
const VALID_ANSWER = { label: "test-only-label" };
const INVALID_ANSWER = { label: 42 };

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: STAGE_TARGET,
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
  };
}

function fakeTool(callback: () => string = () => "test-only result") {
  return new FunctionTool({
    name: FAKE_TOOL,
    description: "TEST ONLY lookup",
    callback,
  });
}

const callTool = () => step.tool({}, { toolName: FAKE_TOOL });
const answer = (input: unknown) =>
  step.tool(input, { toolName: STRUCTURED_TOOL });

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("runToolLoopStructuredCall", () => {
  const temp = useTempDirs();

  function configWith(attempts: number | null): LoadOptions {
    const dir = temp.makeTempDir();
    const config = YAML.parse(readCommittedConfigText("model")) as Record<
      string,
      unknown
    >;
    config[STRUCTURED_OUTPUT_ATTEMPTS_KEY] = attempts;
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function run(
    fake: FakeModel,
    overrides: {
      schema?: z.ZodType;
      tools?: FunctionTool[];
      turnLimit?: number;
      latch?: FatalLatch;
      attempts?: number | null;
      onModelRequest?: (record: LoopRequestRecord) => Promise<void>;
    } = {},
  ) {
    return runToolLoopStructuredCall({
      built: builtFor(fake),
      systemPrompt: "test-only system prompt",
      input: "test-only input",
      schema: overrides.schema ?? schema,
      tools: overrides.tools ?? [fakeTool()],
      turnLimit: overrides.turnLimit ?? TEST_TURNS,
      latch: overrides.latch ?? new FatalLatch(),
      onModelRequest: overrides.onModelRequest ?? (async () => {}),
      config: configWith(
        overrides.attempts === undefined ? TEST_ATTEMPTS : overrides.attempts,
      ),
    });
  }

  it("returns the parsed value after a tool turn", async () => {
    const fake = new FakeModel([callTool(), answer(VALID_ANSWER)]);

    const result = await run(fake);

    expect(result.kind).toBe("output");
    if (result.kind !== "output") throw new Error("unreachable");
    expect(result.value).toEqual(VALID_ANSWER);
    expect(result.requests).toBe(2);
    expect(fake.streamCount).toBe(2);
  });

  it("returns turn_limit when limitTurns ends the loop without output", async () => {
    const fake = new FakeModel([callTool()], { repeatLast: true });

    const result = await run(fake, { turnLimit: TEST_TURNS });

    expect(result.kind).toBe("turn_limit");
    expect(result.requests).toBe(fake.streamCount);
    expect(result.requests).toBeLessThanOrEqual(TEST_TURNS);
  });

  it("throws StructuredCallError with configKey on limitStructuredOutputAttempts", async () => {
    const fake = new FakeModel([answer(INVALID_ANSWER)], { repeatLast: true });

    const error = await rejection(run(fake, { turnLimit: 10 }));

    expect(error).toBeInstanceOf(StructuredCallError);
    const typed = error as StructuredCallError;
    expect(typed.configKey).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
    expect(typed.stopReason).toBe("limitStructuredOutputAttempts");
    expect(fake.streamCount).toBe(TEST_ATTEMPTS);
  });

  it("returns a grounding-refinement failure to the model and accepts the fix on the next turn", async () => {
    const grounded = schema.refine((value) => value.label.startsWith("ok"), {
      message: "TEST ONLY not grounded",
    });
    const fake = new FakeModel([
      answer({ label: "bad" }),
      answer({ label: "ok-fixed" }),
    ]);

    const result = await run(fake, { schema: grounded, turnLimit: 10 });

    expect(result.kind).toBe("output");
    if (result.kind !== "output") throw new Error("unreachable");
    expect(result.value).toEqual({ label: "ok-fixed" });
    expect(result.requests).toBe(2);
  });

  it("ends the loop on a fatal latch tripped by a tool (store) and rethrows the latched error", async () => {
    const latch = new FatalLatch();
    const storeError = new Error("TEST ONLY store failure");
    const tool = fakeTool(() => {
      latch.trip(storeError);
      return "test-only result";
    });
    const fake = new FakeModel([callTool()], { repeatLast: true });

    const error = await rejection(
      run(fake, { tools: [tool], latch, turnLimit: 10 }),
    );

    expect(error).toBe(storeError);
    expect(fake.streamCount).toBe(1);
  });

  it("ends the loop on a fatal latch from the sink and rethrows the latched error", async () => {
    const latch = new FatalLatch();
    const sinkError = new Error("TEST ONLY sink failure");
    const fake = new FakeModel([callTool()], { repeatLast: true });

    const error = await rejection(
      run(fake, {
        latch,
        turnLimit: 10,
        onModelRequest: async () => {
          throw sinkError;
        },
      }),
    );

    expect(error).toBe(sinkError);
    expect(latch.tripped).toBe(true);
    expect(latch.error).toBe(sinkError);
    expect(fake.streamCount).toBe(1);
  });

  it("throws StructuredCallError for a missing tool block without building a new Agent", async () => {
    const invoke = vi.spyOn(Agent.prototype, "invoke");
    const fake = new FakeModel([step.noToolBlock(), answer(VALID_ANSWER)]);

    const error = await rejection(run(fake));

    expect(error).toBeInstanceOf(StructuredCallError);
    expect((error as StructuredCallError).cause).toBeInstanceOf(
      ToolUseBlockMissingError,
    );
    // One Agent, one invoke, one model request: no retry on a new Agent.
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(fake.streamCount).toBe(1);
  });

  it("throws ConfigError for a null structured_output_attempts with no model request", async () => {
    const fake = new FakeModel([answer(VALID_ANSWER)]);

    const error = await rejection(run(fake, { attempts: null }));

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).reason).toBe("unset");
    expect((error as ConfigError).key).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
    expect(fake.streamCount).toBe(0);
  });

  it("uses a sequential tool executor", async () => {
    const invoke = vi.spyOn(Agent.prototype, "invoke");
    const fake = new FakeModel([answer(VALID_ANSWER)]);

    await run(fake);

    const agent = invoke.mock.contexts[0] as Agent;
    expect(agent.toolExecutor.constructor.name).toBe("SequentialToolExecutor");
  });
});

describe("TracingLoopModel", () => {
  it("awaits onModelRequest after each stream and records the request", async () => {
    const fake = new FakeModel([callTool()]);
    const records: LoopRequestRecord[] = [];
    const model = new TracingLoopModel(fake, new FatalLatch(), async (r) => {
      records.push(r);
    });

    for await (const _event of model.stream([], {})) void _event;

    expect(model.streamCount).toBe(1);
    expect(records).toHaveLength(1);
    expect(records[0]?.index).toBe(1);
    expect(records[0]?.error).toBeNull();
    expect(records[0]?.observation.toolUseNames).toEqual([FAKE_TOOL]);
    expect(records[0]?.observation.stopReason).toBe("toolUse");
    expect(records[0]?.observation.completed).toBe(true);
  });

  it("reports an inner stream error to onModelRequest and rethrows it", async () => {
    const innerError = new Error("TEST ONLY provider error");
    const fake = new FakeModel([step.error(innerError)]);
    const records: LoopRequestRecord[] = [];
    const model = new TracingLoopModel(fake, new FatalLatch(), async (r) => {
      records.push(r);
    });

    const error = await rejection(
      (async () => {
        for await (const _event of model.stream([], {})) void _event;
      })(),
    );

    expect(error).toBe(innerError);
    expect(records[0]?.error).toBe(innerError);
    expect(records[0]?.observation.completed).toBe(false);
  });

  it("trips the latch and rethrows when onModelRequest rejects", async () => {
    const latch = new FatalLatch();
    const sinkError = new Error("TEST ONLY sink failure");
    const model = new TracingLoopModel(
      new FakeModel([callTool()]),
      latch,
      async () => {
        throw sinkError;
      },
    );

    const error = await rejection(
      (async () => {
        for await (const _event of model.stream([], {})) void _event;
      })(),
    );

    expect(error).toBe(sinkError);
    expect(latch.error).toBe(sinkError);
  });
});

describe("FatalLatch", () => {
  it("keeps the first error and calls cancel once", () => {
    const latch = new FatalLatch();
    const cancel = vi.fn();
    latch.onTrip(cancel);
    const first = new Error("TEST ONLY first");

    latch.trip(first);
    latch.trip(new Error("TEST ONLY second"));

    expect(latch.error).toBe(first);
    expect(latch.tripped).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("runs a cancel registered after the trip at once", () => {
    const latch = new FatalLatch();
    latch.trip(new Error("TEST ONLY"));
    const cancel = vi.fn();

    latch.onTrip(cancel);

    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("reports tripped for a null tripping value", () => {
    const latch = new FatalLatch();
    expect(latch.tripped).toBe(false);

    latch.trip(null);

    expect(latch.tripped).toBe(true);
    expect(latch.error).toBeNull();
  });
});
