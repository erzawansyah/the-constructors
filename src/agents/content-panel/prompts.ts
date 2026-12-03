/**
 * Content_Panel prompt stages and Judge input builders (content-panel design
 * "Prompt_Stages"). Code holds no prompt text: the templates live in
 * src/agents/prompts/ and the question text comes from copy-text.yaml.
 * Untrusted text reaches a prompt only through renderPanelBlock, as data.
 *
 * Blindness (FR-PANEL-11): neither builder takes a rating or another Judge's
 * answer. The distinctiveness builder takes the item text only, never the
 * item's dimension id or name (FR-PANEL-16, FR-PANEL-43).
 */
import type { PromptStage } from "@/lib/config";

import { renderPanelBlock } from "./data-block";
import type { ComparisonTarget } from "./targets";

export const RELEVANCE_PROMPT_STAGE = "content_panel_relevance" as const satisfies PromptStage;
export const DISTINCTIVENESS_PROMPT_STAGE =
  "content_panel_distinctiveness" as const satisfies PromptStage;

export interface PanelDefinition {
  readonly id: string;
  readonly definition: string;
}

/** User message of one relevance call: the item with its indicator and dimension. */
export function buildRelevanceInput(
  item: { readonly text: string },
  indicator: PanelDefinition,
  dimension: PanelDefinition,
): string {
  return renderPanelBlock("panel_item", {
    text: item.text,
    indicator: { id: indicator.id, definition: indicator.definition },
    dimension: { id: dimension.id, definition: dimension.definition },
  });
}

/** User message of one distinctiveness call: the item text and one target. */
export function buildDistinctivenessInput(
  item: { readonly text: string },
  target: Pick<ComparisonTarget, "id" | "name" | "definition">,
): string {
  return [
    renderPanelBlock("panel_item", { text: item.text }),
    renderPanelBlock("panel_target", {
      id: target.id,
      name: target.name,
      definition: target.definition,
    }),
  ].join("\n\n");
}
