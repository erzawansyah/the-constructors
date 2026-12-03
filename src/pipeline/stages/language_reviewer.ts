/**
 * Real stage: language_reviewer. Stage adapter around the Language_Reviewer
 * core (item-pool design, "Stage adapters").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import { itemWriterOutputSchema } from "@/agents/item-writer/schemas";
import { createSupabaseLanguageReviewerDeps } from "@/agents/language-reviewer/real-deps";
import {
  createLanguageReviewer,
  type LanguageReviewerDeps,
} from "@/agents/language-reviewer/reviewer";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";

import type { StageImplementation } from "../outcomes";

export const language_reviewerInputSchema = itemWriterOutputSchema;
export const language_reviewerOutputSchema = languageReviewOutputSchema;

export function createLanguageReviewerStage(
  getDeps: () => LanguageReviewerDeps,
): StageImplementation {
  return {
    name: "language_reviewer",
    inputSchema: language_reviewerInputSchema,
    outputSchema: language_reviewerOutputSchema,
    modelKey: "language_reviewer",
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      const input = language_reviewerInputSchema.parse(ctx.input);
      const reviewer = createLanguageReviewer(getDeps());
      const result = await reviewer.run({
        runId: ctx.runId,
        stageResultId: ctx.stageResultId ?? null,
        round: ctx.resumeState.loopRound,
        input,
      });
      if (result.kind === "completed") {
        return { kind: "completed", output: result.output };
      }
      // Loaded here: outcomes.ts imports registry.ts, which imports this module.
      const { NonRetryableStageFailure } = await import("../outcomes");
      throw new NonRetryableStageFailure({
        code: "language_flag_invalid",
        copyKey: "pipeline_run.failed_language_flag_invalid",
        details: { flag: result.flag, reason: result.reason },
        message: `The language review flag configuration is invalid: flag "${result.flag}" (${result.reason}).`,
      });
    },
  };
}

let memoizedDeps: LanguageReviewerDeps | null = null;

function lazyRealDeps(): LanguageReviewerDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseLanguageReviewerDeps();
  }
  return memoizedDeps;
}

export const language_reviewerStage = createLanguageReviewerStage(lazyRealDeps);
