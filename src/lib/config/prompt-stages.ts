/**
 * Pipeline stages that carry a prompt version in `model-config.yaml`
 * (`prompt_versions`, Requirement 6.10).
 *
 * Kept in its own module so that `schemas/model.ts` and `models.ts` can both
 * import it without an import cycle (models.ts imports the loader, and the
 * loader imports the schema). models.ts re-exports it.
 */
export const PROMPT_STAGES = Object.freeze([
  "interviewer",
  "interviewer_guidance_scientist",
  "interviewer_guidance_business",
  "interviewer_known",
  "interviewer_clinical",
  "interviewer_clinical_question",
  "interviewer_nearby",
  "interviewer_brief",
  "literature",
  "literature_tool_openalex_search",
  "literature_tool_crossref_lookup",
  "literature_tool_semantic_scholar_search",
  "literature_tool_semantic_scholar_paper",
  "literature_scale_match",
  "literature_key_decision",
  "literature_theory_question",
  "literature_guidance_scientist",
  "literature_guidance_business",
  "literature_committee_decision",
  "literature_framework_revision",
  "item_writer",
  "item_writer_examples",
  "item_writer_revision",
  "language_reviewer",
  "language_trigger",
  "language_flag_double_barreled",
  "language_flag_negation",
  "language_flag_ambiguous_reference",
  "language_flag_jargon",
  "language_flag_identity_bias",
  "language_flag_format_mismatch",
  "language_flag_direction",
  "language_flag_absolute_term",
  "language_flag_endorsement_extreme",
  "language_flag_colloquial_or_dated",
  "language_flag_wordy",
  "language_flag_reading_load",
  "language_flag_time_frame",
  "language_flag_negative_affect_term",
  "language_flag_evaluative_loading",
  "language_flag_affect_without_object",
  "language_flag_hypothetical",
  "language_flag_indicator_fit",
  "language_flag_surface_redundancy",
  "language_flag_direction_mixed",
  "content_panel_relevance",
  "content_panel_distinctiveness",
  "persona_simulator",
  "reporter",
] as const);

export type PromptStage = (typeof PROMPT_STAGES)[number];
