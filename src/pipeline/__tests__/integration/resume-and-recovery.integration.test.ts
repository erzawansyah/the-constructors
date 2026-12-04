/**
 * Resume, stale sweep, abandon and lost-run integration tests (task 11.4).
 * The local stack must be running (`npx supabase start`) and reset beforehand
 * (`npx supabase db reset`, run by a checkpoint task or by the owner, never
 * by this test). Config comes from a temporary `TEST ONLY` directory;
 * `app-config/` is never written.
 *
 * Shutdown signals are emitted in-process through an injected signal source
 * (never as an OS signal).
 */
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import YAML from "yaml";

import { get } from "@/lib/config/get";
import { getConfigHashes } from "@/lib/config/hash";
import { clearConfigCache } from "@/lib/config/loader";

import { sweepStaleRuns } from "../../claim";
import { runClaimedRun, type StageRunners } from "../../orchestrator";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../../registry";
import type { StageImplementation } from "../../outcomes";
import {
  stubInterviewerVariant,
  stubItemWriterVariant,
  stubLanguageReviewerVariant,
  stubLiteratureVariant,
} from "../../stages/test-variants";
import { createStageRunners } from "../../traceability";
import {
  createWorker,
  installShutdownHandlers,
  type SignalSource,
} from "../../worker";
import {
  createLocalServiceClient,
  createTestCreator,
  deleteTestCreator,
  withLiteratureTestValues,
  writeTempConfigDir,
  type TempConfigDir,
  type TestCreator,
  type TestRuntimeConfig,
} from "./local-stack";

// TEST ONLY values, not owner decisions.
const RUNTIME: TestRuntimeConfig = {
  worker: {
    poll_interval_seconds: 1,
    heartbeat_interval_seconds: 1,
    heartbeat_timeout_seconds: 30,
    shutdown_grace_seconds: 1,
  },
  stages: { max_attempts: 2, attempt_timeout_seconds: 20 },
  runs: {
    max_active_per_creator: 20,
    max_request_chars: 500,
    max_answer_chars: 500, // TEST ONLY
  },
  ui: { poll_interval_seconds: 1 }, // TEST ONLY
};
// TEST ONLY: the changed value written between two claims.
const CHANGED_MAX_ATTEMPTS = 3;
// TEST ONLY: how far in the past a stale heartbeat is set (milliseconds).
const STALE_AGE_MS = 60 * 60 * 1000;

interface AttemptRow {
  id: string;
  stage_name: string;
  attempt: number;
  status: string;
  loop_round: number;
  finished_at: string | null;
}

describe("resume and recovery against the local stack", () => {
  const admin = createLocalServiceClient();
  let tmp: TempConfigDir;
  let creator: TestCreator;
  let previousConfigDir: string | undefined;
  const loadOptions = () => ({ configDir: tmp.dir });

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
    creator = await createTestCreator("recovery");
  });

  // Leave none of this test's runs queued, running or awaiting input.
  afterEach(async () => {
    await admin
      .from("pipeline_runs")
      .update({ status: "cancelled", finished_at: new Date().toISOString() })
      .eq("creator_id", creator.id)
      .in("status", ["queued", "running", "awaiting_input"]);
    // Restore the temp runtime file (a test may have changed one value).
    writeRuntime(RUNTIME);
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

  function writeRuntime(runtime: TestRuntimeConfig): void {
    if (!tmp) return;
    fs.writeFileSync(
      path.join(tmp.dir, "pipeline-runtime.yaml"),
      `# TEST ONLY values, not owner decisions.\n${YAML.stringify(withLiteratureTestValues(runtime))}`,
      "utf8",
    );
    // A new worker is a new process with an empty loader cache; the test
    // process reuses one, so drop the cache to model that.
    clearConfigCache();
  }

  async function startRun(): Promise<string> {
    const started = await admin.rpc("start_run", {
      p_creator_id: creator.id,
      p_request_text: "TEST ONLY: recovery",
      p_creator_role: "scientist",
      p_max_active: get(
        "runtime",
        "runs.max_active_per_creator",
        loadOptions(),
      ),
      p_max_chars: get("runtime", "runs.max_request_chars", loadOptions()),
    });
    expect(started.error).toBeNull();
    return (started.data as { run_id: string }).run_id;
  }

  async function readRun(runId: string) {
    const { data, error } = await admin
      .from("pipeline_runs")
      .select(
        "status, current_stage, resume_state, config_snapshot, failure_reason, finished_at",
      )
      .eq("id", runId)
      .single();
    expect(error).toBeNull();
    return data as {
      status: string;
      current_stage: string | null;
      resume_state: { nextStage?: string } | null;
      config_snapshot: {
        entries: { at: string; hashes: Record<string, string> }[];
        values: { key: string; file: string; value: unknown }[];
      };
      failure_reason: { code?: string; copy_key?: string } | null;
      finished_at: string | null;
    };
  }

  async function readAttempts(runId: string): Promise<AttemptRow[]> {
    const { data, error } = await admin
      .from("stage_results")
      .select("id, stage_name, attempt, status, loop_round, finished_at")
      .eq("run_id", runId)
      .order("started_at", { ascending: true });
    expect(error).toBeNull();
    return data as AttemptRow[];
  }

  function newWorker(
    workerId: string,
    run?: Parameters<typeof createWorker>[0]["run"],
  ) {
    return createWorker({
      client: admin,
      workerId,
      loadOptions: loadOptions(),
      log: () => {},
      ...(run !== undefined ? { run } : {}),
    });
  }

  async function pollUntil(
    worker: ReturnType<typeof createWorker>,
    runId: string,
    target: string,
  ): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
      await worker.pollOnce();
      if ((await readRun(runId)).status === target) return;
    }
    throw new Error(`Run ${runId} did not reach ${target}`);
  }

  async function answerQuestion(runId: string): Promise<void> {
    const asked = await admin
      .from("interrupts")
      .select("id, options")
      .eq("run_id", runId);
    expect(asked.error).toBeNull();
    expect(asked.data).toHaveLength(1);
    const interrupt = asked.data![0] as { id: string; options: string[] };
    const answered = await creator.client.rpc("answer_interrupt", {
      p_interrupt_id: interrupt.id,
      p_answer: interrupt.options[0],
      p_max_answer_chars: 500, // TEST ONLY
    });
    expect(answered.error).toBeNull();
    expect((answered.data as { result?: string }).result).toBe("answered");
  }

  /** Claims a queued run directly, as worker `workerId`. */
  async function claimDirect(runId: string, workerId: string): Promise<void> {
    const claimed = await admin.rpc("claim_next_run", {
      p_worker_id: workerId,
    });
    expect(claimed.error).toBeNull();
    expect(claimed.data).toBe(runId);
  }

  async function makeStale(runId: string, cancel: boolean): Promise<void> {
    const res = await admin
      .from("worker_state")
      .update({
        heartbeat_at: new Date(Date.now() - STALE_AGE_MS).toISOString(),
        cancel_requested: cancel,
      })
      .eq("run_id", runId);
    expect(res.error).toBeNull();
  }

  it("resumes in a new worker, reruns only the asking slot and appends one hash entry", async () => {
    const runId = await startRun();
    const workerA = newWorker(`test-only-a-${randomUUID()}`);
    await pollUntil(workerA, runId, "awaiting_input");

    const afterAsk = await readRun(runId);
    expect(afterAsk.config_snapshot.entries).toHaveLength(1);
    const valuesAfterAsk = afterAsk.config_snapshot.values;
    expect(
      valuesAfterAsk.filter((v) => v.key === "stages.max_attempts"),
    ).toHaveLength(1);
    const hashesAtFirstClaim = afterAsk.config_snapshot.entries[0].hashes;

    // Change one TEST ONLY runtime value between the two claims.
    writeRuntime({
      ...RUNTIME,
      stages: { ...RUNTIME.stages, max_attempts: CHANGED_MAX_ATTEMPTS },
    });

    await answerQuestion(runId);
    const workerB = newWorker(`test-only-b-${randomUUID()}`);
    await pollUntil(workerB, runId, "succeeded");

    // Only the asking slot ran twice; every other slot ran once.
    const attempts = await readAttempts(runId);
    const byStage = (stage: string) =>
      attempts.filter((a) => a.stage_name === stage);
    expect(byStage("interviewer").map((a) => a.status)).toEqual([
      "asked",
      "succeeded",
    ]);
    expect(byStage("interviewer").map((a) => a.attempt)).toEqual([1, 2]);
    for (const stage of STAGE_ORDER.filter((s) => s !== "interviewer")) {
      expect(
        byStage(stage).map((a) => a.status),
        stage,
      ).toEqual(["succeeded"]);
    }

    const finished = await readRun(runId);
    expect(finished.status).toBe("succeeded");

    // A Config_Hash_Entry is appended at the second claim; the earlier one is unchanged.
    expect(finished.config_snapshot.entries).toHaveLength(2);
    expect(finished.config_snapshot.entries[0].hashes).toEqual(
      hashesAtFirstClaim,
    );
    const secondHashes = finished.config_snapshot.entries[1].hashes;
    expect(secondHashes).toEqual({ ...getConfigHashes(loadOptions()) });
    const changedFiles = Object.keys(secondHashes).filter(
      (file) => secondHashes[file] !== hashesAtFirstClaim[file],
    );
    expect(changedFiles).toEqual(["runtime"]);

    // New value entries: the changed key and the first-read literature key.
    const added = finished.config_snapshot.values.slice(valuesAfterAsk.length);
    expect(
      finished.config_snapshot.values.slice(0, valuesAfterAsk.length),
    ).toEqual(valuesAfterAsk);
    // The changed key plus the first read of the literature stage's timeout
    // key, and of the item writer and language reviewer stages, which run
    // after the asking slot.
    expect(added.map((e) => e.key)).toEqual([
      "stages.max_attempts",
      "stages.literature_attempt_timeout_seconds",
      "stages.item_writer_attempt_timeout_seconds",
      "stages.language_reviewer_attempt_timeout_seconds",
    ]);
    expect(added.every((e) => e.file === "pipeline-runtime.yaml")).toBe(true);
    expect(added[0].value).toBe(CHANGED_MAX_ATTEMPTS);
    expect(added[1].value).toBe(
      withLiteratureTestValues(RUNTIME).stages
        .literature_attempt_timeout_seconds,
    );
  });

  it.each([
    { cancel: false, status: "failed", attempt: "failed" },
    { cancel: true, status: "cancelled", attempt: "cancelled" },
  ])(
    "sweeps a stale run to $status (cancel requested: $cancel) and the former worker's writes return lost_run",
    async ({ cancel, status, attempt }) => {
      const runId = await startRun();
      const workerId = `test-only-stale-${randomUUID()}`;
      await claimDirect(runId, workerId);
      const runners: StageRunners = createStageRunners(admin, runId, workerId);

      // The former worker has an open attempt when it goes stale.
      const started = await runners.startAttempt({
        stage: "interviewer",
        attempt: 1,
        loopRound: 0,
        isStub: true,
      });
      expect(started.result).toBe("applied");

      await makeStale(runId, cancel);
      const timeout = get(
        "runtime",
        "worker.heartbeat_timeout_seconds",
        loadOptions(),
      );
      const swept = await sweepStaleRuns(admin, timeout);
      expect(swept).toContain(runId);

      const run = await readRun(runId);
      expect(run.status).toBe(status);
      expect(run.finished_at).not.toBeNull();
      if (!cancel) {
        expect(run.failure_reason?.code).toBe("stale_heartbeat");
        expect(run.failure_reason?.copy_key).toBe("pipeline_run.failed_stale");
      }
      const before = await readAttempts(runId);
      expect(before).toHaveLength(1);
      expect(before[0].status).toBe(attempt);

      // Every later write of the former worker is a no-op reporting lost_run.
      expect(
        await runners.startAttempt({
          stage: "literature",
          attempt: 1,
          loopRound: 0,
          isStub: true,
        }),
      ).toEqual({ result: "lost_run" });
      expect(
        await runners.endAttempt({
          attemptId: before[0].id,
          status: "succeeded",
          errorMessage: null,
          resumeState: null,
          loopReason: null,
          output: null,
        }),
      ).toBe("lost_run");
      expect(await runners.heartbeat()).toBe("lost_run");
      expect(
        await runners.finishRun({
          attemptId: null,
          attemptStatus: null,
          errorMessage: null,
          status: "succeeded",
          failureReason: null,
          earlyEndOutcome: null,
          output: null,
        }),
      ).toBe("lost_run");
      expect(
        await runners.appendConfigSnapshot({
          hashEntry: null,
          valueEntries: [],
        }),
      ).toBe("lost_run");

      expect(await readAttempts(runId)).toEqual(before);
      const after = await readRun(runId);
      expect(after).toEqual(run);
    },
  );

  /**
   * Drives a run past the question, then runs a worker whose shutdown signal
   * (emitted in-process through an injected source) fires right after the
   * attempt of `item_writer` starts. Returns the run id.
   */
  async function abandonAtItemWriter(
    signalName: "SIGTERM" | "SIGINT",
  ): Promise<string> {
    const runId = await startRun();
    await pollUntil(
      newWorker(`test-only-ask-${randomUUID()}`),
      runId,
      "awaiting_input",
    );
    await answerQuestion(runId);

    const emitter = new EventEmitter();
    const controller = new AbortController();
    const dispose = installShutdownHandlers(
      controller,
      emitter as unknown as SignalSource,
    );
    try {
      const worker = newWorker(
        `test-only-sig-${randomUUID()}`,
        async (claimed, runners, _workerSignal) => {
          const wrapped: StageRunners = {
            ...runners,
            async startAttempt(params) {
              const result = await runners.startAttempt(params);
              if (params.stage === "item_writer") emitter.emit(signalName);
              return result;
            },
          };
          return runClaimedRun(claimed, wrapped, controller.signal);
        },
      );
      expect(await worker.pollOnce()).toBe("ran");
    } finally {
      dispose();
    }
    expect(controller.signal.aborted).toBe(true);
    return runId;
  }

  it.each(["SIGTERM", "SIGINT"] as const)(
    "abandons a run on %s mid-stage and a new worker resumes that slot only",
    async (signalName) => {
      const runId = await abandonAtItemWriter(signalName);

      const abandoned = await readRun(runId);
      expect(abandoned.status).toBe("queued");
      expect(abandoned.current_stage).toBe("item_writer");
      expect(abandoned.resume_state?.nextStage).toBe("item_writer");
      const mid = await readAttempts(runId);
      const itemWriterMid = mid.filter((a) => a.stage_name === "item_writer");
      expect(itemWriterMid.map((a) => a.status)).toEqual(["abandoned"]);
      expect(
        mid.filter((a) => a.stage_name === "language_reviewer"),
      ).toHaveLength(0);

      const resumed = newWorker(`test-only-resume-${randomUUID()}`);
      await pollUntil(resumed, runId, "succeeded");

      const attempts = await readAttempts(runId);
      const byStage = (stage: string) =>
        attempts.filter((a) => a.stage_name === stage).map((a) => a.status);
      expect(byStage("interviewer")).toEqual(["asked", "succeeded"]);
      expect(byStage("literature")).toEqual(["succeeded"]);
      expect(byStage("item_writer")).toEqual(["abandoned", "succeeded"]);
      for (const stage of STAGE_ORDER.slice(
        STAGE_ORDER.indexOf("item_writer") + 1,
      )) {
        expect(byStage(stage), stage).toEqual(["succeeded"]);
      }
    },
  );

  it("cancels an abandoned run with a Cancel_Request before any new attempt", async () => {
    const runId = await abandonAtItemWriter("SIGTERM");
    expect((await readRun(runId)).status).toBe("queued");
    const before = await readAttempts(runId);

    const requested = await admin
      .from("worker_state")
      .update({ cancel_requested: true })
      .eq("run_id", runId);
    expect(requested.error).toBeNull();

    const worker = newWorker(`test-only-cancel-${randomUUID()}`);
    await pollUntil(worker, runId, "cancelled");

    const run = await readRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.finished_at).not.toBeNull();
    expect(await readAttempts(runId)).toEqual(before);
  });
});
