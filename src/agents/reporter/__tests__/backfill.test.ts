/**
 * Tests for src/agents/reporter/backfill.ts (reporter-output-not-persisted
 * task 3.6). Fixtures are TEST ONLY. No database, no model call.
 */
import { describe, expect, it } from "vitest";

import {
  backfillReporterOutput,
  describeBackfillResult,
  type BackfillDeps,
} from "../backfill";
import { ReporterFailure } from "../errors";
import { createReporterCore } from "../reporter";
import { reporterOutputSchema, type ReporterOutput } from "../schemas";
import {
  fakeAttacher,
  fullSource,
  TEST_GENERATED_AT,
  TEST_RUN_ID,
} from "./fixtures";

const ROW_ID = "44444444-4444-4444-8444-444444444444";

function setup(overrides: Partial<BackfillDeps> = {}, runScaleId?: string | null) {
  const source = fullSource();
  const attacher = fakeAttacher();
  const core = createReporterCore({
    loadSource: async () => source,
    attachScale: async (runId, draft, tier) => attacher.attach(runId, draft, tier),
    clock: () => new Date(TEST_GENERATED_AT),
  });
  // The scale already attached to the run (attach is idempotent per run).
  const existingScaleId = attacher.attach(TEST_RUN_ID, {} as never, 0);
  const writes: { rowId: string; output: ReporterOutput }[] = [];
  const deps: BackfillDeps = {
    loadRun: async () => ({
      status: "succeeded",
      scaleId: runScaleId === undefined ? await existingScaleId : runScaleId,
    }),
    loadReporterRow: async () => ({ id: ROW_ID, metrics: null }),
    loadLastSimulationOutput: async () => source.input,
    reporter: core,
    writeOutput: async (rowId, output) => {
      writes.push({ rowId, output });
      return true;
    },
    ...overrides,
  };
  return { deps, writes };
}

async function expectRefused(deps: BackfillDeps, writes: unknown[], text: string) {
  const result = await backfillReporterOutput(deps, TEST_RUN_ID);
  expect(result.kind).toBe("refused");
  if (result.kind === "refused") expect(result.reason).toContain(text);
  expect(writes).toHaveLength(0);
}

describe("backfillReporterOutput refusals", () => {
  it("run not found", async () => {
    const { deps, writes } = setup({ loadRun: async () => null });
    await expectRefused(deps, writes, "not found");
  });

  it.each(["failed", "cancelled", "running"])("run status %s", async (status) => {
    const { deps, writes } = setup({
      loadRun: async () => ({ status, scaleId: null }),
    });
    await expectRefused(deps, writes, status);
  });

  it("no succeeded reporter row", async () => {
    const { deps, writes } = setup({ loadReporterRow: async () => null });
    await expectRefused(deps, writes, "no succeeded reporter row");
  });

  it("reporter row already has metrics.output", async () => {
    const { deps, writes } = setup({
      loadReporterRow: async () => ({ id: ROW_ID, metrics: { output: { a: 1 } } }),
    });
    await expectRefused(deps, writes, "already has metrics.output");
  });

  it("no simulation output", async () => {
    const { deps, writes } = setup({ loadLastSimulationOutput: async () => null });
    await expectRefused(deps, writes, "no succeeded simulation output");
  });

  it("unparsable simulation output", async () => {
    const { deps, writes } = setup({
      loadLastSimulationOutput: async () => ({ junk: true }),
    });
    await expectRefused(deps, writes, "does not parse");
  });

  it("attachScale returns a different scale id", async () => {
    const { deps, writes } = setup(
      {},
      "55555555-5555-4555-8555-555555555555",
    );
    await expectRefused(deps, writes, "not the run's scale");
  });

  it("run scaleId is null", async () => {
    const { deps, writes } = setup({}, null);
    await expectRefused(deps, writes, "no attached scale");
  });

  it("core throws ReporterFailure", async () => {
    const { deps, writes } = setup({
      reporter: {
        run: async () => {
          throw new ReporterFailure({
            code: "report_source_missing",
            copyKey: "pipeline_run.failed_generic",
          });
        },
      },
    });
    await expectRefused(deps, writes, "report_source_missing");
  });

  it("the write guard stops a concurrent writer", async () => {
    const { deps, writes } = setup({ writeOutput: async () => false });
    await expectRefused(deps, writes, "another process");
  });
});

describe("backfillReporterOutput eligible run", () => {
  it("writes the core's output once and names the scale id", async () => {
    const { deps, writes } = setup();
    const result = await backfillReporterOutput(deps, TEST_RUN_ID);
    expect(result.kind).toBe("written");
    expect(writes).toHaveLength(1);
    expect(writes[0].rowId).toBe(ROW_ID);
    expect(reporterOutputSchema.safeParse(writes[0].output).success).toBe(true);
    if (result.kind === "written") {
      expect(result.scaleId).toBe(writes[0].output.scaleId);
      expect(result.generatedAt).toBe(TEST_GENERATED_AT);
      const text = describeBackfillResult(result);
      expect(text).toContain("regenerated now");
    }
  });

});
