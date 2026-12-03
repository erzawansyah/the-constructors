/**
 * Language_Reviewer prompt loading and decision-input renderers (item-pool
 * design "Flag registry", "prompt of one decision"). Code holds no prompt
 * text: the system prompt, the trigger prompt and every Flag_Criterion come
 * from the Prompt_Registry; untrusted text goes into data blocks.
 */
import { PROMPT_STAGES, type LoadOptions, type PromptStage } from "@/lib/config";

import type { Criterion } from "../decision/criterion";
import type { LiteratureReport } from "../literature/schemas";
import { renderPoolBlock } from "../pool/data-block";
import {
  PromptTemplateError,
  renderPrompt,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompt-registry/registry";
import { criterionFor, type FlagSpec } from "./flags";

export interface LanguagePromptDeps {
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly config?: LoadOptions;
}

export interface LoadedCriterion {
  readonly spec: FlagSpec;
  readonly criterion: Criterion;
  /** Version of the `language_flag_<decision key>` template. */
  readonly version: string;
}

export type LanguagePrompts =
  | {
      readonly ok: true;
      readonly system: RenderedPrompt;
      readonly trigger: RenderedPrompt;
      readonly criteria: ReadonlyMap<string, LoadedCriterion>;
    }
  | { readonly ok: false; readonly decisionKey: string };

function promptStageOf(name: string): PromptStage | undefined {
  return PROMPT_STAGES.find((s) => s === name);
}

/**
 * Loads the system prompt, the trigger prompt and the Flag_Criterion of every
 * given spec. A missing or invalid flag template returns `{ ok: false }` with
 * the decision key (FR-LANG-1.3). A ConfigError (a null prompt version) and a
 * failure of the two shared prompts propagate.
 */
export function loadLanguagePrompts(
  deps: LanguagePromptDeps,
  specs: readonly FlagSpec[],
): LanguagePrompts {
  const system = renderPrompt(
    deps.loadPrompt("language_reviewer", deps.config),
    {},
  );
  const trigger = renderPrompt(
    deps.loadPrompt("language_trigger", deps.config),
    {},
  );
  const criteria = new Map<string, LoadedCriterion>();
  for (const spec of specs) {
    const stage = promptStageOf(`language_flag_${spec.decisionKey}`);
    if (stage === undefined) return { ok: false, decisionKey: spec.decisionKey };
    let rendered: RenderedPrompt;
    try {
      rendered = renderPrompt(deps.loadPrompt(stage, deps.config), {});
    } catch (error) {
      if (error instanceof PromptTemplateError) {
        return { ok: false, decisionKey: spec.decisionKey };
      }
      throw error;
    }
    criteria.set(spec.decisionKey, {
      spec,
      criterion: criterionFor(spec, rendered.text.trim()),
      version: rendered.version,
    });
  }
  return { ok: true, system, trigger, criteria };
}

/** The dimension and indicator an item belongs to, from the Literature_Report. */
export function locateIndicator(
  report: LiteratureReport,
  dimensionId: string,
  indicatorId: string,
): {
  id: string;
  description: string;
  dimensionId: string;
  dimensionName: string;
  dimensionDefinition: string;
} {
  const dimension = report.framework.dimensions.find((d) => d.id === dimensionId);
  const indicator = dimension?.indicators.find((i) => i.id === indicatorId);
  if (dimension === undefined || indicator === undefined) {
    throw new Error(
      `Indicator ${indicatorId} does not belong to dimension ${dimensionId} in the Literature_Report.`,
    );
  }
  return {
    id: indicator.id,
    description: indicator.description.text,
    dimensionId: dimension.id,
    dimensionName: dimension.name,
    dimensionDefinition: dimension.definition.text,
  };
}

export interface ItemDecisionInput {
  readonly spec: FlagSpec;
  readonly report: LiteratureReport;
  readonly item: {
    readonly itemId: string;
    readonly text: string;
    readonly dimensionId: string;
    readonly indicatorId: string;
  };
}

/**
 * User message of one item-level decision: the `item` block, plus the one
 * context block the Flag_Spec names (FR-LANG-1.6, D-IP12): `indicator`,
 * `time_frame`, `construct` (framework definition and the item's dimension)
 * or `population`. No other flag receives a context block.
 */
export function renderItemDecisionInput(input: ItemDecisionInput): string {
  const blocks = [
    renderPoolBlock("item", {
      itemId: input.item.itemId,
      text: input.item.text,
    }),
  ];
  if (input.spec.context === "indicator") {
    blocks.push(
      renderPoolBlock(
        "indicator",
        locateIndicator(
          input.report,
          input.item.dimensionId,
          input.item.indicatorId,
        ),
      ),
    );
  } else if (input.spec.context === "time_frame") {
    blocks.push(
      renderPoolBlock("time_frame", input.report.brief.checklist.time_frame),
    );
  } else if (input.spec.context === "construct") {
    const located = locateIndicator(
      input.report,
      input.item.dimensionId,
      input.item.indicatorId,
    );
    blocks.push(
      renderPoolBlock("construct", {
        definition: input.report.framework.definition.text,
        dimensionName: located.dimensionName,
        dimensionDefinition: located.dimensionDefinition,
      }),
    );
  } else if (input.spec.context === "population") {
    blocks.push(
      renderPoolBlock(
        "population",
        input.report.brief.checklist.target_population,
      ),
    );
  }
  return blocks.join("\n\n");
}

/**
 * User message of one dimension-level or scale-level decision: the `items`
 * block, plus a `construct` block with the framework definition only when the
 * Flag_Spec names it (`direction_mixed`, D-IP12).
 */
export function renderItemsDecisionInput(
  items: readonly { itemId: string; text: string }[],
  context?: { readonly spec: FlagSpec; readonly report: LiteratureReport },
): string {
  const blocks = [
    renderPoolBlock(
      "items",
      items.map((i) => ({ itemId: i.itemId, text: i.text })),
    ),
  ];
  if (context !== undefined && context.spec.context === "construct") {
    blocks.push(
      renderPoolBlock("construct", {
        definition: context.report.framework.definition.text,
      }),
    );
  }
  return blocks.join("\n\n");
}

/** User message of one trigger call: this item and this flag's criterion only (FR-LANG-3.4). */
export function renderTriggerInput(args: {
  readonly itemId: string;
  readonly text: string;
  readonly criterionText: string;
}): string {
  return [
    renderPoolBlock("item", { itemId: args.itemId, text: args.text }),
    renderPoolBlock("flag_criterion", { question: args.criterionText }),
  ].join("\n\n");
}
