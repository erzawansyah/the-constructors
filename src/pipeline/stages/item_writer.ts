/** Stub_Stage: item_writer. Calls no model and writes no scale data. */
import { literatureReportSchema } from "@/agents/literature/schemas";

import type { StageImplementation } from "../outcomes";
import { stubOutput, stubOutputSchema } from "./stub-common";

export const item_writerInputSchema = literatureReportSchema;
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
