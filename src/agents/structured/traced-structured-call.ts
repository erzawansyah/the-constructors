/**
 * Traced structured call (interviewer-agent design, "Traced structured call";
 * requirements 9.4, 9.5, 9.6, 9.8).
 *
 * One `runStructuredCall` and exactly one Trace_Record per call. The record
 * follows the field rules of `decide()`: `answer` null, `fallbackUsed` false,
 * `criterionKey` the call kind. Each retried attempt (a completed toolUse stop
 * without a tool block) adds one more record before the final one, with an
 * `errorMessage` naming the missing tool block. The call error is rethrown unchanged; a sink
 * failure throws `TraceWriteError` carrying the call outcome. The record holds
 * no Conversation_Record text and no API key.
 */
import type { z } from "zod";

import type { LoadOptions } from "@/lib/config";

import {
  TraceWriteError,
  type CallContext,
  type CallOutcome,
  type Clock,
} from "../decision/decide";
import type { RenderedPrompt } from "../prompt-registry/registry";
import type { BuiltModel } from "../models/targets";
import type { TraceRecord, Usage3 } from "../trace/record";
import type { TraceSink } from "../trace/sink";
import {
  StructuredCallError,
  runStructuredCall,
  type StructuredCallResult,
} from "./structured-call";

export type StructuredCallKind =
  | "interview_question"
  | "nearby_construct"
  | "interview_brief"
  | "theory_question"
  | "committee_decision"
  | "framework_revision"
  | "item_generation"
  | "item_revision"
  | "language_trigger"
  | "persona_answers";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

export async function runTracedStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  prompt: RenderedPrompt;
  input: string;
  schema: S;
  callKind: StructuredCallKind;
  context: CallContext;
  sink: TraceSink;
  clock?: Clock;
  config?: LoadOptions;
}): Promise<StructuredCallResult<S>> {
  const { built, prompt, input, schema, callKind, context, sink, config } =
    args;
  const clock = args.clock ?? systemClock;
  const start = clock.now();

  const buildRecord = (
    usage: Usage3 | null,
    errorMessage: string | null,
  ): TraceRecord => ({
    stage: built.target.kind === "stage" ? built.target.stage : "content_panel",
    judgeId: built.target.kind === "judge" ? built.target.id : null,
    promptStage: prompt.stage,
    promptVersion: prompt.version,
    runId: context.runId,
    stageResultId: context.stageResultId,
    itemId: context.itemId,
    criterionKey: callKind,
    indicator: context.indicator,
    vendor: built.vendor,
    modelId: built.modelId,
    modelVersion: null,
    temperature: built.settings.temperature,
    generationSettings: {
      maxTokens: built.settings.maxTokens,
      timeoutSeconds: built.settings.timeoutSeconds,
    },
    answer: null,
    fallbackUsed: false,
    latencyMs: Math.max(0, Math.round(clock.now() - start)),
    tokenUsage: usage === null ? null : { primary: usage, fallback: null },
    errorMessage,
    finishedAt: clock.isoNow(),
  });

  // One record per retried attempt, then the final record of the call.
  const writeRetries = async (
    notes: readonly string[],
    outcome: CallOutcome,
  ): Promise<void> => {
    for (const note of notes) {
      try {
        await sink.write(buildRecord(null, note));
      } catch (sinkError) {
        throw new TraceWriteError(sinkError, outcome);
      }
    }
  };
  let result: StructuredCallResult<S>;
  try {
    result = await runStructuredCall({
      built,
      systemPrompt: prompt.text,
      input,
      schema,
      ...(config === undefined ? {} : { config }),
    });
  } catch (error) {
    await writeRetries(
      error instanceof StructuredCallError ? error.retryNotes : [],
      { kind: "error", error },
    );
    const record = buildRecord(
      null,
      error instanceof Error ? error.message : String(error),
    );
    try {
      await sink.write(record);
    } catch (sinkError) {
      throw new TraceWriteError(sinkError, { kind: "error", error });
    }
    throw error;
  }

  const usage: Usage3 | null =
    result.usage === null
      ? null
      : {
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
        };
  await writeRetries(result.retryNotes, {
    kind: "answer",
    answer: JSON.stringify(result.value),
  });
  try {
    await sink.write(buildRecord(usage, null));
  } catch (sinkError) {
    // CallOutcome has no structured-value form; keep the parsed value as JSON.
    throw new TraceWriteError(sinkError, {
      kind: "answer",
      answer: JSON.stringify(result.value),
    });
  }
  return result;
}
