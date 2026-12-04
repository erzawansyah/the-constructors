/**
 * Zod mirrors of the R service bodies (`r-service/CONTRACT.md`).
 *
 * Field names follow CONTRACT.md. Every object is strict, so a contract change
 * fails a test instead of passing silently.
 *
 * Request checks that go beyond the contract (positive-integer
 * `boot_iterations`, non-negative integer `random_seed`, non-empty strings,
 * equal lengths) are client-side checks made here before any HTTP call. They
 * are stricter than what R verifies; this file does not claim R enforces them.
 */
import { z } from "zod";

const num = z.number();
/** R `NA` is serialized as JSON `null`. */
const numOrNull = z.number().nullable();

export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

// ---------------------------------------------------------------- /ega

/** The eight `config` fields; the keys equal `EGA_CONTRACT_FIELDS`. */
const egaConfigSchema = z.strictObject({
  wto_threshold: num,
  stability_threshold: num,
  boot_iterations: z.number().int().positive(),
  network_method: z.string().min(1),
  community_algorithm: z.string().min(1),
  random_seed: z.number().int().nonnegative(),
  uva_method: z.string().min(1),
  bootstrap_type: z.string().min(1),
});

// The row minimum (3) mirrors EGA_MIN_ITEMS in the R validator
// (r-service/validation/request_validator.R); the EGAnet minimum for EGA and bootEGA.
export const egaRequestSchema = z
  .strictObject({
    embeddings: z.array(z.array(num)).min(3),
    item_ids: z.array(z.string().min(1)).min(3),
    intended_dimensions: z.array(z.number().int().nonnegative()).min(3),
    config: egaConfigSchema,
  })
  .superRefine((req, ctx) => {
    const n = req.embeddings.length;
    if (req.item_ids.length !== n) {
      ctx.addIssue({
        code: "custom",
        path: ["item_ids"],
        message: `item_ids length (${req.item_ids.length}) does not match embeddings rows (${n})`,
      });
    }
    if (req.intended_dimensions.length !== n) {
      ctx.addIssue({
        code: "custom",
        path: ["intended_dimensions"],
        message: `intended_dimensions length (${req.intended_dimensions.length}) does not match embeddings rows (${n})`,
      });
    }
    const width = req.embeddings[0]?.length ?? 0;
    req.embeddings.forEach((row, i) => {
      if (row.length !== width) {
        ctx.addIssue({
          code: "custom",
          path: ["embeddings", i],
          message: `embeddings row ${i} has length ${row.length}, expected ${width}`,
        });
      }
    });
    const seen = new Set<string>();
    req.item_ids.forEach((id, i) => {
      if (seen.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["item_ids", i],
          message: `item_ids holds a duplicate id "${id}"`,
        });
      }
      seen.add(id);
    });
  });
export type EgaRequest = z.infer<typeof egaRequestSchema>;

export const egaResponseSchema = z.strictObject({
  status: z.literal("success"),
  uva: z.strictObject({
    removed_items: z.array(z.string()),
    removed_wto_scores: z.record(
      z.string(),
      z.strictObject({
        // Owner decision (task 2.2): R can report no partner, so this is nullable.
        redundant_with: z.string().nullable(),
        wto: numOrNull,
      }),
    ),
    reason: z.string(),
    // true when the last UVA pass would have removed every remaining item and was discarded.
    last_pass_discarded: z.boolean(),
  }),
  bootega: z.strictObject({
    removed_items: z.array(z.string()),
    removed_stability_scores: z.record(z.string(), numOrNull),
    reason: z.string(),
    stability_per_item: z.record(z.string(), numOrNull),
  }),
  retained_items: z.array(z.string()),
  nmi: z.strictObject({ initial: numOrNull, final: numOrNull }),
});
export type EgaResponse = z.infer<typeof egaResponseSchema>;

// ---------------------------------------------------------------- /cfa

const fitIndicesSchema = z.strictObject({
  chisq: numOrNull,
  df: numOrNull,
  pvalue: numOrNull,
  cfi: numOrNull,
  tli: numOrNull,
  rmsea: numOrNull,
  rmsea_ci_lower: numOrNull,
  rmsea_ci_upper: numOrNull,
  srmr: numOrNull,
});

export const cfaRequestSchema = z.strictObject({
  // `.int()` stays: the rehearsal is always ordinal, so responses are integers.
  responses: z.array(z.array(z.number().int())).min(2),
  item_ids: z.array(z.string().min(1)).min(2),
  model_specification: z.strictObject({
    factors: z
      .array(
        z.strictObject({
          name: z.string().min(1),
          items: z.array(z.string().min(1)).min(1),
        }),
      )
      .min(1),
  }),
  ordinal: z.boolean(),
});
export type CfaRequest = z.infer<typeof cfaRequestSchema>;

export const cfaSuccessSchema = z.strictObject({
  status: z.literal("success"),
  fit_variant: z.enum(["scaled_robust", "standard"]),
  fit_indices: fitIndicesSchema,
  loadings: z.record(z.string(), z.record(z.string(), numOrNull)),
  /** Key `<lhs>_<rhs>`, either order. */
  factor_correlations: z.record(z.string(), numOrNull),
  warnings: z.array(z.string()),
});
export type CfaSuccess = z.infer<typeof cfaSuccessSchema>;

export const cfaWarningSchema = z.strictObject({
  status: z.literal("warning"),
  message: z.string(),
  /** May be `{}`. */
  partial_fit_indices: z.record(z.string(), numOrNull),
  lavaan_warnings: z.array(z.string()),
});
export type CfaWarning = z.infer<typeof cfaWarningSchema>;

export const cfaResponseSchema = z.discriminatedUnion("status", [
  cfaSuccessSchema,
  cfaWarningSchema,
]);
export type CfaResponse = z.infer<typeof cfaResponseSchema>;

// ---------------------------------------------------------------- errors

export const rErrorBodySchema = z.object({
  status: z.literal("error"),
  message: z.string(),
  request_id: z.string().optional(),
});
export type RErrorBody = z.infer<typeof rErrorBodySchema>;
