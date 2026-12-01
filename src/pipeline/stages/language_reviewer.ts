/** Stub_Stage: language_reviewer. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const language_reviewerInputSchema = stubInputSchema("item_writer");
export const language_reviewerOutputSchema = stubOutputSchema("language_reviewer");

export const language_reviewerStage: StageImplementation = {
  name: "language_reviewer",
  inputSchema: language_reviewerInputSchema,
  outputSchema: language_reviewerOutputSchema,
  modelKey: "language_reviewer",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("language_reviewer") };
  },
};
