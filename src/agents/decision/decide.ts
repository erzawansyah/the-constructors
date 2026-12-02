/**
 * Decision_Helper (agent-foundation design, "Decision_Helper"; requirements
 * 4.5, 5.x, 6.x, 7.3, 7.4, 7.6, 7.8).
 *
 * One `LLMDecisionModel.ask` with exactly one question and an explicit
 * `uncertainty` flag. The answer is returned unchanged. One Trace_Record is
 * written per call. The Fallback_Path runs only after a classified
 * Forced_Tool_Choice_Rejection. The helper reads no error message text to
 * choose a branch, and it returns no confidence, probability or rationale.
 *
 * SDK 1.26.0 (verified in node_modules/@strands-agents/sdk/dist/src/decisions):
 * `ask(state, questions)` returns `answers` keyed by question id; the helper
 * uses `criterion.key` as that id.
 */
import { LLMDecisionModel, Uncertain } from "@strands-agents/sdk";
import type { Question } from "@strands-agents/sdk";
import type { LoadOptions } from "@/lib/config";
import { ConfigError } from "@/lib/config";
import type { RenderedPrompt } from "../prompt-registry/registry";
import type { BuiltModel, ModelTarget } from "../models/targets";
import type { TraceRecord, TraceAnswer, Usage3 } from "../trace/record";
import type { TraceSink } from "../trace/sink";
import { validateCriterion, type Criterion } from "./criterion";
import { StructuredCallError } from "../structured/structured-call";
import { runFallback } from "./fallback";
import {
  RecordingModel,
  isForcedToolChoiceRejection,
  isProviderRejection,
  type StreamObservation,
} from "./observe";
import { isRejectedPair, rememberRejectedPair } from "./rejected-pairs";

export type DecisionPrompt =
  | RenderedPrompt
  | { readonly kind: "probe"; readonly text: string };

export interface CallContext {
  readonly runId: string | null;
  readonly stageResultId: string | null;
  readonly itemId: string | null;
  readonly indicator: string | null;
}

export interface Clock {
  /** Milliseconds, monotonic. */
  now(): number;
  /** ISO 8601 UTC. */
  isoNow(): string;
}

export interface DecisionResult {
  readonly answer: string | boolean | Uncertain;
  readonly trace: TraceRecord;
  readonly fallbackUsed: boolean;
}

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

function describeTarget(target: ModelTarget): string {
  return target.kind === "stage"
    ? `stage '${target.stage}'`
    : `judge '${target.id}'`;
}

/** The fallback structured-output call failed (requirement 6.6). */
export class DecisionFallbackError extends Error {
  override readonly name = "DecisionFallbackError";
  readonly target: ModelTarget;
  readonly criterionKey: string;
  constructor(target: ModelTarget, criterionKey: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(
      `Decision fallback for ${describeTarget(target)}, criterion '${criterionKey}' failed: ${detail}`,
      { cause },
    );
    this.target = target;
    this.criterionKey = criterionKey;
  }
}

/** What the call produced before the sink failed. */
export type CallOutcome =
  | { readonly kind: "answer"; readonly answer: string | boolean | Uncertain }
  | { readonly kind: "error"; readonly error: unknown };

/** The sink threw; the call outcome is kept so neither is lost (requirement 7.8). */
export class TraceWriteError extends Error {
  override readonly name = "TraceWriteError";
  readonly callOutcome: CallOutcome;
  constructor(cause: unknown, callOutcome: CallOutcome) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`Trace record could not be written: ${detail}`, { cause });
    this.callOutcome = callOutcome;
  }
}

function toUsage3(
  usage:
    | { inputTokens: number; outputTokens: number; totalTokens: number }
    | null
    | undefined,
): Usage3 | null {
  if (!usage) return null;
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  };
}

/** Appends the notes of retried attempts (missing tool block) to a trace message. */
function withRetryNotes(message: string, notes: readonly string[]): string {
  return notes.length === 0 ? message : [message, ...notes].join(" | ");
}
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function decide(args: {
  built: BuiltModel;
  prompt: DecisionPrompt;
  input: string;
  criterion: Criterion;
  context: CallContext;
  sink: TraceSink;
  clock?: Clock;
  config?: LoadOptions;
}): Promise<DecisionResult> {
  const { built, prompt, input, criterion, context, sink, config } = args;
  const clock = args.clock ?? systemClock;

  // Step 1.
  validateCriterion(criterion);
  const start = clock.now();

  const buildRecord = (parts: {
    answer: TraceAnswer;
    fallbackUsed: boolean;
    errorMessage: string | null;
    primary: Usage3 | null;
    fallback: Usage3 | null;
  }): TraceRecord => {
    const registered = "stage" in prompt;
    return {
      stage:
        built.target.kind === "stage" ? built.target.stage : "content_panel",
      judgeId: built.target.kind === "judge" ? built.target.id : null,
      promptStage: registered ? prompt.stage : null,
      promptVersion: registered ? prompt.version : null,
      runId: context.runId,
      stageResultId: context.stageResultId,
      itemId: context.itemId,
      criterionKey: criterion.key,
      indicator: context.indicator,
      vendor: built.vendor,
      modelId: built.modelId,
      modelVersion: null,
      temperature: built.settings.temperature,
      generationSettings: {
        maxTokens: built.settings.maxTokens,
        timeoutSeconds: built.settings.timeoutSeconds,
      },
      answer: parts.answer,
      fallbackUsed: parts.fallbackUsed,
      latencyMs: Math.max(0, Math.round(clock.now() - start)),
      tokenUsage:
        parts.primary === null && parts.fallback === null
          ? null
          : { primary: parts.primary, fallback: parts.fallback },
      errorMessage: parts.errorMessage,
      finishedAt: clock.isoNow(),
    };
  };

  // Step 7: one write per call; a sink failure keeps the outcome.
  const write = async (
    record: TraceRecord,
    outcome: CallOutcome,
  ): Promise<void> => {
    try {
      await sink.write(record);
    } catch (sinkError) {
      throw new TraceWriteError(sinkError, outcome);
    }
  };

  // Fallback_Path: shared by the skip, Provider_Rejection and no-tool-call branches.
  const runFallbackPath = async (
    primaryUsage: Usage3 | null,
    messageOnSuccess: string,
  ): Promise<DecisionResult> => {
    try {
      const fallback = await runFallback({
        built,
        systemPrompt: prompt.text,
        input,
        criterion,
        ...(config === undefined ? {} : { config }),
      });
      const trace = buildRecord({
        answer: fallback.answer,
        fallbackUsed: true,
        errorMessage: withRetryNotes(messageOnSuccess, fallback.retryNotes),
        primary: primaryUsage,
        fallback: toUsage3(fallback.usage),
      });
      await write(trace, { kind: "answer", answer: fallback.answer });
      return { answer: fallback.answer, trace, fallbackUsed: true };
    } catch (fallbackError) {
      if (fallbackError instanceof TraceWriteError) throw fallbackError;
      const trace = buildRecord({
        answer: null,
        fallbackUsed: true,
        errorMessage: withRetryNotes(
          messageOf(fallbackError),
          fallbackError instanceof StructuredCallError
            ? fallbackError.retryNotes
            : [],
        ),
        primary: primaryUsage,
        fallback: null,
      });
      // A ConfigError (missing owner decision) is rethrown unchanged.
      const thrown =
        fallbackError instanceof ConfigError
          ? fallbackError
          : new DecisionFallbackError(
              built.target,
              criterion.key,
              fallbackError,
            );
      await write(trace, { kind: "error", error: thrown });
      throw thrown;
    }
  };

  // Skip (requirement 1.8): the pair rejected the forced tool choice earlier.
  if (isRejectedPair(built.vendor, built.modelId)) {
    return runFallbackPath(
      null,
      `Forced tool choice skipped: vendor '${built.vendor}' and model '${built.modelId}' rejected it earlier in this process.`,
    );
  }

  // Step 2.
  const recording = new RecordingModel(built.model);
  const decisionModel = new LLMDecisionModel({
    model: recording,
    systemPrompt: prompt.text,
  });

  // Step 3.
  const question: Question = {
    question: criterion.question,
    choices: criterion.choices,
    uncertainty: criterion.allowUncertain,
  };

  let primaryError: unknown;
  try {
    const result = await decisionModel.ask(input, {
      [criterion.key]: question,
    });
    // Step 4.
    const answer = result.answers[criterion.key] as
      | string
      | boolean
      | Uncertain;
    const trace = buildRecord({
      answer,
      fallbackUsed: false,
      errorMessage: null,
      primary: toUsage3(result.usage),
      fallback: null,
    });
    await write(trace, { kind: "answer", answer });
    return { answer, trace, fallbackUsed: false };
  } catch (error) {
    if (error instanceof TraceWriteError) throw error;
    primaryError = error;
  }

  const observation: StreamObservation = recording.observation;
  const primaryUsage = toUsage3(observation.usage);

  // Classify the primary failure (requirement 1.12).
  const noToolCall = isForcedToolChoiceRejection(primaryError, observation);
  const providerRejection =
    !noToolCall && isProviderRejection(primaryError, observation);

  // Any other error is recorded and rethrown unchanged.
  if (!noToolCall && !providerRejection) {
    const trace = buildRecord({
      answer: null,
      fallbackUsed: false,
      errorMessage: messageOf(primaryError),
      primary: primaryUsage,
      fallback: null,
    });
    await write(trace, { kind: "error", error: primaryError });
    throw primaryError;
  }

  if (providerRejection) {
    // Remember before the fallback so the pair stays remembered if it fails.
    rememberRejectedPair(built.vendor, built.modelId);
    return runFallbackPath(
      primaryUsage,
      `Forced tool choice rejected by the provider (status 400): ${messageOf(primaryError)}`,
    );
  }

  const names = observation.toolUseNames.join(", ");
  return runFallbackPath(
    primaryUsage,
    `Forced tool choice not honored (stopReason=${observation.stopReason}, tool calls=[${names}]): ${messageOf(primaryError)}`,
  );
}
