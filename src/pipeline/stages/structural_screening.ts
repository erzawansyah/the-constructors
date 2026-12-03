/**
 * Real stage: structural_screening. Stage adapter around the Structural core
 * (structural-and-rehearsal design, "Stage adapter").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import { createSupabaseStructuralDeps } from "@/agents/structural/real-deps";
import {
  createStructuralCore,
  StructuralScreeningFailure,
  type StructuralDeps,
  type StructuralOutcome,
  type StructuralStageContext,
} from "@/agents/structural/screening";
import { structuralOutputSchema } from "@/agents/structural/schemas";

import type {
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";

export const structural_screeningInputSchema = contentPanelOutputSchema;
export const structural_screeningOutputSchema = structuralOutputSchema;

// Compile-time check: the adapter's context and outcome fit the core's structural types.
const _contextFits = (c: StageContext): StructuralStageContext => c;
const _outcomeFits = (o: StructuralOutcome): StageOutcome => o;
void _contextFits;
void _outcomeFits;

export function createStructuralScreeningStage(
  getDeps: () => StructuralDeps,
): StageImplementation {
  return {
    name: "structural_screening",
    inputSchema: structural_screeningInputSchema,
    outputSchema: structural_screeningOutputSchema,
    // No model of its own: embeddings and the R service are not stage models.
    modelKey: null,
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      try {
        return await createStructuralCore(getDeps()).run(ctx);
      } catch (error) {
        if (error instanceof StructuralScreeningFailure) {
          // Dynamic import: outcomes.ts imports the registry, which imports this module.
          const { NonRetryableStageFailure } = await import("../outcomes");
          throw new NonRetryableStageFailure({
            code: error.code,
            copyKey: error.copyKey,
            details: error.details,
            message: error.message,
          });
        }
        throw error;
      }
    },
  };
}

let memoizedDeps: StructuralDeps | null = null;

function lazyRealDeps(): StructuralDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseStructuralDeps();
  }
  return memoizedDeps;
}

export const structural_screeningStage =
  createStructuralScreeningStage(lazyRealDeps);
