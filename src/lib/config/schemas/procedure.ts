/**
 * zod schema for `app-config/psychometric-procedure.yaml` (design "Data
 * Models", Requirements 3, 4, 5, 8).
 *
 * Every section is a strict object (unknown keys are rejected, Requirement
 * 8.4) and is never nullable. Every psychometric leaf uses a field-category
 * builder from `fields.ts`, so it accepts `null`, absent and `""` as "not yet
 * decided" and supplies no default.
 *
 * The fixed lists from the PRD (language review flags, provisional interview
 * checklist items) are required lists of non-empty strings: they are not owner
 * thresholds, and the language review stage cannot run without them.
 */
import { z } from "zod";

import { type EgaContractField } from "../ega-contract";
import {
  correlation,
  emptyToNull,
  enumOf,
  methodName,
  optionList,
  ownerText,
  positiveInt,
  positiveNumber,
  seed,
  unboundedNumber,
  unitInterval,
} from "./fields";

/** Required list of non-empty strings (flag lists, checklist items). */
function nameList() {
  return z.array(z.string().min(1, { error: "must be a non-empty string" }));
}

/** One labelled option of the response format (item-pool FR-ITEM-14.1). */
const responseOptionSchema = z.strictObject({
  value: z.number(),
  label: z.string().min(1, { error: "must be a non-empty string" }),
});
const responseFormatSchema = emptyToNull(
  z.strictObject({
    min_option: unboundedNumber(),
    max_option: unboundedNumber(),
    options: emptyToNull(
      z
        .array(responseOptionSchema)
        .min(1, { error: "must be a list with at least one option" }),
    ),
  }),
);
const itemGenerationSchema = z.strictObject({
  target_items_per_dimension: positiveInt(),
  pool_multiplier: positiveNumber(),
  max_pool_size: positiveInt(),
  pool_rounding: enumOf(["ceil", "floor", "round"] as const),
  response_format: responseFormatSchema,
});

/**
 * PRD FR-LANG-2. Each flag appears at most once, and no flag is both a defect
 * and an attribute.
 */
const languageReviewSchema = z
  .strictObject({
    defect_flags: nameList(),
    attribute_flags: nameList(),
    // item-pool FR-LANG-1: names are checked against the flag registry at read time.
    active_flags: emptyToNull(
      z
        .array(z.string().min(1, { error: "must be a non-empty string" }))
        .min(1, { error: "must be a list with at least one flag" }),
    ),
    uncertain_defect_rule: enumOf(["keep_flagged", "drop"] as const),
  })
  .superRefine((value, ctx) => {
    const seen = new Map<string, "defect_flags" | "attribute_flags">();
    const lists = ["defect_flags", "attribute_flags"] as const;
    for (const list of lists) {
      value[list].forEach((flag, index) => {
        const first = seen.get(flag);
        if (first === undefined) {
          seen.set(flag, list);
          return;
        }
        ctx.addIssue({
          code: "custom",
          path: [list, index],
          message:
            first === list
              ? `flag '${flag}' is listed more than once`
              : `flag '${flag}' is listed in both defect_flags and attribute_flags`,
        });
      });
    }
  });

const contentPanelSchema = z
  .strictObject({
    i_cvi_threshold: unitInterval(),
    s_cvi_ave_threshold: unitInterval(),
    kappa_star_threshold: unitInterval(),
    // Any number until the owner verifies the Colquitt et al. (2019) formulas (Requirement 8.11).
    definitional_correspondence_threshold: unboundedNumber(),
    distinctiveness_threshold: unboundedNumber(),
    max_revision_rounds: positiveInt(),
    min_items_per_dimension: positiveInt(),
    relevance_options: optionList(),
    distinctiveness_options: optionList(),
    // content-panel FR-PANEL-40..42. Absent key and null both read as unset.
    relevant_options: optionList(),
    uncertain_rule: enumOf([
      "count_as_not_relevant",
      "exclude_from_denominator",
    ] as const),
    // `gate` is rejected until the owner closes OD-CP-3.
    distinctiveness_mode: enumOf(["off", "record"] as const),
    i_cvi_comparison: enumOf(["gte", "gt"] as const),
    kappa_star_comparison: enumOf(["gte", "gt"] as const),
  })
  .superRefine((value, ctx) => {
    const { relevant_options: relevant, relevance_options: all } = value;
    if (relevant == null || all == null) return;
    relevant.forEach((option, index) => {
      if (!all.includes(option)) {
        ctx.addIssue({
          code: "custom",
          path: ["relevant_options", index],
          message: `option '${option}' is not listed in relevance_options`,
        });
      }
    });
  });

/**
 * Exactly the `/ega` config fields. `satisfies` makes a missing or extra
 * contract field a type error.
 */
const structuralScreeningShape = {
  wto_threshold: unitInterval(),
  stability_threshold: unitInterval(),
  boot_iterations: positiveInt(),
  network_method: methodName(),
  community_algorithm: methodName(),
  random_seed: seed(),
  uva_method: methodName(),
  bootstrap_type: methodName(),
} satisfies Record<EgaContractField, z.ZodType>;

/**
 * structural-and-rehearsal FR-STRUCT-39: selection criteria order (OD-SS-2).
 * Not an `/ega` contract field, so it is never sent to R and sits outside
 * `structuralScreeningShape`.
 */
const selectionOrderSchema = emptyToNull(
  z
    .array(
      z.enum(["i_cvi", "kappa_star", "stability", "attribute_flags"], {
        error: "must be one of: i_cvi, kappa_star, stability, attribute_flags",
      }),
    )
    .min(1, { error: "must be a list with at least one criterion" })
    .superRefine((list, ctx) => {
      list.forEach((name, index) => {
        if (list.indexOf(name) !== index) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: `criterion '${name}' is listed more than once`,
          });
        }
      });
    }),
);
const structuralScreeningSchema = z.strictObject({
  ...structuralScreeningShape,
  selection_order: selectionOrderSchema,
});

/**
 * structural-and-rehearsal FR-SIM-30, FR-SIM-31. The five added keys are
 * optional: an absent key, null and "" all read as unset.
 */
const simulationSchema = z
  .strictObject({
    enabled: emptyToNull(z.boolean({ error: "must be true or false" })),
    persona_multiplier: positiveNumber(),
    persona_rounding: enumOf(["ceil", "floor", "round"] as const),
    latent_trait_distribution: methodName(),
    latent_trait_mean: unboundedNumber(),
    latent_trait_sd: positiveNumber(),
    latent_factor_correlation: correlation(),
    sampling_seed: seed(),
    // The stage rejects `missing`; the schema keeps both values.
    uncertain_handling: enumOf(["disabled", "missing"] as const),
    band_cut_low: unboundedNumber(),
    band_cut_high: unboundedNumber(),
    rehearsal_pass_rule: enumOf([
      "converged",
      "converged_and_loadings_positive",
    ] as const),
  })
  .superRefine((value, ctx) => {
    const { band_cut_low: low, band_cut_high: high } = value;
    if (low == null || high == null) return;
    if (!(low < high)) {
      ctx.addIssue({
        code: "custom",
        path: ["band_cut_low"],
        message: "band_cut_low must be less than band_cut_high",
      });
    }
  });

const feedbackTiersSchema = z.strictObject({
  tier2_min: positiveInt(),
  tier3_min: positiveInt(),
});

const rewriteSchema = z.strictObject({
  max_rounds_business: positiveInt(),
  max_rounds_scientist: positiveInt(),
});

/**
 * When each checklist item counts as known (interviewer-agent Requirement 4.4).
 * The whole section is optional: an absent section or key reads as `unset`.
 */
const completenessCriteriaSchema = z.strictObject({
  construct_definition: ownerText(),
  target_population: ownerText(),
  intended_dimensions: ownerText(),
  time_frame: ownerText(),
  context_of_use: ownerText(),
});

const interviewSchema = z.strictObject({
  max_iterations: positiveInt(),
  checklist_items: nameList(),
  completeness_criteria: completenessCriteriaSchema.optional(),
});

/**
 * Closed-question criteria of the literature stage (literature-agent). The
 * whole section is optional: an absent section or key reads as `unset`.
 */
const literatureCriteriaSchema = z.strictObject({
  measures_construct: ownerText(),
  business_key_decision: ownerText(),
});

const literatureSchema = z.strictObject({
  max_iterations: positiveInt(),
  min_citations_per_decision: positiveInt(),
  max_theory_questions: positiveInt(),
  criteria: literatureCriteriaSchema.optional(),
});

export const procedureSchema = z.strictObject({
  item_generation: itemGenerationSchema,
  language_review: languageReviewSchema,
  content_panel: contentPanelSchema,
  structural_screening: structuralScreeningSchema,
  simulation: simulationSchema,
  feedback_tiers: feedbackTiersSchema,
  rewrite: rewriteSchema,
  interview: interviewSchema,
  literature: literatureSchema,
});

export type ProcedureConfig = z.infer<typeof procedureSchema>;
export type ItemGeneration = ProcedureConfig["item_generation"];
export type LanguageReview = ProcedureConfig["language_review"];
export type ContentPanel = ProcedureConfig["content_panel"];
export type StructuralScreening = ProcedureConfig["structural_screening"];
export type Simulation = ProcedureConfig["simulation"];
export type FeedbackTiers = ProcedureConfig["feedback_tiers"];
export type Rewrite = ProcedureConfig["rewrite"];
export type Interview = ProcedureConfig["interview"];
export type Literature = ProcedureConfig["literature"];
