/**
 * Real stage: literature. Stage adapter around the Literature core
 * (literature-agent design, "Stage adapter").
 *
 * Importing this module reads no config or file, makes no network call and
 * creates no client: the real dependencies are built on the first `run` and
 * memoized.
 */
import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";
import {
  createLiteratureCore,
  LiteratureBoundFailure,
  type LiteratureDeps,
} from "@/agents/literature/literature";
import { createRealLiteratureDeps } from "@/agents/literature/real-deps";
import { literatureReportSchema } from "@/agents/literature/schemas";

import type { StageImplementation } from "../outcomes";

export const literatureInputSchema = interviewBriefSchema;
export const literatureOutputSchema = literatureReportSchema;

export function createLiteratureStage(
  getDeps: () => LiteratureDeps,
): StageImplementation {
  return {
    name: "literature",
    inputSchema: literatureInputSchema,
    outputSchema: literatureOutputSchema,
    modelKey: "literature",
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      const brief = literatureInputSchema.parse(ctx.input);
      const core = createLiteratureCore(getDeps());
      let result;
      try {
        result = await core.runAttempt({
          runId: ctx.runId,
          creatorRole: ctx.creatorRole,
          brief,
          answer: ctx.answer,
          stageResultId: ctx.stageResultId ?? null,
        });
      } catch (error) {
        if (error instanceof LiteratureBoundFailure) {
          // Loaded here: outcomes.ts imports registry.ts, which imports this module.
          const { NonRetryableStageFailure } = await import("../outcomes");
          throw new NonRetryableStageFailure({
            code: "literature_incomplete",
            copyKey: "pipeline_run.failed_literature_incomplete",
            details: { literature_bound_key: "literature.max_iterations" },
            message:
              "Literature research stopped before it was complete: the bound literature.max_iterations was reached without a report that passed validation.",
          });
        }
        throw error;
      }
      switch (result.kind) {
        case "ask":
          return {
            kind: "ask",
            question: result.question,
            options: [...result.options],
            purpose: result.purpose,
          };
        case "end_early":
          return {
            kind: "end_early",
            outcome: {
              code: "existing_scale",
              stage: "literature",
              basis: { ...result.basis },
            },
          };
        case "completed":
          return { kind: "completed", output: result.report };
      }
    },
  };
}

let memoizedDeps: LiteratureDeps | null = null;

function lazyRealDeps(): LiteratureDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createRealLiteratureDeps();
  }
  return memoizedDeps;
}

export const literatureStage = createLiteratureStage(lazyRealDeps);
