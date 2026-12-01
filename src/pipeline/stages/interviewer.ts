/** Stub_Stage: interviewer. Asks once, then completes (Requirement 4.8). */
import { z } from "zod";

import { get } from "@/lib/config";

import type { StageImplementation } from "../outcomes";
import { stubOutput, stubOutputSchema } from "./stub-common";

export const interviewerInputSchema = z.strictObject({
  requestText: z.string().min(1),
  creatorRole: z.enum(["scientist", "business"]),
});
export const interviewerOutputSchema = stubOutputSchema("interviewer");

export const interviewerStage: StageImplementation = {
  name: "interviewer",
  inputSchema: interviewerInputSchema,
  outputSchema: interviewerOutputSchema,
  modelKey: "interviewer",
  isStub: true,
  async run(ctx) {
    if (ctx.answer === undefined) {
      return {
        kind: "ask",
        question: get("copy", "pipeline_run.stub_question"),
        options: [get("copy", "pipeline_run.stub_question_option_continue")],
      };
    }
    return { kind: "completed", output: stubOutput("interviewer") };
  },
};
