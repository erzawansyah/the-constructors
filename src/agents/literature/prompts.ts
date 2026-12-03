/**
 * Literature prompt stages, Fragment_Template parents and render helpers
 * (literature-agent design "Prompt_Stages and templates"; Requirements 3.3,
 * 3.11, 13.1).
 *
 * Code holds no prompt text. `renderPrompt` receives only Fragment_Template
 * bodies; tool results, the brief and Creator text never enter a system
 * prompt (they go in the user turn through `data-block.ts`).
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

import type { LITERATURE_TOOL_NAMES } from "./schemas";

type LiteratureToolName = (typeof LITERATURE_TOOL_NAMES)[number];

/** Prompt_Stage of each model call kind of the literature stage. */
export const LITERATURE_PROMPT_STAGES = Object.freeze({
  researchLoop: "literature",
  scaleMatch: "literature_scale_match",
  keyDecision: "literature_key_decision",
  theoryQuestion: "literature_theory_question",
  committeeDecision: "literature_committee_decision",
  frameworkRevision: "literature_framework_revision",
} as const satisfies Record<string, PromptStage>);

/** Fragment_Template (tool description) per research tool. Parent: `literature`. */
export const TOOL_DESCRIPTION_STAGES = Object.freeze({
  openalex_search_works: "literature_tool_openalex_search",
  crossref_lookup_doi: "literature_tool_crossref_lookup",
  semantic_scholar_search_papers: "literature_tool_semantic_scholar_search",
  semantic_scholar_get_paper: "literature_tool_semantic_scholar_paper",
} as const satisfies Record<LiteratureToolName, PromptStage>);

/** Role_Guidance Fragment_Template per Creator_Role. Parent: `literature_theory_question`. */
export const ROLE_GUIDANCE_STAGES = Object.freeze({
  scientist: "literature_guidance_scientist",
  business: "literature_guidance_business",
} as const satisfies Record<string, PromptStage>);

export type LiteratureRole = keyof typeof ROLE_GUIDANCE_STAGES;

/** Fragment_Template stage mapped to its parent stage; versions must be equal. */
export const FRAGMENT_PARENTS: Readonly<Record<string, PromptStage>> = Object.freeze({
  literature_tool_openalex_search: "literature",
  literature_tool_crossref_lookup: "literature",
  literature_tool_semantic_scholar_search: "literature",
  literature_tool_semantic_scholar_paper: "literature",
  literature_guidance_scientist: "literature_theory_question",
  literature_guidance_business: "literature_theory_question",
});

/** Every Prompt_Stage the literature stage loads before its first model call. */
export const ALL_LITERATURE_PROMPT_STAGES: readonly PromptStage[] = Object.freeze([
  ...Object.values(LITERATURE_PROMPT_STAGES),
  ...Object.values(TOOL_DESCRIPTION_STAGES),
  ...Object.values(ROLE_GUIDANCE_STAGES),
]);

/** The template loader and its options, injected so tests can supply temp templates. */
export interface LiteraturePromptDeps {
  loadPrompt(stage: PromptStage, options?: LoadPromptOptions): PromptTemplate;
  readonly options?: LoadPromptOptions;
}

/**
 * Throws `PromptTemplateError` naming the fragment stage when its version
 * differs from its parent's. Load errors of the registry propagate unchanged.
 */
export function checkFragmentVersions(
  options?: LoadPromptOptions,
  load: LiteraturePromptDeps["loadPrompt"] = loadPrompt,
): void {
  for (const [fragmentStage, parentStage] of Object.entries(FRAGMENT_PARENTS)) {
    const fragment = load(fragmentStage as PromptStage, options);
    const parent = load(parentStage, options);
    if (fragment.version !== parent.version) {
      throw new PromptTemplateError(
        `Fragment template '${fragmentStage}' has version '${fragment.version}', but its parent '${parentStage}' has version '${parent.version}'. They must be equal.`,
        { stage: fragmentStage, path: fragment.path },
      );
    }
  }
}

/**
 * Loads every template of the stage, then checks the fragment versions.
 * Returns the templates by stage. Any failure ends the attempt (design LD14).
 */
export function loadAllLiteraturePrompts(
  deps: LiteraturePromptDeps,
): ReadonlyMap<PromptStage, PromptTemplate> {
  const templates = new Map<PromptStage, PromptTemplate>();
  for (const stage of ALL_LITERATURE_PROMPT_STAGES) {
    templates.set(stage, deps.loadPrompt(stage, deps.options));
  }
  checkFragmentVersions(deps.options, deps.loadPrompt);
  return templates;
}

function fragmentText(template: PromptTemplate): string {
  return renderPrompt(template, {}).text.trim();
}

/** Renders a system prompt that has no placeholder. */
export function renderPlainPrompt(
  stage: Exclude<
    (typeof LITERATURE_PROMPT_STAGES)[keyof typeof LITERATURE_PROMPT_STAGES],
    "literature_theory_question"
  >,
  deps: LiteraturePromptDeps,
): RenderedPrompt {
  return renderPrompt(deps.loadPrompt(stage, deps.options), {});
}

/** System prompt of a Theory_Question call; the Role_Guidance body fills `role_guidance`. */
export function renderTheoryQuestionPrompt(
  role: LiteratureRole,
  deps: LiteraturePromptDeps,
): RenderedPrompt {
  const guidance = deps.loadPrompt(ROLE_GUIDANCE_STAGES[role], deps.options);
  return renderPrompt(
    deps.loadPrompt(LITERATURE_PROMPT_STAGES.theoryQuestion, deps.options),
    { role_guidance: fragmentText(guidance) },
  );
}

/** Model-facing tool descriptions: the rendered Fragment_Template body of each tool. */
export function renderToolDescriptions(
  deps: LiteraturePromptDeps,
): Readonly<Record<LiteratureToolName, string>> {
  const out = {} as Record<LiteratureToolName, string>;
  for (const [tool, stage] of Object.entries(TOOL_DESCRIPTION_STAGES)) {
    out[tool as LiteratureToolName] = fragmentText(deps.loadPrompt(stage, deps.options));
  }
  return Object.freeze(out);
}
