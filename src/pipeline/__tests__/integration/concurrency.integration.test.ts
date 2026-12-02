/**
 * Concurrency integration tests (task 11.3). The local stack must be running
 * (`npx supabase start`) and reset beforehand (`npx supabase db reset`, run
 * by a checkpoint task or by the owner, never by this test). Config comes
 * from a temporary `TEST ONLY` directory; `app-config/` is never written.
 *
 * Covers the real concurrent claim and the real concurrent start, which a
 * pgTAP session cannot run (one transaction at a time).
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { get } from "@/lib/config/get";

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
    max_active_per_creator: 3,
    max_request_chars: 500,
    max_answer_chars: 500, // TEST ONLY
  },
  ui: { poll_interval_seconds: 1 }, // TEST ONLY
};
// TEST ONLY: rounds of the concurrent-claim race, parallel claimers per round,
// and how many starts beyond the limit each Creator issues.
const CLAIM_ROUNDS = 5;
const PARALLEL_CLAIMERS = 4;
const EXTRA_STARTS = 3;

describe("concurrency against the local stack", () => {
  const admin = createLocalServiceClient();
  let tmp: TempConfigDir;
  let creatorA: TestCreator;
  let creatorB: TestCreator;
  let maxActive: number;
  let maxChars: number;
  const creatorIds: string[] = [];

  beforeAll(async () => {
    tmp = writeTempConfigDir(RUNTIME);
    const loadOptions = { configDir: tmp.dir };
    maxActive = get("runtime", "runs.max_active_per_creator", loadOptions);
    maxChars = get("runtime", "runs.max_request_chars", loadOptions);
    creatorA = await createTestCreator("concurrency-a");
    creatorB = await createTestCreator("concurrency-b");
    creatorIds.push(creatorA.id, creatorB.id);
  });

  // Leave none of this test's runs queued, running or awaiting input.
  afterEach(async () => {
    await admin
      .from("pipeline_runs")
      .update({ status: "cancelled", finished_at: new Date().toISOString() })
      .in("creator_id", creatorIds)
      .in("status", ["queued", "running", "awaiting_input"]);
  });

  afterAll(async () => {
    tmp?.remove();
    if (creatorA) await deleteTestCreator(creatorA);
    if (creatorB) await deleteTestCreator(creatorB);
  });

  const startRun = (creator: TestCreator) =>
    admin.rpc("start_run", {
      p_creator_id: creator.id,
      p_request_text: "TEST ONLY: concurrency",
      p_creator_role: "scientist",
      p_max_active: maxActive,
      p_max_chars: maxChars,
    });

  it("lets exactly one of several parallel claims win a single queued run", async () => {
    for (let round = 0; round < CLAIM_ROUNDS; round += 1) {
      const started = await startRun(creatorA);
      expect(started.error).toBeNull();
      const runId = (started.data as { run_id: string }).run_id;

      const workerIds = Array.from(
        { length: PARALLEL_CLAIMERS },
        (_, i) => `test-only-${round}-${i}-${randomUUID()}`,
      );
      const results = await Promise.all(
        workerIds.map((workerId) =>
          admin.rpc("claim_next_run", { p_worker_id: workerId }),
        ),
      );
      for (const r of results) expect(r.error).toBeNull();

      const winners = workerIds.filter((_, i) => results[i].data === runId);
      expect(winners, `round ${round}`).toHaveLength(1);

      const state = await admin
        .from("worker_state")
        .select("worker_id")
        .eq("run_id", runId)
        .single();
      expect(state.error).toBeNull();
      expect((state.data as { worker_id: string }).worker_id).toBe(winners[0]);

      const run = await admin
        .from("pipeline_runs")
        .select("status")
        .eq("id", runId)
        .single();
      expect((run.data as { status: string }).status).toBe("running");

      // Finish the run so the next round (and later tests) see it as not claimable.
      const done = await admin
        .from("pipeline_runs")
        .update({ status: "cancelled", finished_at: new Date().toISOString() })
        .eq("id", runId);
      expect(done.error).toBeNull();
    }
  });

  it("admits exactly the limit of parallel starts per Creator", async () => {
    const attempts = maxActive + EXTRA_STARTS;
    const results = await Promise.all(
      Array.from({ length: attempts }, () => startRun(creatorA)),
    );
    for (const r of results) expect(r.error).toBeNull();

    const data = results.map(
      (r) => r.data as { run_id?: string; refusal?: string },
    );
    expect(data.filter((d) => d.run_id !== undefined)).toHaveLength(maxActive);
    const refused = data.filter((d) => d.refusal !== undefined);
    expect(refused).toHaveLength(EXTRA_STARTS);
    for (const d of refused) expect(d.refusal).toBe("active_limit");

    const active = await admin
      .from("pipeline_runs")
      .select("id")
      .eq("creator_id", creatorA.id)
      .in("status", ["queued", "running", "awaiting_input"]);
    expect(active.error).toBeNull();
    expect(active.data).toHaveLength(maxActive);
  });

  it("applies the start limit to each Creator separately", async () => {
    const attempts = maxActive + EXTRA_STARTS;
    const results = await Promise.all(
      [creatorA, creatorB].flatMap((creator) =>
        Array.from({ length: attempts }, async () => ({
          creatorId: creator.id,
          res: await startRun(creator),
        })),
      ),
    );

    for (const creator of [creatorA, creatorB]) {
      const own = results.filter((r) => r.creatorId === creator.id);
      for (const r of own) expect(r.res.error).toBeNull();
      const data = own.map(
        (r) => r.res.data as { run_id?: string; refusal?: string },
      );
      expect(data.filter((d) => d.run_id !== undefined)).toHaveLength(
        maxActive,
      );
      expect(data.filter((d) => d.refusal === "active_limit")).toHaveLength(
        EXTRA_STARTS,
      );

      const active = await admin
        .from("pipeline_runs")
        .select("id")
        .eq("creator_id", creator.id)
        .in("status", ["queued", "running", "awaiting_input"]);
      expect(active.data).toHaveLength(maxActive);
    }
  });
});
