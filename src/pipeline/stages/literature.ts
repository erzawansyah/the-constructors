/** Stub_Stage: literature. Calls no model and writes no scale data. */
import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";

import type { StageImplementation } from "../outcomes";
import { stubOutput, stubOutputSchema } from "./stub-common";

export const literatureInputSchema = interviewBriefSchema;
export const literatureOutputSchema = stubOutputSchema("literature");

export const literatureStage: StageImplementation = {
  name: "literature",
  inputSchema: literatureInputSchema,
  outputSchema: literatureOutputSchema,
  modelKey: "literature",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("literature") };
  },
};
