/**
 * Reporter integration test (report-and-review task 7.4, FR-REP-04, FR-REP-18,
 * FR-REP-58; bugfix spec reporter-output-not-persisted).
 *
 * Runs only under `npm run test:integration`, against the LOCAL Supabase stack.
 * It never runs under `npm test`. The owner runs it; an agent does not.
 *
 * Prerequisites (names only, no values):
 * - the local stack is running and `npx supabase db reset` has applied every
 *   migration, including `attach_run_scale` (20261204120000), the simulation
 *   idempotency migration (`sim_cfa_rehearsals.round`, 20261204130000) and
 *   `finish_run(p_output)` (20261204140000);
 * - environment variables NEXT_PUBLIC_SUPABASE_URL,
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY point at the
 *   local stack (the harness `local-stack.ts` refuses a non-local host);
 * - no seeded catalog row is needed. The test creates its own TEST ONLY user, run,
 *   stage attempts, pool entries, dropped row and rehearsal row, and removes
 *   the user, its runs and its scales in `afterAll`.
 *
 * It uses the real reporter core, the real loader, the real item-pool store, the
 * real `attach_run_scale` SQL, and the real `finish_run(p_output)` call the
 * orchestrator makes for the last stage. No model, no R service, no network.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fullSource } from "@/agents/reporter/__tests__/fixtures";
import { createSupabaseReporterDeps } from "@/agents/reporter/real-deps";
import { createReporterCore } from "@/agents/reporter/reporter";
import { reporterOutputSchema, type ReporterOutput } from "@/agents/reporter/schemas";

import { initialResumeState } from "../../resume-state";
import { createStageRunners } from "../../traceability";
import {
  createLocalServiceClient,
  createTestCreator,
  deleteTestCreator,
  type TestCreator,
} from "./local-stack";

describe("reporter against the local stack", () => {
  const admin = createLocalServiceClient();
  const source = fullSource();
  const workerId = `test-only-${randomUUID()}`;
  let creator: TestCreator;
  let runId: string;
  let reporterAttemptId: string;
  let first: ReporterOutput;

  const ok = <T>(result: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (result.error) throw new Error(`${what} failed: ${result.error.message}`);
    return result.data as T;
  };

  beforeAll(async () => {
    creator = await createTestCreator("report-run");

    // A running run claimed by this worker (the guard of the worker RPCs).
    const run = ok(
      await admin
        .from("pipeline_runs")
        .insert({ creator_id: creator.id, creator_role: "scientist", status: "running" })
        .select("id")
        .single(),
      "insert pipeline_runs",
    ) as { id: string };
    runId = run.id;
    ok(
      await admin
        .from("worker_state")
        .insert({ run_id: runId, worker_id: workerId, claimed_at: new Date().toISOString() })
        .select("run_id"),
      "insert worker_state",
    );

    const runners = createStageRunners(admin, runId, workerId);
    const resume = initialResumeState("TEST ONLY request", "scientist");

    // Succeeded attempts with their stored outputs, through the real RPCs.
    const storeAttempt = async (
      stage: "content_panel" | "structural_screening" | "simulation",
      output: unknown,
    ) => {
      const started = await runners.startAttempt({ stage, attempt: 1, loopRound: 0, isStub: false });
      if (started.result !== "applied") throw new Error(`start_attempt ${stage} lost the run`);
      const ended = await runners.endAttempt({
        attemptId: started.attemptId,
        status: "succeeded",
        errorMessage: null,
        resumeState: resume,
        loopReason: null,
        output,
      });
      expect(ended).toBe("applied");
    };
    await storeAttempt("content_panel", source.contentPanel?.output);
    await storeAttempt("structural_screening", source.structural?.output);
    await storeAttempt("simulation", source.input);

    // The item pool, the dropped row and the rehearsal row.
    ok(
      await admin.from("item_pool_entries").insert(
        source.pool.entries.map((entry) => ({
          run_id: runId,
          seq: entry.seq,
          kind: entry.kind,
          subject: entry.subject,
          payload: entry.payload,
        })),
      ),
      "insert item_pool_entries",
    );
    ok(
      await admin.from("dropped_items").insert(
        source.dropped.map((row) => ({
          run_id: runId,
          item_ref: row.item_ref,
          stage: row.stage,
          reason: row.reason,
          metric_values: row.metric_values,
          threshold_value: row.threshold_value,
          config_hash: row.config_hash,
        })),
      ),
      "insert dropped_items",
    );
    ok(
      await admin.from("sim_cfa_rehearsals").insert({
        run_id: runId,
        round: 0,
        label_text: source.rehearsal?.labelText ?? "TEST ONLY label",
        config_hash: "TEST ONLY hash",
        results: source.rehearsal?.results ?? null,
      }),
      "insert sim_cfa_rehearsals",
    );

    // The reporter attempt itself, ended later by finish_run(p_output).
    const started = await runners.startAttempt({ stage: "reporter", attempt: 1, loopRound: 0, isStub: false });
    if (started.result !== "applied") throw new Error("start_attempt reporter lost the run");
    reporterAttemptId = started.attemptId;
  });

  afterAll(async () => {
    if (creator) await deleteTestCreator(creator);
  });

  it("creates one draft scale through the real attach_run_scale", async () => {
    const core = createReporterCore(createSupabaseReporterDeps());
    const outcome = await core.run({ runId, input: source.input });
    first = outcome.output;
    expect(reporterOutputSchema.safeParse(first).success).toBe(true);
    expect(first.validityTier).toBe(3);

    const scales = ok(
      await admin
        .from("scales")
        .select("id,source_type,status,validity_tier,data_policy,hide_results,creator_id,creator_role,pipeline_run_id,name,items,dimensions")
        .eq("pipeline_run_id", runId),
      "select scales",
    ) as {
      id: string;
      source_type: string;
      status: string;
      validity_tier: number;
      data_policy: string | null;
      hide_results: boolean;
      creator_id: string;
      creator_role: string;
      name: string;
      items: { id: string; dimension: string; reverse_keyed: boolean }[];
      dimensions: { name: string }[];
    }[];
    expect(scales).toHaveLength(1);
    const scale = scales[0];
    expect(scale.id).toBe(first.scaleId);
    expect(scale).toMatchObject({
      source_type: "app_built",
      status: "draft",
      validity_tier: first.validityTier,
      data_policy: null,
      hide_results: false,
      creator_id: creator.id,
      creator_role: "scientist",
    });
    expect(scale.items.map((item) => item.id)).toEqual(["it-1", "it-2", "it-3"]);
    const names = scale.dimensions.map((d) => d.name);
    expect(scale.items.every((item) => names.includes(item.dimension))).toBe(true);
    expect(scale.items.every((item) => item.reverse_keyed === false)).toBe(true);

    const runRow = ok(
      await admin.from("pipeline_runs").select("scale_id").eq("id", runId).single(),
      "select pipeline_runs",
    ) as { scale_id: string | null };
    expect(runRow.scale_id).toBe(first.scaleId);
  });

  it("a second run of the core leaves one scale row and returns the same id", async () => {
    const core = createReporterCore(createSupabaseReporterDeps());
    const again = await core.run({ runId, input: source.input });
    expect(again.output.scaleId).toBe(first.scaleId);
    const count = await admin
      .from("scales")
      .select("id", { count: "exact", head: true })
      .eq("pipeline_run_id", runId)
      .eq("source_type", "app_built");
    expect(count.error).toBeNull();
    expect(count.count).toBe(1);
  });

  it("finish_run(p_output) stores the report with the terminal status, and the Creator reads it", async () => {
    const runners = createStageRunners(admin, runId, workerId);
    const finished = await runners.finishRun({
      attemptId: reporterAttemptId,
      attemptStatus: "succeeded",
      errorMessage: null,
      status: "succeeded",
      failureReason: null,
      earlyEndOutcome: null,
      output: first,
    });
    expect(finished).toBe("applied");

    const run = ok(
      await admin.from("pipeline_runs").select("status").eq("id", runId).single(),
      "select pipeline_runs",
    ) as { status: string };
    expect(run.status).toBe("succeeded");

    // The exact query of the report read model, through the Creator's session (row-level security).
    const read = await creator.client
      .from("stage_results")
      .select("output:metrics->output")
      .eq("run_id", runId)
      .eq("stage_name", "reporter")
      .eq("status", "succeeded")
      .order("loop_round", { ascending: false })
      .order("attempt", { ascending: false })
      .limit(1);
    expect(read.error).toBeNull();
    const stored = (read.data as { output: unknown }[])[0]?.output;
    expect(stored).not.toBeNull();
    const parsed = reporterOutputSchema.parse(stored);
    expect(parsed.scaleId).toBe(first.scaleId);
    expect(parsed.report.runId).toBe(runId);
  });
});
