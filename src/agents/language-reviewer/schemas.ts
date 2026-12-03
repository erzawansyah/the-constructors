/**
 * Language_Reviewer schemas (item-pool design "Trigger schema" and
 * "Language_Reviewer output"; FR-LANG-3.2, FR-LANG-4.5).
 */
import { z } from "zod";

import { literatureReportSchema } from "../literature/schemas";
import { ITEM_ID_PATTERN } from "../pool/ids";
import { poolPlanSchema, responseFormatSchema } from "../pool/schemas";

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);
const count = z.number().int().nonnegative();

/**
 * Built per call. The refinement runs inside the structured-output tool, so a
 * quote that is not in the item text fails the structured-output attempt and
 * the model can fix it.
 */
export function triggerSchema(itemText: string) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return z.strictObject({
    quote: z
      .string()
      .min(1)
      .refine((q) => norm(q) !== "" && norm(itemText).includes(norm(q)), {
        message: "quote must be copied from the item text",
      }),
  });
}

export const languageReviewOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  plan: poolPlanSchema,
  round: count,
  activeItemIds: z.array(itemIdSchema),
  reviewedItemIds: z.array(itemIdSchema),
  droppedItemIds: z.array(itemIdSchema),
  metrics: z.strictObject({
    decisions: count,
    reused: count,
    uncertain: count,
    quotes: count,
    skippedAfterDrop: count,
  }),
});
export type LanguageReviewOutput = z.infer<typeof languageReviewOutputSchema>;
