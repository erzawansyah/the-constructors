/**
 * Tests for src/agents/reporter/reporter.ts (report-and-review task 7.2).
 * Fixtures are TEST ONLY. The clock is fixed.
 */
import { describe, expect, it } from "vitest";

import { ReporterFailure } from "../errors";
import { createReporterCore, type ReporterDeps } from "../reporter";
import { reporterOutputSchema } from "../schemas";
import type { ReportSource } from "../source";
import { computeTier, deriveEvidence } from "../tier";
import {
  emptySelectionSource,
  fakeAttacher,
  fullSource,
  skippedRehearsalSource,
  TEST_GENERATED_AT,
  TEST_RUN_ID,
} from "./fixtures";

function setup(source: ReportSource) {
  const calls: string[] = [];
  const attacher = fakeAttacher();
  const deps: ReporterDeps = {
    loadSource: async () => {
      calls.push("load");
      return source;
    },
    attachScale: async (runId, draft, tier) => {
      calls.push("attach");
      return attacher.attach(runId, draft, tier);
    },
    clock: () => {
      calls.push("clock");
      return new Date(TEST_GENERATED_AT);
    },
  };
  const core = createReporterCore(deps);
  return { core, calls, attacher, deps };
}

describe("createReporterCore", () => {
  it("loads, builds, attaches once, and returns a parsed output", async () => {
    const source = fullSource();
    const { core, calls, attacher } = setup(source);
    const out = await core.run({ runId: TEST_RUN_ID, input: source.input });
    expect(out.kind).toBe("completed");
    expect(calls).toEqual(["load", "clock", "attach"]);
    expect(attacher.calls).toHaveLength(1);
    expect(reporterOutputSchema.safeParse(out.output).success).toBe(true);
    expect(out.output.validityTier).toBe(computeTier(deriveEvidence(source).evidence));
    expect(out.output.validityTier).toBe(3);
  });

  it("a skipped rehearsal gives tier 2", async () => {
    const source = skippedRehearsalSource();
    const { core } = setup(source);
    const out = await core.run({ runId: TEST_RUN_ID, input: source.input });
    expect(out.output.validityTier).toBe(2);
  });

  it("a second run with the same attacher returns the same scale id", async () => {
    const source = fullSource();
    const { core } = setup(source);
    const a = await core.run({ runId: TEST_RUN_ID, input: source.input });
    const b = await core.run({ runId: TEST_RUN_ID, input: source.input });
    expect(b.output.scaleId).toBe(a.output.scaleId);
  });

  it("an unparsable input fails with report_source_missing and writes nothing", async () => {
    const { core, attacher } = setup(fullSource());
    await expect(core.run({ runId: TEST_RUN_ID, input: { nope: 1 } })).rejects.toMatchObject({
      code: "report_source_missing",
      copyKey: "pipeline_run.failed_generic",
    });
    expect(attacher.calls).toHaveLength(0);
  });

  it("a missing structural output fails with report_source_missing", async () => {
    const source = { ...fullSource(), structural: null };
    const { core, attacher } = setup(source);
    const error = await core.run({ runId: TEST_RUN_ID, input: source.input }).catch((e) => e);
    expect(error).toBeInstanceOf(ReporterFailure);
    expect(error.code).toBe("report_source_missing");
    expect(attacher.calls).toHaveLength(0);
  });

  it("an empty selection fails with report_no_items and writes nothing", async () => {
    const source = emptySelectionSource();
    const { core, attacher } = setup(source);
    await expect(
      core.run({ runId: TEST_RUN_ID, input: source.input }),
    ).rejects.toMatchObject({
      code: "report_no_items",
      copyKey: "pipeline_run.failed_report_no_items",
    });
    expect(attacher.calls).toHaveLength(0);
  });

  it("deps has exactly loadSource, attachScale and clock", () => {
    const { deps } = setup(fullSource());
    expect(Object.keys(deps).sort()).toEqual(["attachScale", "clock", "loadSource"]);
  });
});
