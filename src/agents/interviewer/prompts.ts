/**
 * Interviewer prompt stages, Fragment_Template parents and render helpers
 * (interviewer-agent design D7, "Prompt_Stages and templates"; Requirements
 * 3.3, 3.8, 3.9, 3.12).
 *
 * Code holds no prompt text. `renderPrompt` receives only config values
 * (the Completeness_Criterion), Checklist ids and Fragment_Template bodies,
 * never Creator text (that goes in the user turn, design D6).
 */

import {
  loadPrompt,
  PromptTemplateError,
  renderPrompt,
  type LoadPromptOptions,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompt-registry/registry";

import type { PromptStage } from "@/lib/config";

/** Prompt_Stage of each model call kind of the Interviewer. */
export const INTERVIEWER_PROMPT_STAGES = Object.freeze({
  interviewQuestion: "interviewer",
  known: "interviewer_known",
  clinical: "interviewer_clinical",
  nearby: "interviewer_nearby",
  brief: "interviewer_brief",
} as const satisfies Record<string, PromptStage>);

/** Role_Guidance Fragment_Template per Creator_Role. */
export const ROLE_GUIDANCE_STAGES = Object.freeze({
  scientist: "interviewer_guidance_scientist",
  business: "interviewer_guidance_business",
} as const satisfies Record<string, PromptStage>);

export type InterviewerRole = keyof typeof ROLE_GUIDANCE_STAGES;

/** Fragment_Template of the Clinical_Classification question. */
export const CLINICAL_QUESTION_STAGE = "interviewer_clinical_question" as const;

/** Fragment_Template stage mapped to its parent stage; versions must be equal. */
export const FRAGMENT_PARENTS: Readonly<Record<string, PromptStage>> = Object.freeze({
  interviewer_guidance_scientist: "interviewer",
  interviewer_guidance_business: "interviewer",
  interviewer_clinical_question: "interviewer_clinical",
});

/**
 * Loads every Fragment_Template and its parent and throws
 * `PromptTemplateError` naming the fragment stage when the versions differ.
 * Load errors of the registry propagate unchanged.
 */
export function checkFragmentVersions(options?: LoadPromptOptions): void {
  for (const [fragmentStage, parentStage] of Object.entries(FRAGMENT_PARENTS)) {
    const fragment = loadPrompt(fragmentStage, options);
    const parent = loadPrompt(parentStage, options);
    if (fragment.version !== parent.version) {
      throw new PromptTemplateError(
        `Fragment template '${fragmentStage}' has version '${fragment.version}', but its parent '${parentStage}' has version '${parent.version}'. They must be equal.`,
        { stage: fragmentStage, path: fragment.path },
      );
    }
  }
}

function fragmentText(template: PromptTemplate): string {
  return renderPrompt(template, {}).text.trim();
}

/** Loads a system prompt that has no placeholder. */
export function renderPlainPrompt(
  stage: Exclude<
    (typeof INTERVIEWER_PROMPT_STAGES)[keyof typeof INTERVIEWER_PROMPT_STAGES],
    "interviewer"
  >,
  options?: LoadPromptOptions,
): RenderedPrompt {
  return renderPrompt(loadPrompt(stage, options), {});
}

/**
 * System prompt of an Interview_Question call. The Role_Guidance fragment body
 * and the Completeness_Criterion (from config, verbatim) fill the placeholders.
 */
export function renderInterviewQuestionPrompt(
  input: {
    role: InterviewerRole;
    checklistItem: string;
    completenessCriterion: string;
  },
  options?: LoadPromptOptions,
): RenderedPrompt {
  const guidance = loadPrompt(ROLE_GUIDANCE_STAGES[input.role], options);
  return renderPrompt(loadPrompt(INTERVIEWER_PROMPT_STAGES.interviewQuestion, options), {
    role_guidance: fragmentText(guidance),
    checklist_item: input.checklistItem,
    completeness_criterion: input.completenessCriterion,
  });
}

/** The one-line Clinical_Classification question (rendered fragment body). */
export function renderClinicalQuestion(options?: LoadPromptOptions): RenderedPrompt {
  const rendered = renderPrompt(loadPrompt(CLINICAL_QUESTION_STAGE, options), {});
  return { ...rendered, text: rendered.text.trim() };
}
