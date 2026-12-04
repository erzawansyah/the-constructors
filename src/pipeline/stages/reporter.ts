/**
 * Real stage: reporter. Stage adapter around the reporter core (report-and-
 * review design "Reporter core"). The reporter makes no model call.
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import { createSupabaseReporterDeps } from "@/agents/reporter/real-deps";
import { ReporterFailure } from "@/agents/reporter/errors";
import {
  createReporterCore,
  type ReporterDeps,
} from "@/agents/reporter/reporter";
import { reporterOutputSchema as reporterOutputZod } from "@/agents/reporter/schemas";
import { simulationOutputSchema } from "@/agents/simulation/schemas";

import type { StageImplementation } from "../outcomes";

export const reporterInputSchema = simulationOutputSchema;
export const reporterOutputSchema = reporterOutputZod;

export function createReporterStage(
  getDeps: () => ReporterDeps,
): StageImplementation {
  return {
    name: "reporter",
    inputSchema: reporterInputSchema,
    outputSchema: reporterOutputSchema,
    modelKey: null,
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      try {
        return await createReporterCore(getDeps()).run(ctx);
      } catch (error) {
        if (error instanceof ReporterFailure) {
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

let memoizedDeps: ReporterDeps | null = null;

function lazyRealDeps(): ReporterDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseReporterDeps();
  }
  return memoizedDeps;
}

export const reporterStage = createReporterStage(lazyRealDeps);
