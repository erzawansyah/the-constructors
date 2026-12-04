/**
 * Reporter core (report-and-review task 7.2, FR-REP-02, FR-REP-03, FR-REP-05,
 * FR-REP-06, FR-REP-23). No model call, no network call, no config read, no
 * Supabase client at import time. Imports nothing from `src/pipeline/`; the
 * stage adapter maps `ReporterFailure` to `NonRetryableStageFailure`.
 *
 * Step order: parse input, load source, check the source, derive evidence and
 * tier, build report, build draft scale, attach once, build output.
 * Nothing is written before `attachScale`.
 */
import { simulationOutputSchema } from "../simulation/schemas";
import { buildRunReport } from "./build-report";
import { buildDraftScale } from "./build-scale";
import { ReporterFailure } from "./errors";
import {
  reporterOutputSchema,
  type DraftScale,
  type ReporterOutput,
} from "./schemas";
import type { ReportSource, SimulationInput } from "./source";
import { computeTier, deriveEvidence } from "./tier";

const STAGE = "reporter";

export interface ReporterDeps {
  loadSource(runId: string, input: SimulationInput): Promise<ReportSource>;
  /** Calls the attach RPC once; returns the scale id (the same id on a retry). */
  attachScale(runId: string, draft: DraftScale, tier: number): Promise<string>;
  clock: () => Date;
}

export interface ReporterStageContext {
  readonly runId: string;
  /** Parsed here with `simulationOutputSchema`. */
  readonly input: unknown;
}

export type ReporterOutcome = { kind: "completed"; output: ReporterOutput };

function sourceMissing(what: string): ReporterFailure {
  return new ReporterFailure({
    code: "report_source_missing",
    copyKey: "pipeline_run.failed_generic",
    details: { stage: STAGE, missing: what },
    message: `Reporter: ${what} is missing or does not parse`,
  });
}

export function createReporterCore(deps: ReporterDeps): {
  run(ctx: ReporterStageContext): Promise<ReporterOutcome>;
} {
  async function run(ctx: ReporterStageContext): Promise<ReporterOutcome> {
    const parsed = simulationOutputSchema.safeParse(ctx.input);
    if (!parsed.success) throw sourceMissing("input");

    const source = await deps.loadSource(ctx.runId, parsed.data);
    if (source.contentPanel === null) throw sourceMissing("content_panel output");
    if (source.structural === null) throw sourceMissing("structural_screening output");
    if (source.structural.output.selectedItemIds.length === 0) {
      throw new ReporterFailure({
        code: "report_no_items",
        copyKey: "pipeline_run.failed_report_no_items",
        details: { stage: STAGE },
        message: "Reporter: no item was selected",
      });
    }

    const { evidence } = deriveEvidence(source);
    const tier = computeTier(evidence);
    const report = buildRunReport(source, deps.clock().toISOString());
    const draft = buildDraftScale(report, source);
    const scaleId = await deps.attachScale(ctx.runId, draft, tier);

    const output = reporterOutputSchema.parse({
      report,
      scaleId,
      validityTier: tier,
    });
    return { kind: "completed", output };
  }
  return { run };
}
