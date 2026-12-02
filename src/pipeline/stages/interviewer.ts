/**
 * Real stage: interviewer. Stage adapter around the Interviewer core
 * (interviewer-agent design, "Stage adapter").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import { z } from "zod";

import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";
import {
  createInterviewer,
  type InterviewerDeps,
} from "@/agents/interviewer/interviewer";
import { createRealInterviewerDeps } from "@/agents/interviewer/real-deps";

import type { StageImplementation } from "../outcomes";

export const interviewerInputSchema = z.strictObject({
  requestText: z.string().min(1),
  creatorRole: z.enum(["scientist", "business"]),
});
export const interviewerOutputSchema = interviewBriefSchema;

export function createInterviewerStage(
  getDeps: () => InterviewerDeps,
): StageImplementation {
  return {
    name: "interviewer",
    inputSchema: interviewerInputSchema,
    outputSchema: interviewerOutputSchema,
    modelKey: "interviewer",
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      const input = interviewerInputSchema.parse(ctx.input);
      const interviewer = createInterviewer(getDeps());
      const result = await interviewer.runTurn({
        runId: ctx.runId,
        creatorRole: ctx.creatorRole,
        requestText: input.requestText,
        answer: ctx.answer,
        stageResultId: ctx.stageResultId ?? null,
      });
      switch (result.kind) {
        case "ask":
          return {
            kind: "ask",
            question: result.question,
            options: result.options === null ? null : [...result.options],
            purpose: result.purpose,
          };
        case "completed":
          return { kind: "completed", output: result.brief };
        case "bound_failure": {
          // Loaded here: outcomes.ts imports registry.ts, which imports this module.
          const { NonRetryableStageFailure } = await import("../outcomes");
          const ids = result.notKnown.join(",");
          throw new NonRetryableStageFailure({
            code: "interview_incomplete",
            copyKey: "pipeline_run.failed_interview_incomplete",
            details: { checklist_items_not_known: ids },
            message: `Interview stopped before it was complete: the bound interview.max_iterations was reached while these checklist items were not known: ${ids}.`,
          });
        }
      }
    },
  };
}

let memoizedDeps: InterviewerDeps | null = null;

function lazyRealDeps(): InterviewerDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createRealInterviewerDeps();
  }
  return memoizedDeps;
}

export const interviewerStage = createInterviewerStage(lazyRealDeps);
