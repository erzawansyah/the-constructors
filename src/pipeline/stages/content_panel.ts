/**
 * Real stage: content_panel. Stage adapter around the Content_Panel core
 * (content-panel design, "Pipeline wiring").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import {
  createContentPanelCore,
  type ContentPanelDeps,
  type PanelOutcome,
  type PanelStageContext,
} from "@/agents/content-panel/panel";
import { createSupabaseContentPanelDeps } from "@/agents/content-panel/real-deps";
import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";

import type {
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";

export const content_panelInputSchema = languageReviewOutputSchema;
export const content_panelOutputSchema = contentPanelOutputSchema;

// Compile-time check: the adapter's context and outcome fit the core's structural types.
const _contextFits = (c: StageContext): PanelStageContext => c;
const _outcomeFits = (o: PanelOutcome): StageOutcome => o;
void _contextFits;
void _outcomeFits;

export function createContentPanelStage(
  getDeps: () => ContentPanelDeps,
): StageImplementation {
  return {
    name: "content_panel",
    inputSchema: content_panelInputSchema,
    outputSchema: content_panelOutputSchema,
    // content_panel has no StageKey (its models are the judges), so null.
    modelKey: null,
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      return createContentPanelCore(getDeps()).run(ctx);
    },
  };
}

let memoizedDeps: ContentPanelDeps | null = null;

function lazyRealDeps(): ContentPanelDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseContentPanelDeps();
  }
  return memoizedDeps;
}

export const content_panelStage = createContentPanelStage(lazyRealDeps);
