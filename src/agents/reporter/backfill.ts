/**
 * Backfill of a missing reporter output (reporter-output-not-persisted, task 3.6).
 *
 * Repairs a run that succeeded before `finish_run` stored the reporter output.
 * It reruns the reporter core, which makes no model call, on the stored output
 * of the last succeeded simulation attempt, and writes the result to
 * `metrics.output` of the succeeded reporter row.
 *
 * Known limit: the report is rebuilt from the data stored today. Its
 * `generatedAt` is the backfill time, and the tier is recomputed by the core.
 * `attach_run_scale` returns the existing scale on retry and does not change
 * it; the backfill never writes to the scale.
 *
 * All decision logic lives here. The CLI wrapper only wires and prints.
 */
import { simulationOutputSchema } from "../simulation/schemas";
import { ReporterFailure } from "./errors";
import type { ReporterOutcome, ReporterStageContext } from "./reporter";
import { reporterOutputSchema, type ReporterOutput } from "./schemas";

export interface BackfillRun {
  status: string;
  scaleId: string | null;
}

export interface BackfillReporterRow {
  id: string;
  metrics: unknown;
}

export interface BackfillDeps {
  loadRun(runId: string): Promise<BackfillRun | null>;
  /** The succeeded reporter `stage_results` row, or null. */
  loadReporterRow(runId: string): Promise<BackfillReporterRow | null>;
  /** `metrics.output` of the last succeeded simulation attempt, or null. */
  loadLastSimulationOutput(runId: string): Promise<unknown>;
  reporter: {
    run(ctx: ReporterStageContext): Promise<ReporterOutcome>;
  };
  /**
   * Merges `output` into `metrics` of the row with the service role, guarded by
   * `metrics->output is null`. Returns false when the guard stopped the write.
   */
  writeOutput(rowId: string, output: ReporterOutput): Promise<boolean>;
}

export type BackfillResult =
  | { kind: "refused"; reason: string }
  | {
      kind: "written";
      runId: string;
      reporterRowId: string;
      scaleId: string;
      validityTier: number;
      generatedAt: string;
      output: ReporterOutput;
    };

function refuse(reason: string): BackfillResult {
  return { kind: "refused", reason };
}

function hasOutput(metrics: unknown): boolean {
  if (typeof metrics !== "object" || metrics === null) return false;
  const value = (metrics as Record<string, unknown>).output;
  return value !== undefined && value !== null;
}

export async function backfillReporterOutput(
  deps: BackfillDeps,
  runId: string,
): Promise<BackfillResult> {
  const run = await deps.loadRun(runId);
  if (run === null) return refuse(`run ${runId} not found`);
  if (run.status !== "succeeded") {
    return refuse(`run status is ${run.status}; only a succeeded run is eligible`);
  }

  const row = await deps.loadReporterRow(runId);
  if (row === null) return refuse("no succeeded reporter row for this run");
  if (hasOutput(row.metrics)) {
    return refuse(`reporter row ${row.id} already has metrics.output`);
  }

  const rawSimulation = await deps.loadLastSimulationOutput(runId);
  if (rawSimulation === null || rawSimulation === undefined) {
    return refuse("no succeeded simulation output for this run");
  }
  const simulation = simulationOutputSchema.safeParse(rawSimulation);
  if (!simulation.success) {
    return refuse("the stored simulation output does not parse");
  }

  let output: ReporterOutput;
  try {
    const outcome = await deps.reporter.run({
      runId,
      input: simulation.data,
    });
    output = outcome.output;
  } catch (error) {
    if (error instanceof ReporterFailure) {
      return refuse(`reporter core failed: ${error.code}`);
    }
    throw error;
  }

  if (run.scaleId === null) {
    return refuse("the run has no attached scale");
  }
  if (output.scaleId !== run.scaleId) {
    return refuse(
      `attachScale returned ${output.scaleId}, not the run's scale ${run.scaleId}`,
    );
  }

  const checked = reporterOutputSchema.parse(output);

  const written = await deps.writeOutput(row.id, checked);
  if (!written) {
    return refuse(`reporter row ${row.id} was written by another process; nothing changed`);
  }

  return {
    kind: "written",
    runId,
    reporterRowId: row.id,
    scaleId: checked.scaleId,
    validityTier: checked.validityTier,
    generatedAt: checked.report.generatedAt,
    output: checked,
  };
}

/** Text for the CLI. States that the report was regenerated now. */
export function describeBackfillResult(result: BackfillResult): string {
  if (result.kind === "refused") return `Refused, nothing written: ${result.reason}`;
  const lines = [
    "Wrote the reporter output. The report was regenerated now from the stored simulation output.",
    `run id: ${result.runId}`,
    `reporter row id: ${result.reporterRowId}`,
    `scale id: ${result.scaleId}`,
    `tier: ${result.validityTier}`,
    `generatedAt: ${result.generatedAt}`,
  ];
  return lines.join("\n");
}
