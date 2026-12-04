/**
 * Unit tests for the Decision_Helper, the Fallback_Path and Criterion.
 *
 * Feature: agent-foundation. Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5,
 * 5.6, 5.8, 5.9, 5.11, 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.3, 7.4,
 * 7.5, 7.6, 7.8, 11.6, 11.7, 11.9, 11.14, 17.4, 17.12.
 *
 * Config fixtures live in temp directories passed through `LoadOptions`. Every
 * fixture value is TEST ONLY. The model is a scripted Fake_Model; no network
 * call is made.
 */
import { Agent, ModelError, Uncertain } from "@strands-agents/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";

import { ConfigError, type LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import {
  CriterionError,
  validateCriterion,
  type Criterion,
} from "../decision/criterion";
import {
  DecisionFallbackError,
  TraceWriteError,
  decide,
  type CallContext,
  type Clock,
} from "../decision/decide";
import { runFallback } from "../decision/fallback";
import {
  isRejectedPair,
  resetRejectedPairsForTests,
} from "../decision/rejected-pairs";
import type { BuiltModel, ModelTarget } from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  runStructuredCall,
} from "../structured/structured-call";
import type { TraceRecord } from "../trace/record";
import { MemorySink, type TraceSink } from "../trace/sink";
import { FAKE_USAGE, FakeModel, step } from "./fake-model";

vi.mock("../structured/structured-call", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../structured/structured-call")>();
  return { ...actual, runStructuredCall: vi.fn(actual.runStructuredCall) };
});

/** TEST ONLY attempt bound. */
const TEST_ATTEMPTS = 2;

const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "item_writer" };

/** TEST ONLY ids. */
const CONTEXT: CallContext = {
  runId: "00000000-0000-4000-8000-000000000001",
  stageResultId: "00000000-0000-4000-8000-000000000002",
  itemId: "test-only-item",
  indicator: "test-only-indicator",
};

const PROMPT = { kind: "probe", text: "test-only system prompt" } as const;
const INPUT = "test-only input";

const TUPLE_CRITERION: Criterion = {
  key: "testOnlyKey",
  question: "test-only question?",
  choices: ["alpha", "beta"],
  allowUncertain: true,
};
const BOOLEAN_CRITERION: Criterion = {
  key: "testOnlyBool",
  question: "test-only yes or no?",
  choices: "boolean",
  allowUncertain: false,
};

/** TEST ONLY clock: `now` returns 1000 then 1250, so latency is 250. */
const FIXED_ISO = "2000-01-01T00:00:00.000Z";
function fixedClock(): Clock {
  const ticks = [1000, 1250];
  let i = 0;
  return {
    now: () => ticks[Math.min(i++, ticks.length - 1)] as number,
    isoNow: () => FIXED_ISO,
  };
}

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: STAGE_TARGET,
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
  };
}

function answerStep(criterion: Criterion, answer: string, reason?: string) {
  return step.tool({
    [criterion.key]: reason === undefined ? { answer } : { answer, reason },
  });
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function onlyRecord(sink: MemorySink): TraceRecord {
  const records = sink.records();
  expect(records).toHaveLength(1);
  return records[0] as TraceRecord;
}

type Section = Record<string, unknown>;

describe("decide", () => {
  const temp = useTempDirs();

  function configWith(attempts: number | null): LoadOptions {
    const dir = temp.makeTempDir();
    const config = YAML.parse(readCommittedConfigText("model")) as Section;
    config[STRUCTURED_OUTPUT_ATTEMPTS_KEY] = attempts;
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  beforeEach(() => {
    resetRejectedPairsForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(runStructuredCall).mockClear();
  });

  describe("primary path", () => {
    it("returns a tuple answer unchanged with one ask and one trace (5.1, 5.2, 5.3)", async () => {
      const fake = new FakeModel([answerStep(TUPLE_CRITERION, "beta")]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
      });

      expect(result.answer).toBe("beta");
      expect(result.fallbackUsed).toBe(false);
      expect(fake.streamCount).toBe(1);
      expect(sink.records()).toHaveLength(1);
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
    });

    it("maps a 'boolean' criterion to a boolean (5.2)", async () => {
      const fake = new FakeModel([answerStep(BOOLEAN_CRITERION, "true")]);

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: BOOLEAN_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
      });

      expect(result.answer).toBe(true);
    });

    it("returns an Uncertain instance with its reason (5.4)", async () => {
      const fake = new FakeModel([
        answerStep(TUPLE_CRITERION, "uncertain", "test-only reason"),
      ]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
      });

      expect(result.answer).toBeInstanceOf(Uncertain);
      expect((result.answer as Uncertain).reason).toBe("test-only reason");
      expect(onlyRecord(sink).answer).toBeInstanceOf(Uncertain);
    });

    it("offers 'uncertain' in the tool enum only when allowUncertain is true (5.5)", async () => {
      const enumOf = (fake: FakeModel, key: string): unknown => {
        const spec = fake.streamOptions[0]?.toolSpecs?.[0];
        const schema = spec?.inputSchema as {
          properties: Record<
            string,
            { properties: { answer: { enum: string[] } } }
          >;
        };
        return schema.properties[key]?.properties.answer.enum;
      };

      const withUncertain = new FakeModel([
        answerStep(TUPLE_CRITERION, "alpha"),
      ]);
      await decide({
        built: builtFor(withUncertain),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
      });
      expect(enumOf(withUncertain, TUPLE_CRITERION.key)).toEqual([
        "alpha",
        "beta",
        "uncertain",
      ]);

      const closed: Criterion = { ...TUPLE_CRITERION, allowUncertain: false };
      const without = new FakeModel([answerStep(closed, "alpha")]);
      await decide({
        built: builtFor(without),
        prompt: PROMPT,
        input: INPUT,
        criterion: closed,
        context: CONTEXT,
        sink: new MemorySink(),
      });
      expect(enumOf(without, closed.key)).toEqual(["alpha", "beta"]);
    });

    it("writes the full Trace_Record with the fixed clock (7.1, 7.3, 7.4)", async () => {
      const fake = new FakeModel([answerStep(TUPLE_CRITERION, "alpha")]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        clock: fixedClock(),
      });

      const usage = {
        inputTokens: FAKE_USAGE.inputTokens,
        outputTokens: FAKE_USAGE.outputTokens,
        totalTokens: FAKE_USAGE.totalTokens,
      };
      const expected: TraceRecord = {
        stage: "item_writer",
        judgeId: null,
        promptStage: null,
        promptVersion: null,
        runId: CONTEXT.runId,
        stageResultId: CONTEXT.stageResultId,
        itemId: CONTEXT.itemId,
        criterionKey: TUPLE_CRITERION.key,
        indicator: CONTEXT.indicator,
        vendor: "anthropic",
        modelId: "test-only-model-id",
        modelVersion: null,
        temperature: 0,
        generationSettings: { maxTokens: 1, timeoutSeconds: 1 },
        answer: "alpha",
        fallbackUsed: false,
        latencyMs: 250,
        tokenUsage: { primary: usage, fallback: null },
        errorMessage: null,
        finishedAt: FIXED_ISO,
      };
      expect(onlyRecord(sink)).toEqual(expected);
      expect(result.trace).toEqual(expected);
    });
  });

  describe("errors on the primary path", () => {
    it("records another error and rethrows the same object (5.8)", async () => {
      // The forced tool is called with an answer outside the enum: the SDK
      // throws a plain Error (not a ModelError), and the forced tool was
      // called, so it is not a Forced_Tool_Choice_Rejection. A stream throw
      // cannot be used here because the SDK re-wraps it as a ModelError.
      const fake = new FakeModel([
        step.tool({ [TUPLE_CRITERION.key]: { answer: "test-only-bogus" } }),
      ]);
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
        }),
      );

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ModelError);
      expect(error).not.toBeInstanceOf(DecisionFallbackError);
      const record = onlyRecord(sink);
      expect(record.answer).toBeNull();
      expect(record.fallbackUsed).toBe(false);
      expect(record.errorMessage).toBe((error as Error).message);
      expect(fake.streamCount).toBe(1);
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
    });

    it("rethrows a ModelError whose cause has a status other than 400, with no fallback and no remembered pair (1.12)", async () => {
      const cause = new ModelError("test-only model error", {
        cause: { status: 500 },
      });
      const fake = new FakeModel([step.error(cause)]);
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
        }),
      );

      expect(error).toBe(cause);
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
      expect(fake.streamCount).toBe(1);
      const record = onlyRecord(sink);
      expect(record.fallbackUsed).toBe(false);
      expect(record.errorMessage).toContain("test-only model error");
      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(false);
    });

    it("rethrows a ModelError with no status and no cause unchanged (1.12)", async () => {
      const cause = new ModelError("test-only plain model error");
      const fake = new FakeModel([step.error(cause)]);

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink: new MemorySink(),
        }),
      );

      expect(error).toBe(cause);
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
    });

    it("keeps the outcome in TraceWriteError when the sink throws (7.8)", async () => {
      const sinkFailure = new Error("test-only sink failure");
      const sink: TraceSink = {
        write: () => Promise.reject(sinkFailure),
      };
      const fake = new FakeModel([answerStep(TUPLE_CRITERION, "alpha")]);

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
        }),
      );

      expect(error).toBeInstanceOf(TraceWriteError);
      const writeError = error as TraceWriteError;
      expect(writeError.cause).toBe(sinkFailure);
      expect(writeError.callOutcome).toEqual({
        kind: "answer",
        answer: "alpha",
      });
    });
  });

  describe("Fallback_Path", () => {
    it("answers through one structured call after a text-only rejection (6.1, 6.3, 6.4, 6.5, 7.5)", async () => {
      const invoke = vi.spyOn(Agent.prototype, "invoke");
      const fake = new FakeModel([
        step.text("test-only prose"),
        step.tool({ answer: "beta" }),
      ]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        clock: fixedClock(),
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBe("beta");
      expect(result.fallbackUsed).toBe(true);
      expect(vi.mocked(runStructuredCall)).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(fake.streamCount).toBe(2);

      const usage = {
        inputTokens: FAKE_USAGE.inputTokens,
        outputTokens: FAKE_USAGE.outputTokens,
        totalTokens: FAKE_USAGE.totalTokens,
      };
      const record = onlyRecord(sink);
      expect(record).toEqual(result.trace);
      expect(record.answer).toBe("beta");
      expect(record.fallbackUsed).toBe(true);
      expect(record.latencyMs).toBe(250);
      expect(record.finishedAt).toBe(FIXED_ISO);
      expect(record.tokenUsage).toEqual({ primary: usage, fallback: usage });
      expect(record.errorMessage).toContain("Forced tool choice not honored");
      expect(record.errorMessage).toContain("stopReason=endTurn");
    });

    it("maps a boolean fallback answer to a boolean (6.4)", async () => {
      const fake = new FakeModel([
        step.text("test-only prose"),
        step.tool({ answer: "false" }),
      ]);

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: BOOLEAN_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBe(false);
      expect(result.fallbackUsed).toBe(true);
    });

    it("returns Uncertain through the fallback (6.4)", async () => {
      const fake = new FakeModel([
        step.text("test-only prose"),
        step.tool({ answer: "uncertain", reason: "test-only reason" }),
      ]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBeInstanceOf(Uncertain);
      expect((result.answer as Uncertain).reason).toBe("test-only reason");
      expect(onlyRecord(sink).answer).toBeInstanceOf(Uncertain);
    });

    it("runFallback returns Uncertain without a reason when the model sends reason: null (6.4)", async () => {
      const fake = new FakeModel([
        step.tool({ answer: "uncertain", reason: null }),
      ]);

      const result = await runFallback({
        built: builtFor(fake),
        systemPrompt: PROMPT.text,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBeInstanceOf(Uncertain);
      expect((result.answer as Uncertain).reason).toBeUndefined();
      expect(fake.streamCount).toBe(1);
    });

    it("returns Uncertain through the fallback when the reason is null, and records it (6.4)", async () => {
      const fake = new FakeModel([
        step.text("test-only prose"),
        step.tool({ answer: "uncertain", reason: null }),
      ]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBeInstanceOf(Uncertain);
      expect((result.answer as Uncertain).reason).toBeUndefined();
      expect(result.fallbackUsed).toBe(true);
      expect(onlyRecord(sink).answer).toBeInstanceOf(Uncertain);
    });

    it("ignores a null reason on a fallback answer that is not uncertain (6.4)", async () => {
      const fake = new FakeModel([
        step.text("test-only prose"),
        step.tool({ answer: "beta", reason: null }),
      ]);

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBe("beta");
      expect(result.fallbackUsed).toBe(true);
    });

    it("throws DecisionFallbackError naming target and key when the fallback fails (6.6, 17.12)", async () => {
      const fake = new FakeModel(
        [step.text("test-only prose"), step.tool({ answer: "not-a-choice" })],
        { repeatLast: true },
      );
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
          config: configWith(TEST_ATTEMPTS),
        }),
      );

      expect(error).toBeInstanceOf(DecisionFallbackError);
      const fallbackError = error as DecisionFallbackError;
      expect(fallbackError.target).toEqual(STAGE_TARGET);
      expect(fallbackError.criterionKey).toBe(TUPLE_CRITERION.key);
      expect(fallbackError.message).toContain("stage 'item_writer'");
      expect(fallbackError.message).toContain(`'${TUPLE_CRITERION.key}'`);
      const record = onlyRecord(sink);
      expect(record.answer).toBeNull();
      expect(record.fallbackUsed).toBe(true);
    });

    it("puts limitStructuredOutputAttempts in the trace message on an Attempts_Limit_Stop (17.12)", async () => {
      const fake = new FakeModel(
        [step.text("test-only prose"), step.tool({ answer: "not-a-choice" })],
        { repeatLast: true },
      );
      const sink = new MemorySink();

      await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
          config: configWith(TEST_ATTEMPTS),
        }),
      );

      expect(onlyRecord(sink).errorMessage).toContain(
        "limitStructuredOutputAttempts",
      );
    });

    it("rethrows the ConfigError for a null attempt bound with one trace and no fallback request (17.4)", async () => {
      const fake = new FakeModel([step.text("test-only prose")]);
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
          config: configWith(null),
        }),
      );

      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).reason).toBe("unset");
      expect((error as ConfigError).key).toBe(STRUCTURED_OUTPUT_ATTEMPTS_KEY);
      expect(fake.streamCount).toBe(1);
      const record = onlyRecord(sink);
      expect(record.fallbackUsed).toBe(true);
      expect(record.answer).toBeNull();
      expect(record.errorMessage).not.toBeNull();
    });
  });

  describe("Provider_Rejection", () => {
    const PROVIDER_MESSAGE = "test-only provider refused the forced tool";
    const rejectionStep = () =>
      step.error(new ModelError(PROVIDER_MESSAGE, { cause: { status: 400 } }));

    it("runs the fallback and records the rejection message (1.6)", async () => {
      const fake = new FakeModel([
        rejectionStep(),
        step.tool({ answer: "beta" }),
      ]);
      const sink = new MemorySink();

      const result = await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        config: configWith(TEST_ATTEMPTS),
      });

      expect(result.answer).toBe("beta");
      expect(result.fallbackUsed).toBe(true);
      expect(vi.mocked(runStructuredCall)).toHaveBeenCalledTimes(1);
      expect(fake.streamCount).toBe(2);
      const record = onlyRecord(sink);
      expect(record.fallbackUsed).toBe(true);
      expect(record.errorMessage).toBe(
        `Forced tool choice rejected by the provider (status 400): ${PROVIDER_MESSAGE}`,
      );
      // The scripted stream throws before any usage event, so primary is null.
      expect(record.tokenUsage).toEqual({
        primary: null,
        fallback: {
          inputTokens: FAKE_USAGE.inputTokens,
          outputTokens: FAKE_USAGE.outputTokens,
          totalTokens: FAKE_USAGE.totalTokens,
        },
      });
      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(true);
    });

    it("sends no primary request for a remembered pair and writes the skip message (1.8)", async () => {
      const first = new FakeModel([
        rejectionStep(),
        step.tool({ answer: "alpha" }),
      ]);
      await decide({
        built: builtFor(first),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });

      // Only one scripted step: a primary request would consume it as a
      // tool answer for the decision tool and not as the fallback answer.
      const second = new FakeModel([step.tool({ answer: "beta" })]);
      const sink = new MemorySink();
      const result = await decide({
        built: builtFor(second),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink,
        config: configWith(TEST_ATTEMPTS),
      });

      expect(second.streamCount).toBe(1);
      expect(result.answer).toBe("beta");
      expect(result.fallbackUsed).toBe(true);
      const record = onlyRecord(sink);
      expect(record.errorMessage).toBe(
        "Forced tool choice skipped: vendor 'anthropic' and model 'test-only-model-id' rejected it earlier in this process.",
      );
      expect(record.tokenUsage?.primary).toBeNull();
    });

    it("still sends the forced call for a different pair (1.8)", async () => {
      const first = new FakeModel([
        rejectionStep(),
        step.tool({ answer: "alpha" }),
      ]);
      await decide({
        built: builtFor(first),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });
      vi.mocked(runStructuredCall).mockClear();

      const other = new FakeModel([answerStep(TUPLE_CRITERION, "beta")]);
      const result = await decide({
        built: { ...builtFor(other), modelId: "test-only-other-model-id" },
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
      });

      expect(result.fallbackUsed).toBe(false);
      expect(result.answer).toBe("beta");
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
      expect(isRejectedPair("anthropic", "test-only-other-model-id")).toBe(
        false,
      );
    });

    it("rethrows an error with a non-400 status and remembers nothing (1.12)", async () => {
      const failure = new ModelError("test-only server error", {
        cause: { status: 503 },
      });
      const fake = new FakeModel([step.error(failure)]);
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
        }),
      );

      expect(error).toBe(failure);
      expect(vi.mocked(runStructuredCall)).not.toHaveBeenCalled();
      expect(onlyRecord(sink).fallbackUsed).toBe(false);
      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(false);
    });

    it("keeps the pair and throws DecisionFallbackError when the fallback fails (1.11)", async () => {
      const fake = new FakeModel(
        [rejectionStep(), step.tool({ answer: "not-a-choice" })],
        { repeatLast: true },
      );
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: TUPLE_CRITERION,
          context: CONTEXT,
          sink,
          config: configWith(TEST_ATTEMPTS),
        }),
      );

      expect(error).toBeInstanceOf(DecisionFallbackError);
      const record = onlyRecord(sink);
      expect(record.fallbackUsed).toBe(true);
      expect(record.answer).toBeNull();
      expect(record.errorMessage).not.toBeNull();
      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(true);
    });

    it("resetRejectedPairsForTests empties the memory (1.9)", async () => {
      const fake = new FakeModel([
        rejectionStep(),
        step.tool({ answer: "alpha" }),
      ]);
      await decide({
        built: builtFor(fake),
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });
      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(true);

      resetRejectedPairsForTests();

      expect(isRejectedPair("anthropic", "test-only-model-id")).toBe(false);
    });

    it("passes the configured temperature to the fallback unchanged (1.14)", async () => {
      const fake = new FakeModel([
        rejectionStep(),
        step.tool({ answer: "alpha" }),
      ]);
      const built: BuiltModel = {
        ...builtFor(fake),
        // TEST ONLY temperature.
        settings: { temperature: 0.7, maxTokens: 1, timeoutSeconds: 1 },
      };

      await decide({
        built,
        prompt: PROMPT,
        input: INPUT,
        criterion: TUPLE_CRITERION,
        context: CONTEXT,
        sink: new MemorySink(),
        config: configWith(TEST_ATTEMPTS),
      });

      const call = vi.mocked(runStructuredCall).mock.calls[0]?.[0];
      expect(call?.built.settings.temperature).toBe(0.7);
      expect(call?.built).toBe(built);
    });
  });

  describe("CriterionError", () => {
    const base: Criterion = TUPLE_CRITERION;
    const invalid: ReadonlyArray<[string, Criterion, string]> = [
      ["empty key", { ...base, key: " " }, "key must not be empty"],
      [
        "empty question",
        { ...base, question: "" },
        "question must not be empty",
      ],
      [
        "empty choice",
        { ...base, choices: ["alpha", ""] },
        "a choice must not be empty",
      ],
      [
        "repeated choice",
        { ...base, choices: ["alpha", "alpha"] },
        "choice 'alpha' is repeated",
      ],
      [
        "'uncertain' collision",
        { ...base, choices: ["alpha", "uncertain"] },
        "collides with the Uncertain value",
      ],
      [
        "missing allowUncertain",
        { ...base, allowUncertain: undefined as unknown as boolean },
        "allowUncertain is required",
      ],
    ];

    it.each(invalid)(
      "validateCriterion rejects %s and names the key (5.6)",
      (_label, criterion, fragment) => {
        let caught: unknown;
        try {
          validateCriterion(criterion);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(CriterionError);
        expect((caught as CriterionError).criterionKey).toBe(criterion.key);
        expect((caught as CriterionError).message).toContain(fragment);
        expect((caught as CriterionError).message).toContain(
          `Criterion '${criterion.key}'`,
        );
      },
    );

    it("allows 'uncertain' as a choice when allowUncertain is false", () => {
      expect(() =>
        validateCriterion({
          ...base,
          choices: ["alpha", "uncertain"],
          allowUncertain: false,
        }),
      ).not.toThrow();
    });

    it("decide throws before any model request or trace write (5.6)", async () => {
      const fake = new FakeModel([answerStep(TUPLE_CRITERION, "alpha")]);
      const sink = new MemorySink();

      const error = await rejection(
        decide({
          built: builtFor(fake),
          prompt: PROMPT,
          input: INPUT,
          criterion: { ...TUPLE_CRITERION, choices: ["alpha", "alpha"] },
          context: CONTEXT,
          sink,
        }),
      );

      expect(error).toBeInstanceOf(CriterionError);
      expect(fake.streamCount).toBe(0);
      expect(sink.records()).toHaveLength(0);
    });
  });
});
