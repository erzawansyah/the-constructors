/**
 * Trace_Record: the schema of one persisted agent call (agent-foundation
 * design, "Trace_Record"; NFR-1).
 *
 * The record has no rationale, confidence or probability field: the SDK
 * decision model returns none, and the schema is strict, so an extra key is
 * rejected. Holds no configured value.
 */
import { Uncertain } from "@strands-agents/sdk";
import { z } from "zod";

import { PROMPT_STAGES } from "@/lib/config/prompt-stages";

import { STAGE_KEYS } from "../models/targets";

/** Token counts of one attempt, as reported by the provider. */
export const usage3Schema = z.strictObject({
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
});
export type Usage3 = z.infer<typeof usage3Schema>;

/**
 * A decision answer. In memory an Uncertain answer is an `Uncertain`
 * instance. In JSON it is the SDK's `Uncertain.toJSON()` form
 * `{ uncertain: true, reason?: string }`, an object, so it cannot equal a
 * string choice or a boolean. Parsing the JSON form restores the instance.
 */
export const answerSchema = z.union([
  z.instanceof(Uncertain),
  z
    .strictObject({ uncertain: z.literal(true), reason: z.string().optional() })
    .transform((o) => new Uncertain(o.reason)),
  z.string(),
  z.boolean(),
  z.null(),
]);
export type TraceAnswer = z.infer<typeof answerSchema>;

/** ISO 8601 UTC with a `Z` suffix (z.iso.datetime rejects offsets by default). */
const finishedAtSchema = z.iso.datetime();

const nullableString = z.string().nullable();

export const traceRecordSchema = z.strictObject({
  stage: z.enum([...STAGE_KEYS, "content_panel"]),
  judgeId: nullableString,
  promptStage: z.enum(PROMPT_STAGES).nullable(),
  promptVersion: nullableString,
  runId: z.uuid().nullable(),
  stageResultId: z.uuid().nullable(),
  itemId: nullableString,
  criterionKey: nullableString,
  indicator: nullableString,
  vendor: z.string().min(1),
  modelId: z.string().min(1),
  modelVersion: nullableString,
  temperature: z.number().min(0),
  generationSettings: z.strictObject({
    maxTokens: z.number().int().positive(),
    timeoutSeconds: z.number().positive(),
  }),
  answer: answerSchema,
  fallbackUsed: z.boolean(),
  latencyMs: z.number().int().min(0),
  tokenUsage: z
    .strictObject({
      primary: usage3Schema.nullable(),
      fallback: usage3Schema.nullable(),
    })
    .nullable(),
  errorMessage: nullableString,
  finishedAt: finishedAtSchema,
});

export type TraceRecord = z.infer<typeof traceRecordSchema>;

/** JSON-safe form of an answer: `Uncertain` becomes `{ uncertain: true, reason? }`. */
export type TraceAnswerJson =
  | string
  | boolean
  | null
  | { uncertain: true; reason?: string };

export function traceAnswerToJson(answer: TraceAnswer): TraceAnswerJson {
  return answer instanceof Uncertain ? answer.toJSON() : answer;
}
