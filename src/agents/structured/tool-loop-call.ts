/**
 * Tool-loop helper (literature-agent design, "Tool-loop helper", LD1, LD9 to
 * LD11).
 *
 * Runs one `Agent` loop with tools and a structured-output schema, bounded in
 * model requests by the caller's `turnLimit` and in failed structured-output
 * attempts by `structured_output_attempts` (read first, no default).
 * `structured-call.ts` stays unchanged; this file and that one are the only
 * places in `src/agents/` that construct an `Agent`.
 */
import { Agent, Model } from "@strands-agents/sdk";
import type {
  BaseModelConfig,
  CountTokensOptions,
  FunctionTool,
  Message,
  ModelInfo,
  ModelStreamEvent,
  StreamOptions,
  Usage,
} from "@strands-agents/sdk";
import type { z } from "zod";

import { get, type LoadOptions } from "@/lib/config";

import {
  isToolUseWithoutToolBlock,
  type StreamObservation,
} from "../decision/observe";
import type { BuiltModel } from "../models/targets";
import {
  STRUCTURED_OUTPUT_ATTEMPTS_KEY,
  StructuredCallError,
  ToolUseBlockMissingError,
  interpretAgentResult,
} from "./structured-call";

/**
 * Holds the first fatal error of a loop (store or sink failure). A thrown
 * tool callback only becomes an error tool result (SDK evidence E9), so the
 * callback trips the latch instead and the helper rethrows the latched error.
 */
export class FatalLatch {
  private latched: { readonly error: unknown } | null = null;
  private cancel: (() => void) | null = null;

  /** First error wins; calls the registered cancel once. */
  trip(error: unknown): void {
    if (this.latched !== null) return;
    this.latched = { error };
    if (this.cancel !== null) this.cancel();
  }

  /** Registers the cancel callback. Runs at once when the latch already tripped. */
  onTrip(cancel: () => void): void {
    this.cancel = cancel;
    if (this.latched !== null) cancel();
  }

  get error(): unknown | null {
    return this.latched === null ? null : this.latched.error;
  }

  /** True once tripped, also when the tripping value was null or undefined. */
  get tripped(): boolean {
    return this.latched !== null;
  }
}

export interface LoopRequestRecord {
  /** 1-based model request number in this loop. */
  readonly index: number;
  readonly observation: StreamObservation;
  readonly latencyMs: number;
  readonly error: unknown | null;
}

export type ToolLoopResult<S extends z.ZodType> =
  | {
      kind: "output";
      value: z.output<S>;
      usage: Usage | null;
      requests: number;
    }
  | { kind: "turn_limit"; requests: number };

/**
 * Wraps a model for one Research_Loop. After each `stream` ends or throws it
 * awaits `onModelRequest`. A rejection from `onModelRequest` trips the latch
 * and is rethrown from `stream`.
 */
export class TracingLoopModel extends Model<BaseModelConfig> {
  private streams = 0;
  private lastObservation: StreamObservation = {
    forcedToolName: null,
    toolUseNames: [],
    stopReason: null,
    usage: null,
    completed: false,
  };

  constructor(
    private readonly inner: Model<BaseModelConfig>,
    private readonly latch: FatalLatch,
    private readonly onModelRequest: (
      record: LoopRequestRecord,
    ) => Promise<void>,
  ) {
    super();
  }

  /** Number of model requests started so far. */
  get streamCount(): number {
    return this.streams;
  }

  /** A copy of the observation of the latest request. */
  get observation(): StreamObservation {
    return {
      ...this.lastObservation,
      toolUseNames: [...this.lastObservation.toolUseNames],
    };
  }

  updateConfig(modelConfig: BaseModelConfig): void {
    this.inner.updateConfig(modelConfig);
  }

  getConfig(): BaseModelConfig {
    return this.inner.getConfig();
  }

  override get modelId(): string | undefined {
    return this.inner.modelId;
  }

  override get stateful(): boolean {
    return this.inner.stateful;
  }

  override get modelInfo(): ModelInfo {
    return this.inner.modelInfo;
  }

  override countTokens(
    messages: Message[],
    options?: CountTokensOptions,
  ): Promise<number> {
    return this.inner.countTokens(messages, options);
  }

  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    this.streams += 1;
    const index = this.streams;
    const obs: StreamObservation = {
      forcedToolName: null,
      toolUseNames: [],
      stopReason: null,
      usage: null,
      completed: false,
    };
    const choice = options?.toolChoice;
    if (choice && "tool" in choice) obs.forcedToolName = choice.tool.name;
    this.lastObservation = obs;

    const started = Date.now();
    let failure: { readonly error: unknown } | null = null;
    try {
      for await (const event of this.inner.stream(messages, options)) {
        if (event.type === "modelContentBlockStartEvent") {
          if (event.start?.type === "toolUseStart") {
            obs.toolUseNames.push(event.start.name);
          }
        } else if (event.type === "modelMessageStopEvent") {
          obs.stopReason = event.stopReason;
        } else if (event.type === "modelMetadataEvent") {
          if (event.usage) obs.usage = event.usage;
        }
        yield event;
      }
      obs.completed = true;
    } catch (error) {
      failure = { error };
    }

    try {
      await this.onModelRequest({
        index,
        observation: { ...obs, toolUseNames: [...obs.toolUseNames] },
        latencyMs: Date.now() - started,
        error: failure === null ? null : failure.error,
      });
    } catch (sinkError) {
      this.latch.trip(sinkError);
      throw sinkError;
    }
    if (failure !== null) throw failure.error;
  }
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runToolLoopStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  /** Draft schema with the Grounding_Check refinement. */
  schema: S;
  tools: readonly FunctionTool[];
  /** literature.max_iterations, read by the caller. */
  turnLimit: number;
  latch: FatalLatch;
  /** Called after each model request ends (success or error); awaited before the next request. */
  onModelRequest(record: LoopRequestRecord): Promise<void>;
  config?: LoadOptions;
}): Promise<ToolLoopResult<S>> {
  const { built, systemPrompt, input, schema, tools, turnLimit, latch, config } =
    args;

  // Step 1: a Null_Value throws ConfigError before any Agent or model request.
  const attempts = get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);

  const tracing = new TracingLoopModel(built.model, latch, args.onModelRequest);
  const agent = new Agent({
    model: tracing,
    systemPrompt,
    tools: [...tools],
    toolExecutor: "sequential",
    printer: false,
    retryStrategy: null,
    sandbox: false,
  });
  latch.onTrip(() => agent.cancel());

  let result;
  try {
    result = await agent.invoke(input, {
      structuredOutputSchema: schema,
      limits: { turns: turnLimit, structuredOutputAttempts: attempts },
    });
  } catch (error) {
    if (latch.tripped) throw latch.error;
    if (isToolUseWithoutToolBlock(error, tracing.observation)) {
      const typed = new ToolUseBlockMissingError(built.target, error);
      throw new StructuredCallError(typed.message, built.target, {
        cause: typed,
      });
    }
    throw new StructuredCallError(
      `Tool loop call for ${built.target.kind === "stage" ? `stage '${built.target.stage}'` : `judge '${built.target.id}'`} failed: ${errorMessageOf(error)}`,
      built.target,
      { cause: error },
    );
  }
  if (latch.tripped) throw latch.error;

  if (
    result.stopReason === "limitTurns" &&
    result.structuredOutput === undefined
  ) {
    return { kind: "turn_limit", requests: tracing.streamCount };
  }

  const interpreted = interpretAgentResult(
    built.target,
    {
      stopReason: result.stopReason,
      structuredOutput: result.structuredOutput,
      usage: result.metrics?.accumulatedUsage,
    },
    schema,
    attempts,
  );
  return {
    kind: "output",
    value: interpreted.value,
    usage: interpreted.usage,
    requests: tracing.streamCount,
  };
}
