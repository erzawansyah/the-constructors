/**
 * Real stage: item_writer. Stage adapter around the Item_Writer core
 * (item-pool design, "Stage adapters").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import {
  createItemWriter,
  type ItemWriterDeps,
} from "@/agents/item-writer/item-writer";
import { createSupabaseItemWriterDeps } from "@/agents/item-writer/real-deps";
import { itemWriterOutputSchema } from "@/agents/item-writer/schemas";
import { literatureReportSchema } from "@/agents/literature/schemas";

import type { StageImplementation } from "../outcomes";

export const item_writerInputSchema = literatureReportSchema;
export const item_writerOutputSchema = itemWriterOutputSchema;

export function createItemWriterStage(
  getDeps: () => ItemWriterDeps,
): StageImplementation {
  return {
    name: "item_writer",
    inputSchema: item_writerInputSchema,
    outputSchema: item_writerOutputSchema,
    modelKey: "item_writer",
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      const report = item_writerInputSchema.parse(ctx.input);
      const writer = createItemWriter(getDeps());
      const result = await writer.run({
        runId: ctx.runId,
        stageResultId: ctx.stageResultId ?? null,
        round: ctx.resumeState.loopRound,
        report,
        creatorRole: ctx.creatorRole,
      });
      if (result.kind === "completed") {
        return { kind: "completed", output: result.output };
      }
      // Loaded here: outcomes.ts imports registry.ts, which imports this module.
      const { NonRetryableStageFailure } = await import("../outcomes");
      throw new NonRetryableStageFailure({
        code: "pool_too_large",
        copyKey: "pipeline_run.failed_pool_too_large",
        details: { pool_size_key: "item_generation.max_pool_size" },
        message: `The item pool would hold ${result.poolSize} items, above item_generation.max_pool_size (${result.maxPoolSize}).`,
      });
    },
  };
}

let memoizedDeps: ItemWriterDeps | null = null;

function lazyRealDeps(): ItemWriterDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseItemWriterDeps();
  }
  return memoizedDeps;
}

export const item_writerStage = createItemWriterStage(lazyRealDeps);
