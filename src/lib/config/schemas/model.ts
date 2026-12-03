/**
 * zod schema for `app-config/model-config.yaml` (design "Data Models",
 * Requirements 6.1 to 6.10, 8.1, 8.2, 8.4).
 *
 * Every section is a strict object, so an unknown key is rejected. Vendor,
 * model and generation fields accept a Null_Value (null, absent or "") until
 * the owner decides them; reading such a value through get() or getJudges()
 * throws ConfigError. Prompt versions are not psychometric values and are
 * required non-empty strings.
 *
 * The FR-PANEL-3 rule (at least two distinct judge vendors) is not checked
 * here: it applies only when the judges are read (models.ts, Requirement 6.12),
 * so a file with undecided judges still parses.
 */
import { z } from "zod";

import type { PromptStage } from "../prompt-stages";
import {
  methodName,
  nonNegativeNumber,
  positiveInt,
  positiveNumber,
} from "./fields";

const nonEmptyString = (): z.ZodString =>
  z.string().min(1, { error: "must be a non-empty string" });

/** Generation settings of one agent stage (design D12). */
const stageSchema = z.strictObject({
  vendor: methodName(),
  model: methodName(),
  temperature: nonNegativeNumber(),
  max_tokens: positiveInt(),
  timeout_seconds: positiveNumber(),
});

/** One content panel judge. `id` is required; the rest may be undecided. */
const judgeSchema = z.strictObject({
  id: nonEmptyString(),
  vendor: methodName(),
  model: methodName(),
  temperature: nonNegativeNumber(),
  max_tokens: positiveInt(),
  timeout_seconds: positiveNumber(),
});

/** Judge list: at least one entry, ids unique. */
const judgesSchema = z
  .array(judgeSchema)
  .min(1, { error: "must be a list with at least one judge" })
  .superRefine((judges, ctx) => {
    const seen = new Set<string>();
    judges.forEach((judge, index) => {
      if (seen.has(judge.id)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: `judge id '${judge.id}' is used more than once; ids must be unique`,
        });
      }
      seen.add(judge.id);
    });
  });

const contentPanelSchema = z.strictObject({
  judges: judgesSchema,
});

const stagesSchema = z.strictObject({
  interviewer: stageSchema,
  literature: stageSchema,
  item_writer: stageSchema,
  language_reviewer: stageSchema,
  content_panel: contentPanelSchema,
  persona_simulator: stageSchema,
  reporter: stageSchema,
});

const embeddingSchema = z.strictObject({
  provider: methodName(),
  model: methodName(),
  dimensions: positiveInt(),
  max_batch_size: positiveInt(),
});

// `satisfies` rejects a missing or extra stage, so the keys equal PROMPT_STAGES.
const promptVersionsShape = {
  interviewer: nonEmptyString(),
  interviewer_guidance_scientist: nonEmptyString(),
  interviewer_guidance_business: nonEmptyString(),
  interviewer_known: nonEmptyString(),
  interviewer_clinical: nonEmptyString(),
  interviewer_clinical_question: nonEmptyString(),
  interviewer_nearby: nonEmptyString(),
  interviewer_brief: nonEmptyString(),
  literature: nonEmptyString(),
  literature_tool_openalex_search: nonEmptyString(),
  literature_tool_crossref_lookup: nonEmptyString(),
  literature_tool_semantic_scholar_search: nonEmptyString(),
  literature_tool_semantic_scholar_paper: nonEmptyString(),
  literature_scale_match: nonEmptyString(),
  literature_key_decision: nonEmptyString(),
  literature_theory_question: nonEmptyString(),
  literature_guidance_scientist: nonEmptyString(),
  literature_guidance_business: nonEmptyString(),
  literature_committee_decision: nonEmptyString(),
  literature_framework_revision: nonEmptyString(),
  item_writer: nonEmptyString(),
  item_writer_examples: nonEmptyString(),
  item_writer_revision: nonEmptyString(),
  language_reviewer: nonEmptyString(),
  language_trigger: nonEmptyString(),
  language_flag_double_barreled: nonEmptyString(),
  language_flag_negation: nonEmptyString(),
  language_flag_ambiguous_reference: nonEmptyString(),
  language_flag_jargon: nonEmptyString(),
  language_flag_identity_bias: nonEmptyString(),
  language_flag_format_mismatch: nonEmptyString(),
  language_flag_direction: nonEmptyString(),
  language_flag_absolute_term: nonEmptyString(),
  language_flag_endorsement_extreme: nonEmptyString(),
  language_flag_colloquial_or_dated: nonEmptyString(),
  language_flag_wordy: nonEmptyString(),
  language_flag_reading_load: nonEmptyString(),
  language_flag_time_frame: nonEmptyString(),
  language_flag_negative_affect_term: nonEmptyString(),
  language_flag_evaluative_loading: nonEmptyString(),
  language_flag_affect_without_object: nonEmptyString(),
  language_flag_hypothetical: nonEmptyString(),
  language_flag_indicator_fit: nonEmptyString(),
  language_flag_surface_redundancy: nonEmptyString(),
  language_flag_direction_mixed: nonEmptyString(),
  content_panel_relevance: nonEmptyString(),
  content_panel_distinctiveness: nonEmptyString(),
  persona_simulator: nonEmptyString(),
  reporter: nonEmptyString(),
} satisfies Record<PromptStage, z.ZodString>;

const promptVersionsSchema = z.strictObject(promptVersionsShape);

export const modelSchema = z.strictObject({
  stages: stagesSchema,
  // Owner's bound on failed structured-output attempts per Agent call.
  structured_output_attempts: positiveInt(),
  embedding: embeddingSchema,
  prompt_versions: promptVersionsSchema,
});

export type ModelConfig = z.infer<typeof modelSchema>;
export type StageModelConfig = z.infer<typeof stageSchema>;
export type RawJudge = z.infer<typeof judgeSchema>;
export type EmbeddingConfig = z.infer<typeof embeddingSchema>;
export type PromptVersions = z.infer<typeof promptVersionsSchema>;
