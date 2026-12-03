/**
 * Item_Writer prompt loading and user-message renderers (item-pool design
 * "Item_Writer core"). Code holds no prompt text: system prompts come from
 * the Prompt_Registry, and every untrusted text goes into the user message
 * through `renderPoolBlock`.
 */
import type { LoadOptions, PromptStage } from "@/lib/config";

import type { LiteratureReport } from "../literature/schemas";
import { renderPoolBlock } from "../pool/data-block";
import type { ResponseFormat } from "../pool/schemas";
import {
  renderPrompt,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompt-registry/registry";

export interface ItemWriterPromptDeps {
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly config?: LoadOptions;
}

export interface ItemWriterPrompts {
  /** `item_writer` rules followed by the `item_writer_examples` body. Version of `item_writer`. */
  readonly generation: RenderedPrompt;
  readonly revision: RenderedPrompt;
}

/** Loads and renders the three templates. A missing or invalid template throws. */
export function loadItemWriterPrompts(
  deps: ItemWriterPromptDeps,
): ItemWriterPrompts {
  const rules = renderPrompt(deps.loadPrompt("item_writer", deps.config), {});
  const examples = renderPrompt(
    deps.loadPrompt("item_writer_examples", deps.config),
    {},
  );
  const revision = renderPrompt(
    deps.loadPrompt("item_writer_revision", deps.config),
    {},
  );
  return {
    generation: {
      stage: rules.stage,
      version: rules.version,
      text: `${rules.text.trimEnd()}\n\n${examples.text.trim()}\n`,
    },
    revision,
  };
}

export interface AdaptiveItem {
  readonly itemId: string;
  readonly text: string;
}

function constructContextBlock(report: LiteratureReport): string {
  return renderPoolBlock("construct_context", {
    definition: report.framework.definition.text,
    targetPopulation: report.brief.checklist.target_population,
    timeFrame: report.brief.checklist.time_frame,
    orbitingConstructs: report.orbitingConstructs.map((c) => ({
      name: c.name,
      definition: c.definition.text,
    })),
  });
}

function responseFormatBlock(format: ResponseFormat): string {
  return renderPoolBlock("response_format", {
    options: format.options.map((o) => ({ value: o.value, label: o.label })),
  });
}

function adaptiveBlock(items: readonly AdaptiveItem[]): string {
  return renderPoolBlock(
    "adaptive_items",
    items.map((i) => ({ itemId: i.itemId, text: i.text })),
  );
}

export interface GenerationInput {
  readonly report: LiteratureReport;
  readonly dimension: { id: string; name: string; definition: string };
  readonly indicator: { id: string; description: string };
  readonly count: number;
  readonly responseFormat: ResponseFormat;
  readonly adaptive: readonly AdaptiveItem[];
}

/** User message of one generation call: four blocks. */
export function renderGenerationInput(input: GenerationInput): string {
  return [
    constructContextBlock(input.report),
    renderPoolBlock("target", {
      dimension: input.dimension,
      indicator: input.indicator,
      count: input.count,
    }),
    responseFormatBlock(input.responseFormat),
    adaptiveBlock(input.adaptive),
  ].join("\n\n");
}

export interface RevisionInput {
  readonly report: LiteratureReport;
  readonly item: {
    itemId: string;
    text: string;
    dimensionId: string;
    indicatorId: string;
    failed: readonly string[];
  };
  readonly responseFormat: ResponseFormat;
  readonly adaptive: readonly AdaptiveItem[];
}

/** User message of one revision call: four blocks, no judge text. */
export function renderRevisionInput(input: RevisionInput): string {
  return [
    constructContextBlock(input.report),
    renderPoolBlock("revision", input.item),
    responseFormatBlock(input.responseFormat),
    adaptiveBlock(input.adaptive),
  ].join("\n\n");
}
