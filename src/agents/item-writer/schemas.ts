/**
 * Item_Writer schemas (item-pool design "Item_Writer core"). The model writes
 * text, feature and context only. There is no direction field (FR-ITEM-7.2);
 * code assigns the Item_Id, dimension, indicator, direction, origin and round.
 */
import { z } from "zod";

import { literatureReportSchema } from "../literature/schemas";
import { ITEM_ID_PATTERN } from "../pool/ids";
import {
  ITEM_CONTEXTS,
  NON_CONTENT_FEATURES,
  poolPlanSchema,
  responseFormatSchema,
} from "../pool/schemas";

const writtenItemSchema = z.strictObject({
  text: z.string().min(1),
  feature: z.enum(NON_CONTENT_FEATURES),
  context: z.enum(ITEM_CONTEXTS),
});
export type WrittenItem = z.infer<typeof writtenItemSchema>;

/** Output of one generation call: exactly `count` items (FR-ITEM-3.3). */
export function generationSchema(count: number) {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(
      `generationSchema: count must be a positive integer, got ${String(count)}`,
    );
  }
  return z.strictObject({ items: z.array(writtenItemSchema).length(count) });
}

/** Output of one revision call: the new text, feature and context (FR-ITEM-8.3). */
export const revisionSchema = writtenItemSchema;

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);

export const itemWriterOutputSchema = z.strictObject({
  report: literatureReportSchema, // carried forward for later stages and the reporter
  responseFormat: responseFormatSchema,
  plan: poolPlanSchema, // FR-ITEM-4.5
  round: z.number().int().nonnegative(),
  activeItemIds: z.array(itemIdSchema),
  changedItemIds: z.array(itemIdSchema),
});
export type ItemWriterOutput = z.infer<typeof itemWriterOutputSchema>;
