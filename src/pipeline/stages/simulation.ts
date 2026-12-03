/**
 * Real stage: simulation. Stage adapter around the Simulation core
 * (structural-and-rehearsal design, "Stage adapter").
 *
 * Importing this module reads no config or file and creates no client: the
 * real dependencies are built on the first `run` and memoized.
 */
import { createSupabaseSimulationDeps } from "@/agents/simulation/real-deps";
import {
  createSimulationCore,
  SimulationFailure,
  type SimulationDeps,
  type SimulationOutcome,
  type SimulationStageContext,
} from "@/agents/simulation/rehearsal";
import { simulationOutputSchema as simulationOutputZod } from "@/agents/simulation/schemas";
import { structuralOutputSchema } from "@/agents/structural/schemas";

import type {
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";

export const simulationInputSchema = structuralOutputSchema;
export const simulationOutputSchema = simulationOutputZod;

// Compile-time check: the adapter's context and outcome fit the core's types.
const _contextFits = (c: StageContext): SimulationStageContext => c;
const _outcomeFits = (o: SimulationOutcome): StageOutcome => o;
void _contextFits;
void _outcomeFits;

export function createSimulationStage(
  getDeps: () => SimulationDeps,
): StageImplementation {
  return {
    name: "simulation",
    inputSchema: simulationInputSchema,
    outputSchema: simulationOutputSchema,
    modelKey: "persona_simulator",
    isStub: false,
    persistOutput: true,
    async run(ctx) {
      try {
        return await createSimulationCore(getDeps()).run(ctx);
      } catch (error) {
        if (error instanceof SimulationFailure) {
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

let memoizedDeps: SimulationDeps | null = null;

function lazyRealDeps(): SimulationDeps {
  if (memoizedDeps === null) {
    memoizedDeps = createSupabaseSimulationDeps();
  }
  return memoizedDeps;
}

export const simulationStage = createSimulationStage(lazyRealDeps);
