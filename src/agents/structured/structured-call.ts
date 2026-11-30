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

import type { BuiltModel, ModelTarget } from "../models/targets";

/** Key path of the owner's attempt bound in model-config.yaml (Requirement 17). A key name, not a value. */
export const STRUCTURED_OUTPUT_ATTEMPTS_KEY = "structured_output_attempts";

export interface StructuredCallErrorOptions {
  readonly stopReason?: StopReason | null;
  readonly configKey?: typeof STRUCTURED_OUTPUT_ATTEMPTS_KEY | null;
  readonly cause?: unknown;
}

export class StructuredCallError extends Error {
  override readonly name = "StructuredCallError";
  readonly target: ModelTarget;
  /** Set when the agent returned without valid structured output. */
  readonly stopReason: StopReason | null;
  /** Set for an Attempts_Limit_Stop. */
  readonly configKey: typeof STRUCTURED_OUTPUT_ATTEMPTS_KEY | null;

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
  }
}

export interface StructuredCallResult<S extends z.ZodType> {
  readonly value: z.output<S>;
  readonly usage: Usage | null;
  readonly stopReason: StopReason;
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

  const agent = new Agent({
    model: built.model,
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
      limits: { structuredOutputAttempts: attempts },
    });
  } catch (error) {
    throw new StructuredCallError(
      `Structured output call for ${describeTarget(built.target)} failed: ${errorMessageOf(error)}`,
      built.target,
      { cause: error },
    );
  }

  return interpretAgentResult(
    built.target,
    {
      stopReason: result.stopReason,
      structuredOutput: result.structuredOutput,
      usage: result.metrics?.accumulatedUsage,
    },
    schema,
    attempts,
  );
}
