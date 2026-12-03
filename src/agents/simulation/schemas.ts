/**
 * Rehearsal results and stage output (design "Rehearsal results and output").
 * Fit indices live in the rehearsal row, shown only with the copy label
 * `labels.simulation`; this output carries the copy key names.
 */
import { z } from "zod";

import {
  cfaSuccessSchema,
  cfaWarningSchema,
} from "../../lib/r-service/schemas";
import {
  ITEM_ID_PATTERN,
  literatureReportSchema,
  responseFormatSchema,
} from "./pool-port";

const itemIdSchema = z.string().regex(ITEM_ID_PATTERN);

export const recoveryCheckSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      itemId: z.string(),
      dimensionId: z.string(),
      loading: z.number().nullable(),
      positive: z.boolean().nullable(),
    }),
  ),
  pairs: z.array(
    z.strictObject({
      a: z.string(),
      b: z.string(),
      planted: z.number(),
      estimated: z.number().nullable(),
      absDiff: z.number().nullable(),
    }),
  ),
  loadingsPositive: z.number().int().nonnegative(),
  itemCount: z.number().int().nonnegative(),
});

export const rehearsalResultsSchema = z.strictObject({
  outcome: z.enum(["success", "warning", "cfa_error"]),
  cfa: z.union([
    cfaSuccessSchema,
    cfaWarningSchema,
    z.strictObject({
      status: z.literal("error"),
      message: z.string(),
      requestId: z.string().nullable(),
    }),
  ]),
  /** null unless the outcome is success. */
  recovery: recoveryCheckSchema.nullable(),
  planted: z.strictObject({
    itemDimension: z.record(z.string(), z.string()),
    correlation: z.number(),
    mean: z.number(),
    sd: z.number(),
    distribution: z.literal("normal"),
    sampling_seed: z.number().int().nonnegative(),
  }),
  personaCount: z.number().int().positive(),
  /** The configured persona model id, unchanged. */
  modelId: z.string(),
  /** R_Item_Id -> Item_Id. */
  itemIdMap: z.record(z.string(), z.string()),
});

export const simulationOutputSchema = z
  .strictObject({
    report: literatureReportSchema,
    responseFormat: responseFormatSchema,
    round: z.number().int().nonnegative(),
    selectedItemIds: z.array(itemIdSchema),
    skipped: z.boolean(),
    /** null if and only if skipped. */
    rehearsal: z
      .strictObject({
        rehearsalId: z.string().uuid(),
        outcome: z.enum(["success", "warning", "cfa_error"]),
        personaCount: z.number().int().positive(),
        converged: z.boolean(),
        /** null unless the outcome is success. */
        loadingsPositive: z.number().int().nonnegative().nullable(),
        itemCount: z.number().int().positive(),
        rehearsalPassed: z.boolean(),
      })
      .nullable(),
    copyKeys: z.strictObject({
      label: z.literal("labels.simulation"),
      ladder: z.literal("validity_ladder.technical_rehearsal"),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.skipped && v.rehearsal !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["rehearsal"],
        message: "rehearsal must be null when skipped is true",
      });
    }
    if (!v.skipped && v.rehearsal === null) {
      ctx.addIssue({
        code: "custom",
        path: ["rehearsal"],
        message: "rehearsal must not be null when skipped is false",
      });
    }
  });

export type RehearsalResults = z.infer<typeof rehearsalResultsSchema>;
export type SimulationOutput = z.infer<typeof simulationOutputSchema>;
