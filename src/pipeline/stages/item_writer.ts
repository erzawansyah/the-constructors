/** Stub_Stage: item_writer. Calls no model and writes no scale data. */
import type { StageImplementation } from "../outcomes";
import { stubInputSchema, stubOutput, stubOutputSchema } from "./stub-common";

export const item_writerInputSchema = stubInputSchema("literature");
export const item_writerOutputSchema = stubOutputSchema("item_writer");

export const item_writerStage: StageImplementation = {
  name: "item_writer",
  inputSchema: item_writerInputSchema,
  outputSchema: item_writerOutputSchema,
  modelKey: "item_writer",
  isStub: true,
  async run() {
    return { kind: "completed", output: stubOutput("item_writer") };
  },
};
