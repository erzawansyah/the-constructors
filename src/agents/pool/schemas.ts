/**
 * Item_Pool_Store entry schemas (item-pool design "Entry schemas"). Eight
 * kinds; the last three (panel_rating, structural_result, selection) are
 * declared here and narrowed by later specs.
 */
import { z } from "zod";

import { ITEM_ID_PATTERN } from "./ids";

export const NON_CONTENT_FEATURES = [
  "behaviour",
  "feeling",
  "cognition",
  "preference",
  "self_belief",
] as const;
export const ITEM_CONTEXTS = ["global", "specific"] as const;
export const ITEM_ORIGINS = ["ai_initial", "ai_revision", "ai_added"] as const;
export const ITEM_STATUSES = ["active", "dropped", "reserve"] as const;

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json }
  | Json[];

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);
const dimensionIdSchema = z.string().regex(/^d[1-9][0-9]*$/);
const indicatorIdSchema = z.string().regex(/^d[1-9][0-9]*\.i[1-9][0-9]*$/);
const roundSchema = z.number().int().nonnegative();
const versionSchema = z.number().int().positive();

export const itemVersionSchema = z.strictObject({
  itemId: itemIdSchema,
  version: versionSchema,
  text: z.string().min(1),
  dimensionId: dimensionIdSchema,
  indicatorId: indicatorIdSchema,
  direction: z.literal("aligned"),
  feature: z.enum(NON_CONTENT_FEATURES),
  context: z.enum(ITEM_CONTEXTS),
  origin: z.enum(ITEM_ORIGINS),
  round: roundSchema, // Resume_State.loopRound of the attempt
  basedOnVersion: versionSchema.nullable(),
});
export type ItemVersion = z.infer<typeof itemVersionSchema>;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const itemStatusPayloadSchema = z.strictObject({
  itemId: itemIdSchema,
  status: z.enum(ITEM_STATUSES),
  stage: z.enum([
    "item_writer",
    "language_reviewer",
    "content_panel",
    "structural_screening",
  ]),
  reason: z.string().min(1),
  round: roundSchema,
});
export type ItemStatusPayload = z.infer<typeof itemStatusPayloadSchema>;

export const revisionRequestPayloadSchema = z.strictObject({
  itemId: itemIdSchema,
  version: versionSchema, // the version that was judged
  round: roundSchema,
  failed: z.array(z.string().min(1)).min(1), // criterion names, no judge text
});
export type RevisionRequest = z.infer<typeof revisionRequestPayloadSchema>;

export const coverageDecisionPayloadSchema = z.strictObject({
  dimensionId: dimensionIdSchema,
  choice: z.enum(["rewrite", "merge", "drop", "continue"]),
  toDimensionId: dimensionIdSchema.nullable(), // set only for merge
  decidedBy: z.enum(["creator", "committee"]),
  round: roundSchema,
  stage: z.enum(["content_panel", "structural_screening"]),
  interruptId: z.uuid().nullable(),
  decisionId: z.uuid().nullable(), // agent_decisions.id for a committee decision
});
export type CoverageDecision = z.infer<typeof coverageDecisionPayloadSchema>;

export const languageFlagPayloadSchema = z.discriminatedUnion("part", [
  z.strictObject({
    part: z.literal("decision"),
    scope: z.enum(["item", "dimension", "scale"]),
    itemId: itemIdSchema.nullable(),
    version: versionSchema.nullable(),
    dimensionId: z.string().nullable(),
    decisionKey: z.string().min(1),
    flags: z
      .array(
        z.strictObject({
          flag: z.string().min(1),
          kind: z.enum(["defect", "attribute"]),
          raised: z.boolean(),
        }),
      )
      .min(1),
    round: roundSchema,
    answer: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("boolean"), value: z.boolean() }),
      z.strictObject({ kind: z.literal("option"), value: z.string().min(1) }),
      z.strictObject({ kind: z.literal("uncertain") }),
    ]),
    // set only when the answer is uncertain and a defect flag is covered
    uncertainRule: z.enum(["keep_flagged", "drop"]).nullable(),
    criterionVersion: z.string().min(1),
    modelId: z.string().min(1),
  }),
  z.strictObject({
    part: z.literal("quote"),
    itemId: itemIdSchema,
    version: versionSchema,
    decisionKey: z.string().min(1),
    quote: z.string().min(1),
    modelId: z.string().min(1),
  }),
]);
export type LanguageFlagPayload = z.infer<typeof languageFlagPayloadSchema>;

const base = { seq: z.number().int().positive(), subject: z.string().min(1) };
const freeObject = z.record(z.string(), z.unknown());

export const poolEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("item_version"),
    payload: itemVersionSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("item_status"),
    payload: itemStatusPayloadSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("language_flag"),
    payload: languageFlagPayloadSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("revision_request"),
    payload: revisionRequestPayloadSchema,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("coverage_decision"),
    payload: coverageDecisionPayloadSchema,
  }),
  // Declared now, narrowed by the later specs. Payload must be a JSON object.
  z.strictObject({ ...base, kind: z.literal("panel_rating"), payload: freeObject }),
  z.strictObject({
    ...base,
    kind: z.literal("structural_result"),
    payload: freeObject,
  }),
  z.strictObject({ ...base, kind: z.literal("selection"), payload: freeObject }),
]);
export type PoolEntry = z.infer<typeof poolEntrySchema>;
export type PoolEntryKind = PoolEntry["kind"];
export type NewPoolEntry =
  PoolEntry extends infer E
    ? E extends { seq: number }
      ? Omit<E, "seq">
      : never
    : never;

/** Response_Format as read from `item_generation.response_format`. */
export const responseFormatSchema = z.strictObject({
  min_option: z.number(),
  max_option: z.number(),
  options: z
    .array(z.strictObject({ value: z.number(), label: z.string().min(1) }))
    .min(1),
});
export type ResponseFormat = z.infer<typeof responseFormatSchema>;

export const poolPlanSchema = z.strictObject({
  dimensions: z.array(
    z.strictObject({
      dimensionId: dimensionIdSchema,
      poolTarget: z.number().int().positive(),
      indicators: z.array(
        z.strictObject({
          indicatorId: indicatorIdSchema,
          count: z.number().int().positive(),
        }),
      ),
    }),
  ),
  total: z.number().int().nonnegative(),
});
export type PoolPlan = z.infer<typeof poolPlanSchema>;

/** JSON-safe payload of an entry, validated by the entry schema before it is written. */
export function serializeEntry(entry: PoolEntry): Json {
  const parsed = poolEntrySchema.parse(entry);
  return JSON.parse(JSON.stringify(parsed.payload)) as Json;
}

/**
 * Parses a stored row `{ seq, kind, subject, payload }` (extra columns
 * ignored). Throws naming the seq, kind and subject when malformed.
 */
export function parseEntry(row: unknown): PoolEntry {
  if (typeof row !== "object" || row === null) {
    throw new Error(
      `Malformed item_pool_entries row (${String(row)}): not an object`,
    );
  }
  const r = row as Record<string, unknown>;
  const label = `item_pool_entries row (seq ${String(r.seq)}, kind ${String(r.kind)}, subject ${String(r.subject)})`;
  const parsed = poolEntrySchema.safeParse({
    seq: r.seq,
    kind: r.kind,
    subject: r.subject,
    payload: r.payload,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Malformed ${label}: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid row"}`,
    );
  }
  return parsed.data;
}
