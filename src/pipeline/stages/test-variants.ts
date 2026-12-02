/**
 * Test-only stub variants (Requirement 4.9). Imported only from `__tests__`.
 */
import { z } from "zod";

import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";
import type { InterviewBrief } from "@/agents/interviewer/brief-schema";
import { get } from "@/lib/config";

import type {
  EarlyEndOutcome,
  LoopReason,
  StageImplementation,
} from "../outcomes";

/** A copy of `base` that ends the run early. */
export function endEarlyVariant(
  base: StageImplementation,
  outcome: EarlyEndOutcome,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "end_early", outcome }) };
}

/** A copy of `base` that asks for a loop back with the given reason. */
export function loopBackVariant(
  base: StageImplementation,
  reason: LoopReason,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "loop_back", reason }) };
}

/** TEST ONLY Interview_Brief. Passes `interviewBriefSchema`; not a real interview result. */
export const TEST_ONLY_INTERVIEW_BRIEF: InterviewBrief = {
  requestText: "TEST ONLY request text",
  creatorRole: "scientist",
  constructName: "TEST ONLY construct",
  checklist: {
    construct_definition: "TEST ONLY construct definition",
    target_population: "TEST ONLY target population",
    intended_dimensions: "TEST ONLY intended dimensions",
    time_frame: "TEST ONLY time frame",
    context_of_use: "TEST ONLY context of use",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 1,
};

/**
 * The old one-question interviewer stub: asks once, then completes with
 * `TEST_ONLY_INTERVIEW_BRIEF`. Calls no model (Requirements 7.6, 11.6).
 */
export function stubInterviewerVariant(): StageImplementation {
  return {
    name: "interviewer",
    inputSchema: z.strictObject({
      requestText: z.string().min(1),
      creatorRole: z.enum(["scientist", "business"]),
    }),
    outputSchema: interviewBriefSchema,
    modelKey: "interviewer",
    isStub: true,
    persistOutput: true,
    async run(ctx) {
      if (ctx.answer === undefined) {
        return {
          kind: "ask",
          question: get("copy", "pipeline_run.stub_question"),
          options: [get("copy", "pipeline_run.stub_question_option_continue")],
        };
      }
      return { kind: "completed", output: TEST_ONLY_INTERVIEW_BRIEF };
    },
  };
}
