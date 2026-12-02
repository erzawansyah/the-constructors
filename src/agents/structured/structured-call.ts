/**
 * Structured_Call_Helper (agent-foundation design, "Structured call").
 *
 * One `Agent` structured-output invocation, bounded in failed attempts by the
 * owner's `structured_output_attempts` (read on every call, no default) and in
 * time by the BoundedModel inside `built.model`. This is the only place in
 * `src/agents/` that passes `structuredOutputSchema` to `Agent.invoke`.
 */
import { Agent } from "@strands-agents/sdk";
import type { StopReason, Usage } from "@strands-agents/sdk";
import type { z } from "zod";

import { get, type LoadOptions } from "@/lib/config";

import {
  RecordingModel,
  isToolUseWithoutToolBlock,
} from "../decision/observe";
import type { BuiltModel, ModelTarget } from "../models/targets";

/** Key path of the owner's attempt bound in model-config.yaml (Requirement 17). A key name, not a value. */
export const STRUCTURED_OUTPUT_ATTEMPTS_KEY = "structured_output_attempts";

export interface StructuredCallErrorOptions {
  readonly stopReason?: StopReason | null;
  readonly configKey?: typeof STRUCTURED_OUTPUT_ATTEMPTS_KEY | null;
  readonly cause?: unknown;
  /** Notes of attempts retried before this error, in order. */
  readonly retryNotes?: readonly string[];
}

export class StructuredCallError extends Error {
  override readonly name = "StructuredCallError";
  readonly target: ModelTarget;
  /** Set when the agent returned without valid structured output. */
  readonly stopReason: StopReason | null;
  /** Set for an Attempts_Limit_Stop. */
  readonly configKey: typeof STRUCTURED_OUTPUT_ATTEMPTS_KEY | null;
  /** One note per retried attempt (missing tool block), in order. */
  readonly retryNotes: readonly string[];
  constructor(
    message: string,
    target: ModelTarget,
    options: StructuredCallErrorOptions = {},
  ) {
    super(
      message,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.target = target;
    this.stopReason = options.stopReason === undefined ? null : options.stopReason;
    this.configKey = options.configKey === undefined ? null : options.configKey;
    this.retryNotes = options.retryNotes === undefined ? [] : options.retryNotes;
  }
}
/**
 * The provider completed a response with stop reason toolUse but sent no tool
 * block, so the SDK could not run the structured-output tool. Detected by
 * stream shape only. Counts as one failed structured-output attempt.
 */
export class ToolUseBlockMissingError extends Error {
  override readonly name = "ToolUseBlockMissingError";
  readonly target: ModelTarget;
  constructor(target: ModelTarget, cause: unknown) {
    super(
      `Structured output call for ${describeTarget(target)}: the model stopped with stopReason=toolUse but the response had no tool use block.`,
      { cause },
    );
    this.target = target;
  }
}

export interface StructuredCallResult<S extends z.ZodType> {
  readonly value: z.output<S>;
  readonly usage: Usage | null;
  readonly stopReason: StopReason;
  /** One note per attempt retried before the successful one (missing tool block). */
  readonly retryNotes: readonly string[];
}
export interface AgentResultView {
  readonly stopReason: StopReason;
  readonly structuredOutput?: unknown;
  readonly usage: Usage | null | undefined;
}

function describeTarget(target: ModelTarget): string {
  return target.kind === "stage"
    ? `stage '${target.stage}'`
    : `judge '${target.id}'`;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Design steps 5 to 7: turns a returned agent result into the parsed value or
 * a StructuredCallError. Pure; needs no Agent.
 */
export function interpretAgentResult<S extends z.ZodType>(
  target: ModelTarget,
  result: AgentResultView,
  schema: S,
  attempts: number,
): StructuredCallResult<S> {
  const name = describeTarget(target);
  const stopReason = result.stopReason;

  if (
    result.structuredOutput === undefined &&
    stopReason === "limitStructuredOutputAttempts"
  ) {
    throw new StructuredCallError(
      `Structured output call for ${name} stopped after ${STRUCTURED_OUTPUT_ATTEMPTS_KEY}=${attempts} failed attempts (stopReason=limitStructuredOutputAttempts).`,
      target,
      { stopReason, configKey: STRUCTURED_OUTPUT_ATTEMPTS_KEY },
    );
  }
  if (result.structuredOutput === undefined) {
    throw new StructuredCallError(
      `Structured output call for ${name} returned no structured output (stopReason=${stopReason}).`,
      target,
      { stopReason },
    );
  }
  const parsed = schema.safeParse(result.structuredOutput);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const issuePath =
      first !== undefined && first.path.length > 0
        ? first.path.map(String).join(".")
        : "(root)";
    throw new StructuredCallError(
      `Structured output call for ${name} returned output that fails the schema at ${issuePath} (stopReason=${stopReason}).`,
      target,
      { stopReason, cause: parsed.error },
    );
  }
  return {
    value: parsed.data,
    usage: result.usage === undefined ? null : result.usage,
    stopReason,
    retryNotes: [],
  };
}
export async function runStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  schema: S;
  /** Tests point this at a temp config dir. */
  config?: LoadOptions;
}): Promise<StructuredCallResult<S>> {
  const { built, systemPrompt, input, schema, config } = args;

  // Step 1: a Null_Value throws ConfigError before any Agent or model request.
  const attempts = get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);

  // One wrapper for all attempts: its stream count is the number of provider
  // requests, and each request is one attempt toward the bound.
  const recording = new RecordingModel(built.model);
  const retryNotes: string[] = [];
  const limitError = (): StructuredCallError =>
    new StructuredCallError(
      `Structured output call for ${describeTarget(built.target)} stopped after ${STRUCTURED_OUTPUT_ATTEMPTS_KEY}=${attempts} failed attempts (stopReason=limitStructuredOutputAttempts).`,
      built.target,
      {
        stopReason: "limitStructuredOutputAttempts",
        configKey: STRUCTURED_OUTPUT_ATTEMPTS_KEY,
        retryNotes,
      },
    );
  for (;;) {
    const remaining = attempts - recording.streamCount;
    if (remaining <= 0) throw limitError();
    const agent = new Agent({
      model: recording,
      systemPrompt,
      tools: [],
      printer: false,
      retryStrategy: null,
      sandbox: false,
    });
    let result;
    try {
      result = await agent.invoke(input, {
        structuredOutputSchema: schema,
        limits: { structuredOutputAttempts: remaining },
      });
    } catch (error) {
      if (isToolUseWithoutToolBlock(error, recording.observation)) {
        const typed = new ToolUseBlockMissingError(built.target, error);
        retryNotes.push(
          `Attempt ${recording.streamCount} of ${attempts} failed: ${typed.message}`,
        );
        continue;
      }
      throw new StructuredCallError(
        `Structured output call for ${describeTarget(built.target)} failed: ${errorMessageOf(error)}`,
        built.target,
        { cause: error, retryNotes },
      );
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
    return { ...interpreted, retryNotes };
  }
}
