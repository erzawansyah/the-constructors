/**
 * Fallback_Path (agent-foundation design, "Fallback_Path"; requirements 6.2 to 6.4, 6.7, 6.8).
 *
 * Used after a Forced_Tool_Choice_Rejection: one bounded structured-output call
 * with an explicit "choose one" schema. Errors from runStructuredCall (including
 * ConfigError) propagate unwrapped.
 */
import { Uncertain } from "@strands-agents/sdk";
import type { Usage } from "@strands-agents/sdk";
import { z } from "zod";

import type { LoadOptions } from "@/lib/config";

import type { BuiltModel } from "../models/targets";
import { runStructuredCall } from "../structured/structured-call";
import { UNCERTAIN_VALUE, type Criterion } from "./criterion";

const BOOLEAN_TRUE = "true";
const BOOLEAN_FALSE = "false";

/** The wire values the model may return in the `answer` field. */
function allowedValues(criterion: Criterion): [string, ...string[]] {
  const base: readonly [string, ...string[]] =
    criterion.choices === "boolean"
      ? [BOOLEAN_TRUE, BOOLEAN_FALSE]
      : criterion.choices;
  const [first, ...rest] = base;
  return criterion.allowUncertain
    ? [first, ...rest, UNCERTAIN_VALUE]
    : [first, ...rest];
}

/**
 * `reason` accepts a string, null or a missing key: a model with nothing to
 * explain often sends `"reason": null` instead of leaving the key out.
 */
export function buildFallbackSchema(criterion: Criterion): z.ZodObject<{
  answer: z.ZodEnum<{ [k: string]: string }>;
  reason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}> {
  const answer = z.enum(allowedValues(criterion));
  const shape = criterion.allowUncertain
    ? { answer, reason: z.string().nullish() }
    : { answer };
  return z.object(shape).strict() as unknown as z.ZodObject<{
    answer: z.ZodEnum<{ [k: string]: string }>;
    reason: z.ZodOptional<z.ZodNullable<z.ZodString>>;
  }>;
}

export function fallbackInstruction(criterion: Criterion): string {
  const values = allowedValues(criterion)
    .map((v) => `"${v}"`)
    .join(", ");
  const lines = [
    `Question: ${criterion.question}`,
    `Allowed values for the "answer" field: ${values}.`,
    `Return exactly one of the allowed values in the "answer" field, spelled exactly as listed.`,
  ];
  if (criterion.allowUncertain) {
    lines.push(
      `Choose "${UNCERTAIN_VALUE}" only when no other value is clearly supported, and then you may explain briefly in the "reason" field.`,
    );
  }
  return lines.join("\n");
}

export async function runFallback(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  criterion: Criterion;
  config?: LoadOptions;
}): Promise<{
  answer: string | boolean | Uncertain;
  usage: Usage | null;
  /** Notes of attempts retried for a missing tool block. */
  retryNotes: readonly string[];
}> {
  const { built, systemPrompt, input, criterion, config } = args;
  const schema = buildFallbackSchema(criterion);

  const result = await runStructuredCall({
    built,
    systemPrompt: `${systemPrompt}\n\n${fallbackInstruction(criterion)}`,
    input,
    schema,
    ...(config === undefined ? {} : { config }),
  });

  const { answer, reason } = result.value;
  if (criterion.allowUncertain && answer === UNCERTAIN_VALUE) {
    return {
      // A null reason means no reason was given.
      answer: new Uncertain(reason ?? undefined),
      usage: result.usage,
      retryNotes: result.retryNotes,
    };
  }
  if (criterion.choices === "boolean") {
    return {
      answer: answer === BOOLEAN_TRUE,
      usage: result.usage,
      retryNotes: result.retryNotes,
    };
  }
  return { answer, usage: result.usage, retryNotes: result.retryNotes };
}
