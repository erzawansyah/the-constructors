/**
 * Unit tests for the Structured_Call_Helper.
 *
 * Feature: agent-foundation. Validates: Requirements 6.4, 6.6, 10.19, 17.3,
 * 17.4, 17.6, 17.8, 17.9, 17.12.
 *
 * Config fixtures live in temp directories passed through `LoadOptions`;
 * `app-config/` is only read to copy the key structure. Every fixture value is
 * TEST ONLY. The model is a scripted Fake_Model; no network call is made.
 */
import { Agent, StructuredOutputError } from "@strands-agents/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";
import { z } from "zod";

import { ConfigError, clearConfigCache, type LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import { ModelTimeoutError } from "../models/bounded-model";
import type { BuiltModel, ModelTarget } from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
  interpretAgentResult,
  runStructuredCall,
} from "../structured/structured-call";
import { FAKE_USAGE, FakeModel, step } from "./fake-model";

/** TEST ONLY attempt bounds. */
const TEST_ATTEMPTS = 2;
const TEST_OTHER_ATTEMPTS = 3;

const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "item_writer" };

const schema = z.object({ label: z.string() });
/** TEST ONLY answer. */
const VALID_ANSWER = { label: "test-only-label" };
const INVALID_ANSWER = { label: 42 };

type Section = Record<string, unknown>;

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: STAGE_TARGET,
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("runStructuredCall", () => {
  const temp = useTempDirs();

  /** Writes a model-config.yaml with the given attempts value (TEST ONLY) into `dir`. */
  function writeAttempts(dir: string, attempts: number | null): LoadOptions {
    const config = YAML.parse(readCommittedConfigText("model")) as Section;
    config[STRUCTURED_OUTPUT_ATTEMPTS_KEY] = attempts;
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  function configWith(attempts: number | null): LoadOptions {
    return writeAttempts(temp.makeTempDir(), attempts);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function spyOnInvoke(): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(Agent.prototype, "invoke");
  }

  it("returns the parsed value and usage for a valid answer (6.4)", async () => {
    const fake = new FakeModel([step.tool(VALID_ANSWER)]);

    const result = await runStructuredCall({
      built: builtFor(fake),
      systemPrompt: "test-only system prompt",
      input: "test-only input",
      schema,
      config: configWith(TEST_ATTEMPTS),
    });

    expect(result.value).toEqual(VALID_ANSWER);
    expect(result.usage).not.toBeNull();
    expect(result.usage?.inputTokens).toBe(FAKE_USAGE.inputTokens);
    expect(result.usage?.outputTokens).toBe(FAKE_USAGE.outputTokens);
    expect(fake.streamCount).toBe(1);
  });

  it("passes the schema and the configured attempt value unchanged (17.3)", async () => {
    const invoke = spyOnInvoke();
    const fake = new FakeModel([step.tool(VALID_ANSWER)]);

    await runStructuredCall({
      built: builtFor(fake),
      systemPrompt: "test-only system prompt",
      input: "test-only input",
      schema,
      config: configWith(TEST_ATTEMPTS),
    });

    expect(invoke).toHaveBeenCalledTimes(1);
    const [input, options] = invoke.mock.calls[0] as [
      string,
      {
        structuredOutputSchema: unknown;
        limits: { structuredOutputAttempts: number };
      },
    ];
    expect(input).toBe("test-only input");
    expect(options.structuredOutputSchema).toBe(schema);
    expect(options.limits.structuredOutputAttempts).toBe(TEST_ATTEMPTS);
  });

  it("throws ConfigError 'unset' for a null attempt bound with zero model requests (17.4)", async () => {
    const fake = new FakeModel([step.tool(VALID_ANSWER)]);

    const error = await rejection(
      runStructuredCall({
        built: builtFor(fake),
        systemPrompt: "test-only system prompt",
        input: "test-only input",
        schema,
        config: configWith(null),
      }),
    );

    expect(error).toBeInstanceOf(ConfigError);
    const configError = error as ConfigError;
    expect(configError.reason).toBe("unset");
    expect(configError.key).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
    expect(fake.streamCount).toBe(0);
  });

  it("reads the bound on every call: a changed fixture changes the passed limit (17.3)", async () => {
    const invoke = spyOnInvoke();
    const dir = temp.makeTempDir();
    const options = writeAttempts(dir, TEST_ATTEMPTS);
    const callWith = async (): Promise<void> => {
      await runStructuredCall({
        built: builtFor(new FakeModel([step.tool(VALID_ANSWER)])),
        systemPrompt: "test-only system prompt",
        input: "test-only input",
        schema,
        config: options,
      });
    };

    await callWith();
    writeAttempts(dir, TEST_OTHER_ATTEMPTS);
    clearConfigCache();
    await callWith();

    const limits = invoke.mock.calls.map(
      (call: readonly unknown[]) =>
        (call[1] as { limits: { structuredOutputAttempts: number } }).limits
          .structuredOutputAttempts,
    );
    expect(limits).toEqual([TEST_ATTEMPTS, TEST_OTHER_ATTEMPTS]);
  });

  it("ends repeated invalid tool input in an Attempts_Limit_Stop (17.6, 17.8)", async () => {
    const fake = new FakeModel([step.tool(INVALID_ANSWER)], {
      repeatLast: true,
    });

    const error = await rejection(
      runStructuredCall({
        built: builtFor(fake),
        systemPrompt: "test-only system prompt",
        input: "test-only input",
        schema,
        config: configWith(TEST_ATTEMPTS),
      }),
    );

    expect(error).toBeInstanceOf(StructuredCallError);
    const callError = error as StructuredCallError;
    expect(callError.stopReason).toBe("limitStructuredOutputAttempts");
    expect(callError.configKey).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
    expect(callError.target).toEqual(STAGE_TARGET);
    expect(callError.message).toBe(
      `Structured output call for stage 'item_writer' stopped after structured_output_attempts=${TEST_ATTEMPTS} failed attempts (stopReason=limitStructuredOutputAttempts).`,
    );
  });

  it("wraps a thrown StructuredOutputError and keeps it as cause (17.9)", async () => {
    const cause = new StructuredOutputError("test-only structured failure");
    // The Agent raises this error itself (a model-stream throw would be re-wrapped
    // by the SDK as a ModelError), so the invoke call is made to reject with it.
    spyOnInvoke().mockRejectedValueOnce(cause);
    const fake = new FakeModel([step.tool(VALID_ANSWER)]);

    const error = await rejection(
      runStructuredCall({
        built: builtFor(fake),
        systemPrompt: "test-only system prompt",
        input: "test-only input",
        schema,
        config: configWith(TEST_ATTEMPTS),
      }),
    );

    expect(error).toBeInstanceOf(StructuredCallError);
    const callError = error as StructuredCallError;
    expect(callError.cause).toBe(cause);
    expect(callError.message).toContain("test-only structured failure");
    expect(callError.target).toEqual(STAGE_TARGET);
    expect(callError.message).toContain("item_writer");
  });

  it("wraps a ModelTimeoutError and keeps it as cause (10.19, 17.9)", async () => {
    const cause = new ModelTimeoutError(
      STAGE_TARGET,
      "stages.item_writer.timeout_seconds",
      1,
    );
    const fake = new FakeModel([step.error(cause)]);

    const error = await rejection(
      runStructuredCall({
        built: builtFor(fake),
        systemPrompt: "test-only system prompt",
        input: "test-only input",
        schema,
        config: configWith(TEST_ATTEMPTS),
      }),
    );

    expect(error).toBeInstanceOf(StructuredCallError);
    const callError = error as StructuredCallError;
    expect(callError.cause).toBe(cause);
    expect(callError.message).toContain("stages.item_writer.timeout_seconds");
  });
});

describe("interpretAgentResult", () => {
  const usage = FAKE_USAGE;

  it("names the target and stopReason when structured output is missing (6.6, 17.12)", () => {
    let caught: unknown;
    try {
      interpretAgentResult(
        STAGE_TARGET,
        { stopReason: "endTurn", usage },
        schema,
        TEST_ATTEMPTS,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(StructuredCallError);
    const error = caught as StructuredCallError;
    expect(error.stopReason).toBe("endTurn");
    expect(error.configKey).toBeNull();
    expect(error.message).toBe(
      "Structured output call for stage 'item_writer' returned no structured output (stopReason=endTurn).",
    );
  });

  it("names a judge target in the message", () => {
    const judge: ModelTarget = {
      kind: "judge",
      id: "test-only-judge",
      index: 0,
    };

    expect(() =>
      interpretAgentResult(
        judge,
        { stopReason: "maxTokens", usage },
        schema,
        TEST_ATTEMPTS,
      ),
    ).toThrow(/judge 'test-only-judge'.*stopReason=maxTokens/);
  });

  it("names the target, path and stopReason when the output fails the schema (6.6)", () => {
    let caught: unknown;
    try {
      interpretAgentResult(
        STAGE_TARGET,
        { stopReason: "endTurn", structuredOutput: INVALID_ANSWER, usage },
        schema,
        TEST_ATTEMPTS,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(StructuredCallError);
    const error = caught as StructuredCallError;
    expect(error.stopReason).toBe("endTurn");
    expect(error.cause).toBeInstanceOf(z.ZodError);
    expect(error.message).toBe(
      "Structured output call for stage 'item_writer' returned output that fails the schema at label (stopReason=endTurn).",
    );
  });

  it("returns usage null when the result has no usage", () => {
    const result = interpretAgentResult(
      STAGE_TARGET,
      {
        stopReason: "endTurn",
        structuredOutput: VALID_ANSWER,
        usage: undefined,
      },
      schema,
      TEST_ATTEMPTS,
    );

    expect(result.value).toEqual(VALID_ANSWER);
    expect(result.usage).toBeNull();
  });
});
