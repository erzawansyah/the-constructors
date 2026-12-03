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
  "language_reviewer",
  "content_panel_relevance",
  "content_panel_distinctiveness",
  "persona_simulator",
  "reporter",
] as const);

export type PromptStage = (typeof PROMPT_STAGES)[number];
