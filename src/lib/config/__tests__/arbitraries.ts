// Feature: config-structure
/**
 * fast-check generators for the config property tests (design "Testing
 * Strategy", "Correctness Properties"; Requirements 14.5 to 14.8).
 *
 * One leaf table per config file maps every dotted leaf path to its field
 * category. The categories mirror the builders in `schemas/fields.ts` and the
 * required (non-nullable) fields of the three schemas. Later tests pick a leaf
 * from the table and know which valid, invalid and wrong-typed values apply.
 *
 * Whole-config generators build raw (pre-parse) objects that always pass the
 * real schemas. Each nullable leaf is independently `null`, absent (key
 * omitted), `""` or a valid value. Generated objects are YAML-serialisable:
 * finite numbers only, no `-0`, no `undefined` anywhere (absent keys are
 * omitted, not set to `undefined`).
 *
 * Pure in-memory helpers: nothing here reads or writes files.
 *
 * TEST ONLY: every number and string generated here is a test value, never an
 * owner decision, and is never written to `app-config/`.
 *
 * fast-check API verified against the installed package (4.11.0,
 * `node_modules/fast-check/lib/fast-check.d.ts`): `fc.double` with `noNaN`,
 * `noDefaultInfinity`, `minExcluded`, `maxExcluded`; `fc.string` with `unit`,
 * `minLength`, `maxLength`; `fc.uniqueArray` with `selector`; `fc.dictionary`
 * with `minKeys`, `maxKeys`; `fc.oneof` with weighted arbitraries;
 * `fc.DoubleConstraints` type.
 */
import fc from "fast-check";
import { PROMPT_STAGES } from "../prompt-stages";
import type { ConfigFileId } from "../files";

// ---------------------------------------------------------------------------
// Leaf categories
// ---------------------------------------------------------------------------

/** Nullable categories: the builders in `schemas/fields.ts` plus open copy text. */
export type NullableCategory =
  | "unitInterval"
  | "unboundedNumber"
  | "positiveInt"
  | "positiveNumber"
  | "seed"
  | "correlation"
  | "nonNegativeNumber"
  | "methodName"
  | "optionList"
  | "enumOf"
  | "enumList" // nullable non-empty list of unique values drawn from `enumValues`
  | "boolean" // nullable true/false (simulation.enabled)
  | "openText"
  | "openTemplate" // nullable; when set, contains the required placeholders
  | "responseOptions"; // nullable list of `{ value, label }` (item-pool response format)

/** Required categories: never a Null_Value in a valid file. */
export type RequiredCategory =
  | "text" // non-empty string (labels, buttons, prompt versions, judge id)
  | "textList" // list of non-empty strings, at least one
  | "nameList" // list of non-empty strings, may be empty (checklist_items)
  | "flagList" // language_review flag list (disjoint, no duplicates)
  | "placeholderList" // list of `{lower_snake}` tokens, may be empty
  | "template" // non-empty string containing required placeholders
  | "judgeList"; // content panel judges (unique ids, at least one)

export type LeafCategory = NullableCategory | RequiredCategory;

/** JSON type of the leaf's base schema; used to build wrong-typed values. */
export type BaseType =
  | "number"
  | "string"
  | "boolean"
  | "stringArray"
  | "objectArray";

export const NUMERIC_CATEGORIES = Object.freeze([
  "unitInterval",
  "unboundedNumber",
  "positiveInt",
  "positiveNumber",
  "seed",
  "correlation",
  "nonNegativeNumber",
] as const);
export type NumericCategory = (typeof NUMERIC_CATEGORIES)[number];

export interface LeafSpec {
  readonly path: string;
  readonly category: LeafCategory;
  readonly nullable: boolean;
  readonly baseType: BaseType;
  /** Allowed literals for `enumOf`. */
  readonly enumValues?: readonly string[];
  /** Placeholders a `template` must contain. */
  readonly requiredPlaceholders?: readonly string[];
}

const NULLABLE: ReadonlySet<LeafCategory> = new Set<LeafCategory>([
  "unitInterval",
  "unboundedNumber",
  "positiveInt",
  "positiveNumber",
  "seed",
  "correlation",
  "nonNegativeNumber",
  "methodName",
  "optionList",
  "enumOf",
  "enumList",
  "boolean",
  "openText",
  "openTemplate",
  "responseOptions",
]);

function baseTypeOf(category: LeafCategory): BaseType {
  switch (category) {
    case "unitInterval":
    case "unboundedNumber":
    case "positiveInt":
    case "positiveNumber":
    case "seed":
    case "correlation":
    case "nonNegativeNumber":
      return "number";
    case "boolean":
      return "boolean";
    case "methodName":
    case "enumOf":
    case "openText":
    case "openTemplate":
    case "text":
    case "template":
      return "string";
    case "optionList":
    case "enumList":
    case "textList":
    case "nameList":
    case "flagList":
    case "placeholderList":
      return "stringArray";
    case "judgeList":
    case "responseOptions":
      return "objectArray";
  }
}

export function isNumericCategory(c: LeafCategory): c is NumericCategory {
  return (NUMERIC_CATEGORIES as readonly string[]).includes(c);
}

type SpecInput =
  | LeafCategory
  | {
      category: LeafCategory;
      enumValues?: readonly string[];
      requiredPlaceholders?: readonly string[];
    };

function table(
  entries: ReadonlyArray<readonly [string, SpecInput]>,
): readonly LeafSpec[] {
  return Object.freeze(
    entries.map(([path, input]) => {
      const opts = typeof input === "string" ? { category: input } : input;
      return Object.freeze({
        path,
        category: opts.category,
        nullable: NULLABLE.has(opts.category),
        baseType: baseTypeOf(opts.category),
        ...(opts.enumValues ? { enumValues: opts.enumValues } : {}),
        ...(opts.requiredPlaceholders
          ? { requiredPlaceholders: opts.requiredPlaceholders }
          : {}),
      });
    }),
  );
}

const MODEL_STAGES = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const;

const PROCEDURE_LEAVES = table([
  ["item_generation.target_items_per_dimension", "positiveInt"],
  ["item_generation.pool_multiplier", "positiveNumber"],
  ["item_generation.max_pool_size", "positiveInt"],
  [
    "item_generation.pool_rounding",
    { category: "enumOf", enumValues: ["ceil", "floor", "round"] },
  ],
  ["item_generation.response_format.min_option", "unboundedNumber"],
  ["item_generation.response_format.max_option", "unboundedNumber"],
  ["item_generation.response_format.options", "responseOptions"],
  ["language_review.defect_flags", "flagList"],
  ["language_review.attribute_flags", "flagList"],
  ["language_review.active_flags", "optionList"],
  [
    "language_review.uncertain_defect_rule",
    { category: "enumOf", enumValues: ["keep_flagged", "drop"] },
  ],
  ["content_panel.i_cvi_threshold", "unitInterval"],
  ["content_panel.s_cvi_ave_threshold", "unitInterval"],
  ["content_panel.kappa_star_threshold", "unitInterval"],
  ["content_panel.definitional_correspondence_threshold", "unboundedNumber"],
  ["content_panel.distinctiveness_threshold", "unboundedNumber"],
  ["content_panel.max_revision_rounds", "positiveInt"],
  ["content_panel.min_items_per_dimension", "positiveInt"],
  ["content_panel.relevance_options", "optionList"],
  ["content_panel.distinctiveness_options", "optionList"],
  ["content_panel.relevant_options", "optionList"],
  [
    "content_panel.uncertain_rule",
    {
      category: "enumOf",
      enumValues: ["count_as_not_relevant", "exclude_from_denominator"],
    },
  ],
  [
    "content_panel.distinctiveness_mode",
    { category: "enumOf", enumValues: ["off", "record"] },
  ],
  [
    "content_panel.i_cvi_comparison",
    { category: "enumOf", enumValues: ["gte", "gt"] },
  ],
  [
    "content_panel.kappa_star_comparison",
    { category: "enumOf", enumValues: ["gte", "gt"] },
  ],
  ["structural_screening.wto_threshold", "unitInterval"],
  ["structural_screening.stability_threshold", "unitInterval"],
  ["structural_screening.boot_iterations", "positiveInt"],
  ["structural_screening.network_method", "methodName"],
  ["structural_screening.community_algorithm", "methodName"],
  ["structural_screening.random_seed", "seed"],
  ["structural_screening.uva_method", "methodName"],
  ["structural_screening.bootstrap_type", "methodName"],
  [
    "structural_screening.selection_order",
    {
      category: "enumList",
      enumValues: ["i_cvi", "kappa_star", "stability", "attribute_flags"],
    },
  ],
  ["simulation.enabled", "boolean"],
  ["simulation.persona_multiplier", "positiveNumber"],
  [
    "simulation.persona_rounding",
    { category: "enumOf", enumValues: ["ceil", "floor", "round"] },
  ],
  ["simulation.latent_trait_distribution", "methodName"],
  ["simulation.latent_trait_mean", "unboundedNumber"],
  ["simulation.latent_trait_sd", "positiveNumber"],
  ["simulation.latent_factor_correlation", "correlation"],
  ["simulation.sampling_seed", "seed"],
  [
    "simulation.uncertain_handling",
    { category: "enumOf", enumValues: ["disabled", "missing"] },
  ],
  ["simulation.band_cut_low", "unboundedNumber"],
  ["simulation.band_cut_high", "unboundedNumber"],
  [
    "simulation.rehearsal_pass_rule",
    {
      category: "enumOf",
      enumValues: ["converged", "converged_and_loadings_positive"],
    },
  ],
  ["feedback_tiers.tier2_min", "positiveInt"],
  ["feedback_tiers.tier3_min", "positiveInt"],
  ["rewrite.max_rounds_business", "positiveInt"],
  ["rewrite.max_rounds_scientist", "positiveInt"],
  ["interview.max_iterations", "positiveInt"],
  ["interview.checklist_items", "nameList"],
  ["interview.completeness_criteria.construct_definition", "openText"],
  ["interview.completeness_criteria.target_population", "openText"],
  ["interview.completeness_criteria.intended_dimensions", "openText"],
  ["interview.completeness_criteria.time_frame", "openText"],
  ["interview.completeness_criteria.context_of_use", "openText"],
  ["literature.max_iterations", "positiveInt"],
  ["literature.min_citations_per_decision", "positiveInt"],
  ["literature.max_theory_questions", "positiveInt"],
  ["literature.criteria.measures_construct", "openText"],
  ["literature.criteria.business_key_decision", "openText"],
]);

const MODEL_LEAVES = table([
  ...MODEL_STAGES.slice(0, 4).flatMap(stageLeaves),
  ["stages.content_panel.judges", "judgeList"],
  ...MODEL_STAGES.slice(4).flatMap(stageLeaves),
  ["structured_output_attempts", "positiveInt"],
  ["embedding.provider", "methodName"],
  ["embedding.model", "methodName"],
  ["embedding.dimensions", "positiveInt"],
  ["embedding.max_batch_size", "positiveInt"],
  ...PROMPT_STAGES.map((s) => [`prompt_versions.${s}`, "text"] as const),
]);

function stageLeaves(stage: string): Array<readonly [string, LeafCategory]> {
  return [
    [`stages.${stage}.vendor`, "methodName"],
    [`stages.${stage}.model`, "methodName"],
    [`stages.${stage}.temperature`, "nonNegativeNumber"],
    [`stages.${stage}.max_tokens`, "positiveInt"],
    [`stages.${stage}.timeout_seconds`, "positiveNumber"],
  ];
}

const COPY_LEAVES = table([
  ["informed_consent.title", "text"],
  [
    "informed_consent.body",
    { category: "template", requiredPlaceholders: ["{data_policy}"] },
  ],
  ["informed_consent.agree_button", "text"],
  ["informed_consent.decline_button", "text"],
  ["informed_consent.placeholders", "placeholderList"],
  ["consent.data_policy_research", "text"],
  ["consent.data_policy_private", "text"],
  ["consent.decline_closing", "text"],
  ["clinical_warning.scientist.title", "text"],
  [
    "clinical_warning.scientist.body",
    { category: "openTemplate", requiredPlaceholders: ["{construct_name}"] },
  ],
  ["clinical_warning.scientist.proceed_button", "text"],
  ["clinical_warning.scientist.cancel_button", "text"],
  ["clinical_warning.scientist.placeholders", "placeholderList"],
  [
    "clinical_warning.business.redirect_message",
    {
      category: "openTemplate",
      requiredPlaceholders: ["{construct_name}", "{alternative_construct}"],
    },
  ],
  ["clinical_warning.business.accept_button", "text"],
  ["clinical_warning.business.revise_button", "text"],
  ["clinical_warning.business.placeholders", "placeholderList"],
  ["validity_ladder.draft", "text"],
  ["validity_ladder.content_screening", "text"],
  ["validity_ladder.structural_screening", "text"],
  ["validity_ladder.technical_rehearsal", "text"],
  ["validity_ladder.human_data", "text"],
  ["validity_ladder.norms", "text"],
  ["validity_ladder.human_gate", "text"],
  ["validity_ladder.heading", "openText"],
  ["validity_ladder.max_rung_note", "openText"],
  [
    "badge.rung_template",
    { category: "template", requiredPlaceholders: ["{rung}", "{label}"] },
  ],
  ["screening_draft_disclaimer", "text"],
  ["labels.llm_content_screening", "text"],
  ["labels.structural_screening", "text"],
  ["labels.simulation", "text"],
  ["statements.llm_judges", "text"],
  ["statements.structural_screening", "text"],
  ["result_phrasing.allowed", "textList"],
  ["business_disclaimer", "text"],
  ["measure.heading", "text"],
  ["measure.role_scientist", "text"],
  ["measure.role_business", "text"],
  ["measure.generate_button", "text"],
  ["measure.validation_empty", "text"],
  ["measure.restored_notice", "text"],
  ["measure.tagline", "openText"],
  ["measure.role_desc_scientist", "openText"],
  ["measure.role_desc_business", "openText"],
  ["measure.eyebrow", "text"],
  ["measure.committee_note", "text"],
  ["site.brand", "text"],
  ["site.theme_toggle", "text"],
  ["site.footer_license", "text"],
  ["site.footer_source", "text"],
  ["site.not_found_heading", "text"],
  ["site.not_found_link", "text"],
  ["auth.email_label", "text"],
  ["auth.password_label", "text"],
  ["auth.sign_in_button", "text"],
  ["auth.sign_up_button", "text"],
  ["auth.sign_out_button", "text"],
  ["auth.error_generic", "text"],
  ["auth.sign_up_error", "text"],
  ["auth.to_sign_up_link", "text"],
  ["auth.to_sign_in_link", "text"],
  ["catalog.heading", "openText"],
  ["catalog.external_label", "text"],
  ["catalog.empty", "text"],
  ["catalog.error", "text"],
  [
    "catalog.response_count_template",
    { category: "template", requiredPlaceholders: ["{count}", "{target}"] },
  ],
  ["catalog.search_label", "openText"],
  ["catalog.search_placeholder", "openText"],
  ["catalog.search_button", "openText"],
  ["catalog.search_empty", "openText"],
  ["catalog.citation_label", "openText"],
  ["catalog.doi_label", "openText"],
  ["catalog.license_label", "openText"],
  ["catalog.citation_expand", "text"],
  ["catalog.take_button", "text"],
  ["catalog.license_status.open", "openText"],
  ["catalog.license_status.closed", "openText"],
  ["catalog.license_status.unknown", "openText"],
  ["respondent.unavailable", "text"],
  [
    "respondent.progress_template",
    { category: "template", requiredPlaceholders: ["{current}", "{total}"] },
  ],
  ["respondent.next_button", "text"],
  ["respondent.back_button", "text"],
  ["respondent.submit_button", "text"],
  ["respondent.submit_error", "text"],
  ["respondent.result_disclaimer", "text"],
  ["respondent.thank_you", "text"],
  ["respondent.saved_error", "text"],
  [
    "respondent.norms_progress_template",
    { category: "template", requiredPlaceholders: ["{count}", "{target}"] },
  ],
  ["respondent.share_label", "text"],
  ["respondent.share_confirm", "text"],
  [
    "respondent.intro_template",
    {
      category: "openTemplate",
      requiredPlaceholders: ["{scale_name}", "{item_count}"],
    },
  ],
  ["respondent.decline_catalog_link", "text"],
  ["feedback.tier1", "text"],
  [
    "feedback.tier2",
    { category: "template", requiredPlaceholders: ["{count}"] },
  ],
  [
    "feedback.tier3",
    { category: "template", requiredPlaceholders: ["{count}"] },
  ],
  ["dashboard.status_draft", "text"],
  ["dashboard.status_published", "text"],
  ["dashboard.status_archived", "text"],
  ["dashboard.empty", "text"],
  ["dashboard.not_found", "text"],
  ["dashboard.scales_heading", "text"],
  ["dashboard.runs_heading", "text"],
  ["dashboard.runs_empty", "text"],
  [
    "dashboard.run_created_template",
    { category: "template", requiredPlaceholders: ["{date}"] },
  ],
  ["share.needs_published", "text"],
  ["share.create_button", "text"],
  ["share.create_error", "text"],
  ["share.label_active", "text"],
  ["share.label_inactive", "text"],
  ["share.label_use_count", "text"],
  ["share.label_expires", "text"],
  ["share.label_max_uses", "text"],
  ["share.label_not_set", "text"],
  ["scale.dimensions_heading", "text"],
  ["scale.items_heading", "text"],
  ["scale.response_count_label", "text"],
  ["scale.data_policy_research", "text"],
  ["scale.data_policy_private", "text"],
  ["scale.results_hidden", "text"],
  ["scale.results_shown", "text"],
  [
    "errors.config_null",
    { category: "template", requiredPlaceholders: ["{key}"] },
  ],
  [
    "errors.config_invalid",
    { category: "template", requiredPlaceholders: ["{key}", "{reason}"] },
  ],
  [
    "errors.page_config",
    { category: "template", requiredPlaceholders: ["{key}"] },
  ],
  [
    "pipeline_run.start_refused_active_limit",
    { category: "template", requiredPlaceholders: ["{limit}"] },
  ],
  [
    "pipeline_run.start_refused_too_long",
    { category: "template", requiredPlaceholders: ["{limit}"] },
  ],
  ["pipeline_run.start_error", "text"],
  ["pipeline_run.cancel_confirmed", "text"],
  ["pipeline_run.cancel_refused", "text"],
  ["pipeline_run.answer_refused_invalid_option", "text"],
  ["pipeline_run.answer_refused_not_awaiting", "text"],
  [
    "pipeline_run.answer_refused_too_long",
    { category: "openTemplate", requiredPlaceholders: ["{limit}"] },
  ],
  ["pipeline_run.answer_error", "text"],
  ["pipeline_run.failed_generic", "text"],
  ["pipeline_run.failed_stale", "text"],
  ["pipeline_run.failed_interview_incomplete", "openText"],
  ["pipeline_run.failed_literature_incomplete", "openText"],
  [
    "pipeline_run.failed_attempts",
    { category: "template", requiredPlaceholders: ["{stage}"] },
  ],
  [
    "pipeline_run.failed_config",
    { category: "template", requiredPlaceholders: ["{key}"] },
  ],
  ["pipeline_run.status_queued", "text"],
  ["pipeline_run.status_running", "text"],
  ["pipeline_run.status_awaiting_input", "text"],
  ["pipeline_run.status_succeeded", "text"],
  ["pipeline_run.status_failed", "text"],
  ["pipeline_run.status_cancelled", "text"],
  ["pipeline_run.stub_question", "text"],
  ["pipeline_run.stub_question_option_continue", "text"],
  ["pipeline_run.stub_run_notice", "openText"],
  ["pipeline_run.partial_stub_notice", "openText"],
  ["pipeline_run.early_end_existing_scale", "openText"],
  ["pipeline_run.failed_pool_too_large", "openText"],
  ["pipeline_run.failed_language_flag_invalid", "openText"],
  ["pipeline_run.failed_report_no_items", "openText"],
  ["interview.revise_request_question", "openText"],
  [
    "literature.existing_scale_question",
    { category: "openTemplate", requiredPlaceholders: ["{scale_list}"] },
  ],
  ["literature.license_status.unknown", "openText"],
  ["literature.doi_unverified_label", "openText"],
  ["literature.option_use_existing_scale", "openText"],
  ["literature.option_build_new_scale", "openText"],
  ["literature.doi_verified_label", "openText"],
  ["literature.doi_missing_label", "openText"],
  [
    "literature.scale_list_item_template",
    {
      category: "openTemplate",
      requiredPlaceholders: [
        "{scale_name}",
        "{citation}",
        "{doi}",
        "{doi_status}",
        "{license_status}",
      ],
    },
  ],
  [
    "pool.coverage_question",
    {
      category: "openTemplate",
      requiredPlaceholders: ["{dimension_name}", "{active_count}", "{minimum}"],
    },
  ],
  [
    "pool.merge_question",
    { category: "openTemplate", requiredPlaceholders: ["{dimension_name}"] },
  ],
  [
    "pool.committee_rationale",
    {
      category: "openTemplate",
      requiredPlaceholders: [
        "{dimension_name}",
        "{active_count}",
        "{minimum}",
        "{choice}",
      ],
    },
  ],
  ["pool.option_rewrite", "openText"],
  ["pool.option_merge", "openText"],
  ["pool.option_drop", "openText"],
  ["pool.option_continue", "openText"],
  ["language_flags.double_barreled", "openText"],
  ["language_flags.negation_multiple", "openText"],
  ["language_flags.ambiguous_reference", "openText"],
  ["language_flags.jargon", "openText"],
  ["language_flags.identity_bias", "openText"],
  ["language_flags.format_mismatch", "openText"],
  ["language_flags.negation_single", "openText"],
  ["language_flags.direction", "openText"],
  ["language_flags.absolute_term", "openText"],
  ["language_flags.endorsement_extreme", "openText"],
  ["language_flags.colloquial_or_dated", "openText"],
  ["language_flags.wordy", "openText"],
  ["language_flags.reading_load", "openText"],
  ["language_flags.time_frame", "openText"],
  ["language_flags.negative_affect_term", "openText"],
  ["language_flags.evaluative_loading", "openText"],
  ["language_flags.affect_without_object", "openText"],
  ["language_flags.hypothetical", "openText"],
  ["language_flags.indicator_fit", "openText"],
  ["language_flags.surface_redundancy", "openText"],
  ["language_flags.direction_mixed", "openText"],
  ["language_flags.published_item_similarity", "openText"],
  ["content_panel.relevance_question", "openText"],
  ["content_panel.distinctiveness_question", "openText"],
  ["simulation.band_low", "openText"],
  ["simulation.band_mid", "openText"],
  ["simulation.band_high", "openText"],
  ["report.heading", "openText"],
  ["report.nav_draft", "openText"],
  ["report.nav_dropped", "openText"],
  ["report.nav_evidence", "openText"],
  ["report.nav_log", "openText"],
  ["report.nav_edits", "openText"],
  ["report.section_framework", "openText"],
  ["report.section_existing_scales", "openText"],
  ["report.section_theory", "openText"],
  ["report.section_items", "openText"],
  ["report.section_reserve", "openText"],
  ["report.section_dropped", "openText"],
  ["report.section_panel", "openText"],
  ["report.section_structural", "openText"],
  ["report.section_rehearsal", "openText"],
  ["report.section_decisions", "openText"],
  ["report.section_questions", "openText"],
  ["report.section_models", "openText"],
  ["report.section_config", "openText"],
  ["report.section_edits", "openText"],
  ["report.label_ai_written", "openText"],
  ["report.print_button", "openText"],
  ["report.export_link", "openText"],
  ["report.unavailable", "openText"],
  ["report.back_to_run", "openText"],
  ["report.not_computed", "openText"],
  ["report.scale_note_label", "openText"],
  ["report.followed_brief_label", "openText"],
  ["report.framework_revised_note", "openText"],
  ["report.no_existing_scales", "openText"],
  ["report.no_dropped_items", "openText"],
  ["report.rehearsal_skipped", "openText"],
  ["report.no_edits", "openText"],
  ["report.empty_search_note", "openText"],
  ["report.table_item", "openText"],
  ["report.table_text", "openText"],
  ["report.table_dimension", "openText"],
  ["report.table_indicator", "openText"],
  ["report.table_feature", "openText"],
  ["report.table_context", "openText"],
  ["report.table_origin", "openText"],
  ["report.table_versions", "openText"],
  ["report.table_label", "openText"],
  ["report.table_stage", "openText"],
  ["report.table_reason", "openText"],
  ["report.table_metrics", "openText"],
  ["report.table_threshold", "openText"],
  ["report.table_config_hash", "openText"],
  ["report.table_i_cvi", "openText"],
  ["report.table_kappa_star", "openText"],
  ["report.table_n", "openText"],
  ["report.table_a", "openText"],
  ["report.table_uncertain", "openText"],
  ["report.table_verdict", "openText"],
  ["report.table_judge", "openText"],
  ["report.table_vendor", "openText"],
  ["report.table_model", "openText"],
  ["report.table_flag", "openText"],
  ["report.table_quote", "openText"],
  ["report.table_method", "openText"],
  ["report.table_score", "openText"],
  ["report.table_related", "openText"],
  ["report.table_prompt", "openText"],
  ["report.table_prompt_version", "openText"],
  ["report.table_temperature", "openText"],
  ["report.table_calls", "openText"],
  ["report.table_decision", "openText"],
  ["report.table_rationale", "openText"],
  ["report.table_question", "openText"],
  ["report.table_answer", "openText"],
  ["report.table_type", "openText"],
  ["report.table_previous", "openText"],
  ["report.table_new", "openText"],
  ["report.table_time", "openText"],
  ["report.table_loading", "openText"],
  ["report.table_planted", "openText"],
  ["report.table_estimated", "openText"],
  ["report.table_difference", "openText"],
  ["report.table_file", "openText"],
  ["report.table_hash", "openText"],
  ["report.scale_page_link", "text"],
  ["review.policy_confirm", "openText"],
  [
    "review.dimension_minimum_warning",
    {
      category: "openTemplate",
      requiredPlaceholders: ["{dimension}", "{count}", "{minimum}"],
    },
  ],
  ["review.tier_note", "openText"],
  ["review.heading", "openText"],
  ["review.edit_button", "openText"],
  ["review.save_button", "openText"],
  ["review.cancel_button", "openText"],
  ["review.delete_button", "openText"],
  ["review.delete_confirm", "openText"],
  ["review.edited_label", "openText"],
  ["review.added_label", "openText"],
  ["review.rename_label", "openText"],
  ["review.publish_heading", "openText"],
  ["review.publish_button", "openText"],
  ["review.report_link", "openText"],
  ["review.reserve_heading", "openText"],
  ["review.add_reserve_button", "openText"],
  ["review.error_save", "openText"],
  ["review.error_conflict", "openText"],
  ["review.error_edit_empty", "openText"],
  ["review.error_edit_too_long", "openText"],
  ["review.error_rename_empty", "openText"],
  ["review.error_rename_too_long", "openText"],
  ["review.error_publish_empty", "openText"],
  ["review.error_publish_dimension_empty", "openText"],
  ["review.error_publish_run_not_succeeded", "openText"],
  ["review.error_publish_not_confirmed", "openText"],
  ["review.error_reserve", "openText"],
  ["run_page.heading", "text"],
  ["run_page.stages_heading", "text"],
  ["run_page.current_step_label", "text"],
  ["run_page.attempt_status.not_started", "text"],
  ["run_page.attempt_status.running", "text"],
  ["run_page.attempt_status.succeeded", "text"],
  ["run_page.attempt_status.failed", "text"],
  ["run_page.attempt_status.asked", "text"],
  ["run_page.attempt_status.ended_early", "text"],
  ["run_page.attempt_status.looped_back", "text"],
  ["run_page.attempt_status.abandoned", "text"],
  ["run_page.attempt_status.cancelled", "text"],
  ["run_page.question_heading", "text"],
  ["run_page.answer_options_label", "text"],
  ["run_page.answer_text_label", "text"],
  ["run_page.answer_submit_button", "text"],
  ["run_page.answer_empty", "text"],
  ["run_page.answer_sent", "text"],
  ["run_page.cancel_button", "text"],
  ["run_page.cancel_confirm_prompt", "text"],
  ["run_page.cancel_confirm_yes", "text"],
  ["run_page.cancel_confirm_no", "text"],
  ["run_page.poll_error", "text"],
  ["run_page.not_found", "text"],
  ["run_page.report_link", "openText"],
  ["run_page.early_end_heading", "text"],
  [
    "run_page.early_end_stage_template",
    { category: "template", requiredPlaceholders: ["{stage}"] },
  ],
  [
    "run_page.failure_config_file_template",
    { category: "template", requiredPlaceholders: ["{file}"] },
  ],
  ["run_page.back_to_dashboard", "text"],
  ["run_page.answered_label", "text"],
  ["run_page.preparing_next_question", "text"],
  ["run_page.brief_heading", "text"],
  ["run_page.brief_construct_label", "text"],
  ["run_page.brief_construct_definition_label", "text"],
  ["run_page.brief_target_population_label", "text"],
  ["run_page.brief_intended_dimensions_label", "text"],
  ["run_page.brief_time_frame_label", "text"],
  ["run_page.brief_context_of_use_label", "text"],
  ["run_page.brief_classification_label", "text"],
  ["run_page.brief_classification_clinical", "text"],
  ["run_page.brief_classification_non_clinical", "text"],
  [
    "run_page.step_progress_template",
    { category: "openTemplate", requiredPlaceholders: ["{n}", "{total}"] },
  ],
  ["run_page.minutes_heading", "openText"],
  [
    "run_page.cancelled_stage_template",
    { category: "openTemplate", requiredPlaceholders: ["{stage}"] },
  ],
  [
    "run_page.steps_not_started_template",
    { category: "template", requiredPlaceholders: ["{n}"] },
  ],
  ["nav.dashboard_link", "text"],
  ["nav.new_run_link", "text"],
  ["stage_names.interviewer", "text"],
  ["stage_names.literature", "text"],
  ["stage_names.item_writer", "text"],
  ["stage_names.language_reviewer", "text"],
  ["stage_names.content_panel", "text"],
  ["stage_names.structural_screening", "text"],
  ["stage_names.simulation", "text"],
  ["stage_names.reporter", "text"],
  ["committee.members.interviewer.name", "openText"],
  ["committee.members.literature.name", "openText"],
  ["committee.members.item_writer.name", "openText"],
  ["committee.members.language_reviewer.name", "openText"],
  ["committee.members.content_panel.name", "openText"],
  ["committee.members.structural_screening.name", "openText"],
  ["committee.members.simulation.name", "openText"],
  ["committee.members.reporter.name", "openText"],
]);

/** Leaves of `pipeline-runtime.yaml`, in schema shape order (runtimeSchema). */
const RUNTIME_LEAVES = table([
  ["worker.poll_interval_seconds", "positiveNumber"],
  ["worker.heartbeat_interval_seconds", "positiveNumber"],
  ["worker.heartbeat_timeout_seconds", "positiveNumber"],
  ["worker.shutdown_grace_seconds", "positiveNumber"],
  ["stages.max_attempts", "positiveInt"],
  ["stages.attempt_timeout_seconds", "positiveNumber"],
  ["stages.literature_attempt_timeout_seconds", "positiveNumber"],
  ["stages.item_writer_attempt_timeout_seconds", "positiveNumber"],
  ["stages.language_reviewer_attempt_timeout_seconds", "positiveNumber"],
  ["stages.content_panel_attempt_timeout_seconds", "positiveNumber"],
  ["stages.structural_screening_attempt_timeout_seconds", "positiveNumber"],
  ["stages.simulation_attempt_timeout_seconds", "positiveNumber"],
  ["stages.retry_backoff_seconds", "positiveNumber"],
  ["r_service.request_timeout_seconds", "positiveNumber"],
  ["runs.max_active_per_creator", "positiveInt"],
  ["runs.max_request_chars", "positiveInt"],
  ["runs.max_answer_chars", "positiveInt"],
  ["decisions.max_concurrent", "positiveInt"],
  ["ui.poll_interval_seconds", "positiveNumber"],
  ["ui.catalog_search_max_chars", "positiveInt"],
  ["ui.report_decimals", "positiveInt"],
  ["review.max_item_chars", "positiveInt"],
  ["review.max_name_chars", "positiveInt"],
  ["literature_tools.openalex.timeout_seconds", "positiveNumber"],
  ["literature_tools.openalex.min_interval_seconds", "positiveNumber"],
  ["literature_tools.crossref.timeout_seconds", "positiveNumber"],
  ["literature_tools.crossref.min_interval_seconds", "positiveNumber"],
  ["literature_tools.semantic_scholar.timeout_seconds", "positiveNumber"],
  ["literature_tools.semantic_scholar.min_interval_seconds", "positiveNumber"],
  ["literature_tools.max_results_per_search", "positiveInt"],
]);

/** Leaf table per config file, in schema shape order. */
export const LEAF_TABLE: Readonly<Record<ConfigFileId, readonly LeafSpec[]>> =
  Object.freeze({
    procedure: PROCEDURE_LEAVES,
    model: MODEL_LEAVES,
    copy: COPY_LEAVES,
    runtime: RUNTIME_LEAVES,
  });

/** Every leaf path of a config file, in schema shape order. */
export function leafPathsOf(file: ConfigFileId): string[] {
  return LEAF_TABLE[file].map((s) => s.path);
}

/** The leaf spec for `path` in `file`; throws for a path not in the table. */
export function leafSpecOf(file: ConfigFileId, path: string): LeafSpec {
  const spec = LEAF_TABLE[file].find((s) => s.path === path);
  if (spec === undefined) {
    throw new Error(`No leaf '${path}' in the ${file} leaf table`);
  }
  return spec;
}

/** The field category of `path` in `file`. */
export function categoryOf(file: ConfigFileId, path: string): LeafCategory {
  return leafSpecOf(file, path).category;
}

/** Leaves of `file` whose category matches `predicate`. */
export function leavesWhere(
  file: ConfigFileId,
  predicate: (spec: LeafSpec) => boolean,
): LeafSpec[] {
  return LEAF_TABLE[file].filter(predicate);
}

// ---------------------------------------------------------------------------
// Primitive generators
// ---------------------------------------------------------------------------

/** Maps `-0` to `0`, so generated numbers round-trip through YAML unchanged. */
function noNegZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

const finiteDouble = (constraints: fc.DoubleConstraints = {}) =>
  fc
    .double({ ...constraints, noNaN: true, noDefaultInfinity: true })
    .map(noNegZero);

const MAX_INT = Number.MAX_SAFE_INTEGER;

/**
 * Non-empty strings, including strings YAML would read as another type if
 * left unquoted. `fc.string` in fast-check 4 yields ASCII graphemes.
 */
export const arbNonEmptyString: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: fc.string({ minLength: 1, maxLength: 20 }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      "yes",
      "no",
      "null",
      "~",
      "true",
      "false",
      "0",
      "1.5",
      ".inf",
      " leading space",
      "a: b",
      "# hash",
      "- dash",
      "mbr",
    ),
  },
);

/** A placeholder token matching `^\{[a-z_]+\}$`. */
export const arbPlaceholder: fc.Arbitrary<string> = fc
  .string({
    unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz_".split("")),
    minLength: 1,
    maxLength: 12,
  })
  .map((s) => `{${s}}`);

// ---------------------------------------------------------------------------
// Valid values per category
// ---------------------------------------------------------------------------

/** Valid finite numbers for a numeric category, with boundary values. */
export function arbValidNumber(
  category: NumericCategory,
): fc.Arbitrary<number> {
  switch (category) {
    case "unitInterval":
      return fc.oneof(
        fc.constantFrom(0, 1, 0.5, Number.MIN_VALUE),
        finiteDouble({ min: 0, max: 1 }),
      );
    case "unboundedNumber":
      return fc.oneof(
        fc.constantFrom(
          0,
          1,
          -1,
          0.5,
          -0.5,
          Number.MAX_VALUE,
          -Number.MAX_VALUE,
        ),
        fc.integer(),
        finiteDouble(),
      );
    case "positiveInt":
      return fc.oneof(
        fc.constantFrom(1, 2, MAX_INT),
        fc.integer({ min: 1, max: MAX_INT }),
      );
    case "positiveNumber":
      return fc.oneof(
        fc.constantFrom(Number.MIN_VALUE, 0.5, 1),
        finiteDouble({ min: Number.MIN_VALUE }),
      );
    case "seed":
      return fc.oneof(
        fc.constantFrom(0, 1, MAX_INT),
        fc.integer({ min: 0, max: MAX_INT }),
      );
    case "correlation":
      return fc.oneof(
        fc.constantFrom(-1, 0, 0.5, 1),
        finiteDouble({ min: -1, max: 1 }),
      );
    case "nonNegativeNumber":
      return fc.oneof(fc.constantFrom(0, 0.5, 1), finiteDouble({ min: 0 }));
  }
}

/** True when the schema accepts finite `n` for a numeric category (model for Property 7). */
export function acceptsNumber(category: NumericCategory, n: number): boolean {
  if (!Number.isFinite(n)) return false;
  switch (category) {
    case "unitInterval":
      return n >= 0 && n <= 1;
    case "unboundedNumber":
      return true;
    case "positiveInt":
      return n > 0 && Number.isInteger(n);
    case "positiveNumber":
      return n > 0;
    case "seed":
      return n >= 0 && Number.isInteger(n);
    case "correlation":
      return n >= -1 && n <= 1;
    case "nonNegativeNumber":
      return n >= 0;
  }
}

function arbJudge(mode: NullMode): fc.Arbitrary<Record<string, unknown>> {
  return arbSection(mode, [
    { key: "id", arb: arbNonEmptyString, nullable: false },
    { key: "vendor", arb: arbNonEmptyString, nullable: true },
    { key: "model", arb: arbNonEmptyString, nullable: true },
    {
      key: "temperature",
      arb: arbValidNumber("nonNegativeNumber"),
      nullable: true,
    },
    {
      key: "max_tokens",
      arb: arbValidNumber("positiveInt"),
      nullable: true,
    },
    {
      key: "timeout_seconds",
      arb: arbValidNumber("positiveNumber"),
      nullable: true,
    },
  ]);
}

/** Judge lists with unique ids and at least one entry; judge fields may be Null_Values. */
export function arbJudgeList(
  options: ConfigArbOptions = {},
): fc.Arbitrary<Record<string, unknown>[]> {
  return fc.uniqueArray(arbJudge(options.nulls ?? "mixed"), {
    minLength: 1,
    maxLength: 5,
    selector: (j) => j["id"],
  });
}

function arbTemplate(required: readonly string[]): fc.Arbitrary<string> {
  return fc
    .array(fc.string({ maxLength: 12 }), {
      minLength: required.length + 1,
      maxLength: required.length + 1,
    })
    .map((parts) =>
      parts.reduce((acc, part, i) => acc + part + (required[i] ?? ""), ""),
    );
}

/**
 * Valid non-null values for a leaf. `flagList` leaves are generated jointly
 * by the whole-config generator; alone, this returns a duplicate-free list.
 */
export function arbValidValue(
  spec: LeafSpec,
  options: ConfigArbOptions = {},
): fc.Arbitrary<unknown> {
  const c = spec.category;
  if (isNumericCategory(c)) return arbValidNumber(c);
  switch (c) {
    case "methodName":
    case "openText":
    case "text":
      return arbNonEmptyString;
    case "boolean":
      return fc.boolean();
    case "enumOf":
      return fc.constantFrom(...(spec.enumValues ?? []));
    case "enumList":
      return fc.uniqueArray(fc.constantFrom(...(spec.enumValues ?? [])), {
        minLength: 1,
        maxLength: (spec.enumValues ?? []).length,
      });
    case "optionList":
    case "textList":
      return fc.array(arbNonEmptyString, { minLength: 1, maxLength: 5 });
    case "nameList":
      return fc.oneof(
        fc.constant<string[]>([]),
        fc.array(arbNonEmptyString, { maxLength: 6 }),
      );
    case "flagList":
      return fc.uniqueArray(arbNonEmptyString, { maxLength: 8 });
    case "placeholderList":
      return fc.oneof(
        fc.constant<string[]>([]),
        fc.array(arbPlaceholder, { maxLength: 4 }),
      );
    case "template":
    case "openTemplate":
      return arbTemplate(spec.requiredPlaceholders ?? []);
    case "judgeList":
      return arbJudgeList(options);
    case "responseOptions":
      return fc.array(
        fc.record({ value: fc.integer(), label: arbNonEmptyString }),
        { minLength: 1, maxLength: 5 },
      );
  }
}

// ---------------------------------------------------------------------------
// Invalid values per category (for Properties 5 and 7)
// ---------------------------------------------------------------------------

/**
 * Finite numbers the category rejects, with boundary values, or `undefined`
 * when the category accepts every finite number (`unboundedNumber`).
 */
export function arbOutOfRange(
  category: NumericCategory,
): fc.Arbitrary<number> | undefined {
  const below = (max: number) =>
    // Filter the raw double: mapping -0 to 0 first would emit the boundary itself.
    fc
      .double({ max, maxExcluded: true, noNaN: true, noDefaultInfinity: true })
      .filter((n) => !Object.is(n, -0));
  const above = (min: number) => finiteDouble({ min, minExcluded: true });
  const nonIntegerAbove = (min: number) =>
    fc.oneof(
      fc.constantFrom(min + 0.5, min + 1.5),
      finiteDouble({ min, minExcluded: true }).filter(
        (n) => !Number.isInteger(n),
      ),
    );
  switch (category) {
    case "unitInterval":
      return fc.oneof(
        fc.constantFrom(-1, 1.5, -Number.MIN_VALUE),
        below(0),
        above(1),
      );
    case "unboundedNumber":
      return undefined;
    case "positiveInt":
      return fc.oneof(
        fc.constantFrom(0, -1, 0.5, 1.5),
        fc.integer({ max: 0 }).map(noNegZero),
        below(0),
        nonIntegerAbove(0),
      );
    case "positiveNumber":
      return fc.oneof(fc.constantFrom(0, -1, -Number.MIN_VALUE), below(0));
    case "seed":
      return fc.oneof(
        fc.constantFrom(-1, 0.5, 1.5),
        fc.integer({ max: -1 }),
        below(0),
        nonIntegerAbove(0),
      );
    case "correlation":
      return fc.oneof(fc.constantFrom(-1.5, 1.5, 2), below(-1), above(1));
    case "nonNegativeNumber":
      return fc.oneof(fc.constantFrom(-1, -0.5, -Number.MIN_VALUE), below(0));
  }
}

/** A non-null value of each JSON type (empty string excluded: it means unset). */
const wrongTypeCandidates: Record<
  "number" | "string" | "boolean" | "array" | "object",
  fc.Arbitrary<unknown>
> = {
  number: fc.oneof(fc.constantFrom(0, 1, -1, 0.5), fc.integer()),
  string: arbNonEmptyString,
  boolean: fc.constantFrom(true, false),
  array: fc.oneof(
    fc.constant([]),
    fc.array(fc.oneof(fc.integer(), fc.boolean()), {
      minLength: 1,
      maxLength: 3,
    }),
  ),
  object: fc.oneof(
    fc.constant({}),
    fc.dictionary(
      fc.string({ minLength: 1, maxLength: 8 }),
      fc.oneof(fc.integer(), fc.boolean()),
      { minKeys: 1, maxKeys: 3 },
    ),
  ),
};

/**
 * Non-null values whose JSON type differs from the leaf's base type
 * (string for a number, number for a string, object for a list, and so on).
 * Includes `false`, `0`, `[]` and `{}` as edge cases.
 */
export function arbWrongType(spec: LeafSpec): fc.Arbitrary<unknown> {
  const own: keyof typeof wrongTypeCandidates =
    spec.baseType === "number"
      ? "number"
      : spec.baseType === "string"
        ? "string"
        : spec.baseType === "boolean"
          ? "boolean"
          : "array";
  const others = (
    Object.keys(wrongTypeCandidates) as Array<keyof typeof wrongTypeCandidates>
  )
    .filter((k) => k !== own)
    .map((k) => wrongTypeCandidates[k]);
  return fc.oneof(...others);
}

// ---------------------------------------------------------------------------
// Null values and leaf slots
// ---------------------------------------------------------------------------

/** Marks a leaf whose key is omitted from the generated object. */
export const ABSENT: unique symbol = Symbol("absent");
export type Absent = typeof ABSENT;

/** The three Null_Value forms: `null`, absent and `""` (Requirement 10.7). */
export const arbNullValue: fc.Arbitrary<null | "" | Absent> = fc.constantFrom(
  null,
  "" as const,
  ABSENT,
);

/** How nullable leaves are generated. */
export type NullMode =
  | "mixed" // each nullable leaf: null, absent, "" or a valid value
  | "none"; // every nullable leaf holds a valid value

export interface ConfigArbOptions {
  readonly nulls?: NullMode;
}

function arbSlot(
  arb: fc.Arbitrary<unknown>,
  nullable: boolean,
  mode: NullMode,
): fc.Arbitrary<unknown> {
  if (!nullable || mode === "none") return arb;
  return fc.oneof(
    { weight: 1, arbitrary: arbNullValue },
    { weight: 3, arbitrary: arb },
  );
}

function arbSection(
  mode: NullMode,
  fields: ReadonlyArray<{
    key: string;
    arb: fc.Arbitrary<unknown>;
    nullable: boolean;
  }>,
): fc.Arbitrary<Record<string, unknown>> {
  return fc
    .tuple(...fields.map((f) => arbSlot(f.arb, f.nullable, mode)))
    .map((values) => {
      const out: Record<string, unknown> = {};
      fields.forEach((f, i) => {
        const v = values[i];
        if (v !== ABSENT) out[f.key] = v;
      });
      return out;
    });
}

/** A single slot for a leaf: a valid value or, for nullable leaves, a Null_Value. */
export function arbLeafSlot(
  spec: LeafSpec,
  options: ConfigArbOptions = {},
): fc.Arbitrary<unknown> {
  return arbSlot(
    arbValidValue(spec, options),
    spec.nullable,
    options.nulls ?? "mixed",
  );
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Value at a dotted path, or `ABSENT` when any segment is missing. */
export function getAtPath(obj: unknown, path: string): unknown {
  let current: unknown = obj;
  for (const segment of path.split(".")) {
    if (
      !isRecord(current) ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return ABSENT;
    }
    current = current[segment];
  }
  return current;
}

/**
 * Returns a deep copy of `obj` with `value` at `path`; `ABSENT` deletes the
 * key. Intermediate sections are created as needed.
 */
export function setAtPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const copy = structuredClone(obj);
  const segments = path.split(".");
  let current: Record<string, unknown> = copy;
  segments.slice(0, -1).forEach((segment) => {
    const next = current[segment];
    if (!isRecord(next)) current[segment] = {};
    current = current[segment] as Record<string, unknown>;
  });
  const last = segments[segments.length - 1] as string;
  if (value === ABSENT) delete current[last];
  else current[last] = value;
  return copy;
}

// ---------------------------------------------------------------------------
// Whole-config generators
// ---------------------------------------------------------------------------

/** Disjoint, duplicate-free defect and attribute flag lists (FR-LANG-2 refinement). */
export const arbLanguageReviewFlags: fc.Arbitrary<{
  defect_flags: string[];
  attribute_flags: string[];
}> = fc
  .uniqueArray(fc.tuple(arbNonEmptyString, fc.boolean()), {
    maxLength: 12,
    selector: ([flag]) => flag,
  })
  .map((pairs) => ({
    defect_flags: pairs.filter(([, d]) => d).map(([f]) => f),
    attribute_flags: pairs.filter(([, d]) => !d).map(([f]) => f),
  }));

/** Leaf paths generated jointly rather than leaf by leaf. */
const JOINT_PATHS: ReadonlySet<string> = new Set([
  "language_review.defect_flags",
  "language_review.attribute_flags",
]);

function arbConfigFromTable(
  leaves: readonly LeafSpec[],
  options: ConfigArbOptions,
): fc.Arbitrary<Record<string, unknown>> {
  const independent = leaves.filter((s) => !JOINT_PATHS.has(s.path));
  const hasFlags = leaves.some((s) => JOINT_PATHS.has(s.path));
  return fc
    .tuple(
      fc.tuple(...independent.map((s) => arbLeafSlot(s, options))),
      hasFlags
        ? arbLanguageReviewFlags.map((f) => f as typeof f | null)
        : fc.constant(null),
    )
    .map(([values, flags]) => {
      let out: Record<string, unknown> = {};
      // Create every section first, in shape order, so sections are never absent.
      for (const spec of leaves) {
        const parts = spec.path.split(".");
        for (let i = 1; i < parts.length; i++) {
          const section = parts.slice(0, i).join(".");
          if (getAtPath(out, section) === ABSENT)
            out = setAtPath(out, section, {});
        }
        if (spec.path === "language_review.defect_flags" && flags) {
          out = setAtPath(out, spec.path, flags.defect_flags);
        } else if (spec.path === "language_review.attribute_flags" && flags) {
          out = setAtPath(out, spec.path, flags.attribute_flags);
        } else {
          const v = values[independent.indexOf(spec)];
          if (v !== ABSENT) out = setAtPath(out, spec.path, v);
        }
      }
      return alignBandCuts(alignRelevantOptions(out));
    });
}

/**
 * structural-and-rehearsal FR-SIM-30: `band_cut_low` must be less than
 * `band_cut_high` when both are set. Swaps a reversed pair and separates an
 * equal pair, keeping both numbers finite.
 */
function alignBandCuts(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const low = getAtPath(config, "simulation.band_cut_low");
  const high = getAtPath(config, "simulation.band_cut_high");
  if (typeof low !== "number" || typeof high !== "number" || low < high) {
    return config;
  }
  let a = Math.min(low, high);
  let b = Math.max(low, high);
  if (a === b) {
    if (a > 0) a = a / 2;
    else if (a < 0) b = a / 2;
    else a = -1;
  }
  return setAtPath(
    setAtPath(config, "simulation.band_cut_low", a),
    "simulation.band_cut_high",
    b,
  );
}

/**
 * content-panel FR-PANEL-40: `relevant_options` must be a subset of
 * `relevance_options` when both are set. Keeps the generated list's options
 * that are allowed, or falls back to the first allowed option.
 */
function alignRelevantOptions(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const all = getAtPath(config, "content_panel.relevance_options");
  const relevant = getAtPath(config, "content_panel.relevant_options");
  if (!Array.isArray(all) || all.length === 0 || !Array.isArray(relevant)) {
    return config;
  }
  const kept = relevant.filter((o) => all.includes(o));
  return setAtPath(
    config,
    "content_panel.relevant_options",
    kept.length > 0 ? kept : [all[0]],
  );
}

/** Raw procedure configs that pass `procedureSchema`. */
export function arbProcedureConfig(
  options: ConfigArbOptions = {},
): fc.Arbitrary<Record<string, unknown>> {
  return arbConfigFromTable(LEAF_TABLE.procedure, options);
}

/** Raw model configs that pass `modelSchema`. */
export function arbModelConfig(
  options: ConfigArbOptions = {},
): fc.Arbitrary<Record<string, unknown>> {
  return arbConfigFromTable(LEAF_TABLE.model, options);
}

/** Raw copy configs that pass `copySchema`. */
export function arbCopyConfig(
  options: ConfigArbOptions = {},
): fc.Arbitrary<Record<string, unknown>> {
  return arbConfigFromTable(LEAF_TABLE.copy, options);
}

/** Raw config generator for `file`. */
export function arbConfigFor(
  file: ConfigFileId,
  options: ConfigArbOptions = {},
): fc.Arbitrary<Record<string, unknown>> {
  return arbConfigFromTable(LEAF_TABLE[file], options);
}

/** A file id together with a valid raw config for it. */
export function arbAnyConfig(
  options: ConfigArbOptions = {},
): fc.Arbitrary<{ file: ConfigFileId; config: Record<string, unknown> }> {
  return fc.oneof(
    ...(["procedure", "model", "copy", "runtime"] as const).map((file) =>
      arbConfigFor(file, options).map((config) => ({ file, config })),
    ),
  );
}
