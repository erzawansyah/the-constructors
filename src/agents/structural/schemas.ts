/**
 * Structural_Screening payload, output and subject shapes (design "Stored
 * payloads and output"). Pure: no config read, no IO.
 */
import { z } from "zod";

import { literatureReportSchema } from "../literature/schemas";
import { egaResponseSchema } from "../../lib/r-service/schemas";
import { ITEM_ID_PATTERN, responseFormatSchema } from "./pool-port";

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);
const roundSchema = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

export const structuralResultPayloadSchema = z.strictObject({
  round: roundSchema,
  configHash: z.string(),
  embedding: z.strictObject({
    provider: z.string(),
    model: z.string(),
    dimensions: z.number().int().positive(),
    batchCount: z.number().int().positive(),
    latencyMs: count,
    tokenUsage: z.strictObject({ inputTokens: count }).nullable(),
  }),
  rCall: z.strictObject({ durationMs: count }),
  /** Order sent. */
  itemIds: z.array(itemIdSchema),
  intendedDimensions: z.array(count),
  /** Ids already mapped back to Item_Ids. */
  response: egaResponseSchema,
});

export type StructuralResultPayload = z.infer<
  typeof structuralResultPayloadSchema
>;

export const selectionPayloadSchema = z.strictObject({
  round: roundSchema,
  order: z
    .array(z.enum(["i_cvi", "kappa_star", "stability", "attribute_flags"]))
    .min(1),
  target: z.number().int().positive(),
  dimensions: z.array(
    z.strictObject({
      dimensionId: z.string(),
      selected: z.array(itemIdSchema),
      reserve: z.array(itemIdSchema),
      ranking: z.array(
        z.strictObject({
          itemId: itemIdSchema,
          iCvi: z.number().nullable(),
          kappaStar: z.number().nullable(),
          stability: z.number().nullable(),
          attributeFlagCount: count,
        }),
      ),
    }),
  ),
});

export type SelectionPayload = z.infer<typeof selectionPayloadSchema>;

export const structuralOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  round: roundSchema,
  selectedItemIds: z.array(itemIdSchema),
  reserveItemIds: z.array(itemIdSchema),
  removed: z.strictObject({
    uva: z.array(itemIdSchema),
    bootega: z.array(itemIdSchema),
  }),
  nmi: z.strictObject({
    initial: z.number().nullable(),
    final: z.number().nullable(),
  }),
  nmiDrop: z.boolean(),
  embedding: z.strictObject({
    provider: z.string(),
    model: z.string(),
    dimensions: z.number().int().positive(),
  }),
  copyKeys: z.strictObject({
    label: z.literal("labels.structural_screening"),
    statement: z.literal("statements.structural_screening"),
  }),
});

export type StructuralOutput = z.infer<typeof structuralOutputSchema>;

/** Subject of the `structural_result` entry: `ega#r<round>`. */
export function resultSubject(round: number): string {
  return `ega#r${round}`;
}

/** Subject of the `selection` entry: `final#r<round>`. */
export function selectionSubject(round: number): string {
  return `final#r${round}`;
}
