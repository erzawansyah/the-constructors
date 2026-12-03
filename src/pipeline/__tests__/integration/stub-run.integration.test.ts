/**
 * Stub_Run_Integration_Test (task 11.2). The local stack must be running
 * (`npx supabase start`) and reset beforehand (`npx supabase db reset`, run
 * by a checkpoint task or by the owner, never by this test). Config comes
 * from a temporary `TEST ONLY` directory; `app-config/` is never written.
 *
 * Flow: start_run (service role) -> worker poll until the interviewer
 * question is open -> answer_interrupt with Creator A's session -> worker poll
 * until the run has succeeded.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { get } from "@/lib/config/get";
import { getConfigHashes } from "@/lib/config/hash";

import { PER_RUN_KEYS } from "../../config-snapshot";
import { runClaimedRun } from "../../orchestrator";
import { STAGE_REGISTRY, type StageName } from "../../registry";
import type { StageImplementation } from "../../outcomes";
import {
  stubInterviewerVariant,
  stubItemWriterVariant,
  stubLanguageReviewerVariant,
  stubLiteratureVariant,
} from "../../stages/test-variants";
import { createWorker } from "../../worker";
import {
  createLocalServiceClient,
  createTestCreator,
  deleteTestCreator,
  writeTempConfigDir,
  type TempConfigDir,
  type TestCreator,
} from "./local-stack";

// TEST ONLY values, not owner decisions.
const RUNTIME = {
  worker: {
    poll_interval_seconds: 1,
    heartbeat_interval_seconds: 1,
    heartbeat_timeout_seconds: 30,
    shutdown_grace_seconds: 1,
  },
  stages: { max_attempts: 2, attempt_timeout_seconds: 20 },
  runs: {
    max_active_per_creator: 5,
    max_request_chars: 500,
    max_answer_chars: 500, // TEST ONLY
  },
  ui: { poll_interval_seconds: 1 }, // TEST ONLY
};

describe("stub run against the local stack", () => {
  const admin = createLocalServiceClient();
  let tmp: TempConfigDir;
  let creator: TestCreator;
  let previousConfigDir: string | undefined;
  const runIds: string[] = [];

  const registry = STAGE_REGISTRY as unknown as Record<
    StageName,
    StageImplementation
  >;
  const realInterviewer = STAGE_REGISTRY.interviewer;
  const realLiterature = STAGE_REGISTRY.literature;
  const realItemWriter = STAGE_REGISTRY.item_writer;
  const realLanguageReviewer = STAGE_REGISTRY.language_reviewer;
  beforeAll(async () => {
    // The real interviewer and literature stages call a model; these tests use the one-question stub.
    registry.interviewer = stubInterviewerVariant();
    registry.literature = stubLiteratureVariant();
    registry.item_writer = stubItemWriterVariant();
    registry.language_reviewer = stubLanguageReviewerVariant();
    tmp = writeTempConfigDir(RUNTIME);
    previousConfigDir = process.env.APP_CONFIG_DIR;
    process.env.APP_CONFIG_DIR = tmp.dir;
    creator = await createTestCreator("stub-run");
  });

  afterEach(async () => {
    // Leave none of this test's runs queued or running.
    for (const id of runIds) {
      await admin
        .from("pipeline_runs")
        .update({ status: "cancelled", finished_at: new Date().toISOString() })
        .eq("id", id)
        .in("status", ["queued", "awaiting_input"]);
    }
  });

  afterAll(async () => {
    registry.interviewer = realInterviewer;
    registry.literature = realLiterature;
    registry.item_writer = realItemWriter;
    registry.language_reviewer = realLanguageReviewer;
    if (previousConfigDir === undefined) delete process.env.APP_CONFIG_DIR;
    else process.env.APP_CONFIG_DIR = previousConfigDir;
    tmp?.remove();
    if (creator) await deleteTestCreator(creator);
  });

  it("runs queued -> running -> awaiting_input -> queued -> running -> succeeded", async () => {
    const loadOptions = { configDir: tmp.dir };
    const maxActive = get(
      "runtime",
      "runs.max_active_per_creator",
      loadOptions,
    );
    const maxChars = get("runtime", "runs.max_request_chars", loadOptions);

    const started = await admin.rpc("start_run", {
      p_creator_id: creator.id,
      p_request_text: "  TEST ONLY: Sunday scaries  ",
      p_creator_role: "scientist",
      p_max_active: maxActive,
      p_max_chars: maxChars,
    });
    expect(started.error).toBeNull();
    const runId = (started.data as { run_id: string }).run_id;
    expect(typeof runId).toBe("string");
    runIds.push(runId);

    const readStatus = async (): Promise<string> => {
      const { data, error } = await admin
        .from("pipeline_runs")
        .select("status")
        .eq("id", runId)
        .single();
      expect(error).toBeNull();
      return (data as { status: string }).status;
    };

    const statuses: string[] = [await readStatus()];

    const worker = createWorker({
      client: admin,
      workerId: `test-only-${randomUUID()}`,
      loadOptions,
      log: () => {},
      // Records the status the run has when the worker starts executing it.
      run: async (claimed, runners, signal) => {
        if (claimed.runId === runId) statuses.push(await readStatus());
        return runClaimedRun(claimed, runners, signal);
      },
    });

    // Poll until this run is no longer queued (other TEST ONLY runs may be claimed first).
    const pollUntil = async (target: string) => {
      for (let i = 0; i < 20; i += 1) {
        await worker.pollOnce();
        if ((await readStatus()) === target) return;
      }
      throw new Error(`Run ${runId} did not reach ${target}`);
    };

    await pollUntil("awaiting_input");
    statuses.push(await readStatus());

    const asked = await admin
      .from("interrupts")
      .select("*")
      .eq("run_id", runId);
    expect(asked.error).toBeNull();
    expect(asked.data).toHaveLength(1);
    const interrupt = asked.data![0] as {
      id: string;
      options: string[] | null;
      answer: unknown;
      target_role: string;
    };
    expect(interrupt.options).not.toBeNull();

    const answered = await creator.client.rpc("answer_interrupt", {
      p_interrupt_id: interrupt.id,
      p_answer: interrupt.options![0],
      p_max_answer_chars: 500, // TEST ONLY
    });
    expect(answered.error).toBeNull();
    expect((answered.data as { result?: string }).result).toBe("answered");
    statuses.push(await readStatus());

    await pollUntil("succeeded");
    statuses.push("succeeded");

    expect(statuses).toEqual([
      "queued",
      "running",
      "awaiting_input",
      "queued",
      "running",
      "succeeded",
    ]);

    // One stage_results row per attempt, all stubs with null model fields.
    const attempts = await admin
      .from("stage_results")
      .select("*")
      .eq("run_id", runId);
    expect(attempts.error).toBeNull();
    expect(attempts.data!.length).toBeGreaterThan(0);
    for (const row of attempts.data as Record<string, unknown>[]) {
      expect(row.is_stub).toBe(true);
      expect(row.model_id).toBeNull();
      expect(row.model_version).toBeNull();
      expect(row.temperature).toBeNull();
      expect(row.sampling_params).toBeNull();
      expect(row.prompt_version).toBeNull();
    }

    // One answered interrupt with target_role equal to the run's role.
    const interrupts = await admin
      .from("interrupts")
      .select("*")
      .eq("run_id", runId);
    expect(interrupts.data).toHaveLength(1);
    const row = interrupts.data![0] as Record<string, unknown>;
    expect(row.answer).toBe(interrupt.options![0]);
    expect(row.answered_at).not.toBeNull();
    expect(row.target_role).toBe("scientist");

    // Config snapshot: two hash entries (first claim and resume), each with all four hashes.
    const run = await admin
      .from("pipeline_runs")
      .select("scale_id, request_text, config_snapshot, status")
      .eq("id", runId)
      .single();
    expect(run.error).toBeNull();
    const runRow = run.data as {
      scale_id: string | null;
      request_text: string;
      status: string;
      config_snapshot: {
        entries: { at: string; hashes: Record<string, string> }[];
        values: { key: string; file: string; value: unknown }[];
      };
    };
    expect(runRow.status).toBe("succeeded");
    expect(runRow.scale_id).toBeNull();
    expect(runRow.request_text).toBe("TEST ONLY: Sunday scaries");

    const expectedHashes = getConfigHashes(loadOptions);
    const hashEntries = runRow.config_snapshot.entries;
    expect(hashEntries).toHaveLength(2);
    for (const entry of hashEntries) {
      expect(Object.keys(entry.hashes).sort()).toEqual(
        Object.keys(expectedHashes).sort(),
      );
      expect(Object.keys(entry.hashes)).toHaveLength(4);
      expect(entry.hashes).toEqual({ ...expectedHashes });
    }

    // Each per-run key recorded exactly once in `values`.
    const values = runRow.config_snapshot.values;
    // Rule CS-1 records keys read on behalf of the run. A stub run reads the two
    // stage keys; the loop bounds are read only when a stage loops back, and the
    // committed values are null, so a stub run never reads (or records) them.
    const READ_BY_STUB_RUN = new Set([
      "stages.max_attempts",
      "stages.attempt_timeout_seconds",
    ]);
    for (const { file, key } of PER_RUN_KEYS) {
      const matches = values.filter((v) => v.file === file && v.key === key);
      expect(matches, `${file} ${key}`).toHaveLength(
        READ_BY_STUB_RUN.has(key) ? 1 : 0,
      );
    }
    expect(values.find((v) => v.key === "stages.max_attempts")?.value).toBe(
      RUNTIME.stages.max_attempts,
    );
    expect(
      values.find((v) => v.key === "stages.attempt_timeout_seconds")?.value,
    ).toBe(RUNTIME.stages.attempt_timeout_seconds);
    // Worker-level and Start_Path keys are never recorded on a run.
    expect(values.filter((v) => /^(worker|runs)\./.test(v.key))).toHaveLength(
      0,
    );

    // No scale, dropped item or agent call for this run.
    const scales = await admin
      .from("scales")
      .select("id")
      .eq("creator_id", creator.id);
    expect(scales.data).toHaveLength(0);
    const dropped = await admin
      .from("dropped_items")
      .select("id")
      .eq("run_id", runId);
    expect(dropped.data).toHaveLength(0);
    const calls = await admin
      .from("agent_calls")
      .select("id")
      .eq("run_id", runId);
    expect(calls.data).toHaveLength(0);
  });
});
