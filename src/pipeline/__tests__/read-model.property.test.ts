/**
 * Property test for the run view (pipeline-skeleton, task 9.4).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.asyncProperty, fc.property, fc.record, fc.array, fc.constantFrom,
 * fc.option, fc.integer, fc.string, fc.uuid, fc.oneof, fc.constant, fc.dictionary.
 *
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 * The fake Supabase client below is a recording stand-in for the Session_Client.
 */
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

interface Call {
  table: string;
  columns: string;
}
const state: {
  user: unknown;
  runResult: { data: unknown; error: { code: string; message: string } | null };
  calls: Call[];
} = { user: null, runResult: { data: null, error: null }, calls: [] };

function builder(table: string, columns: string) {
  const result = () => {
    if (table === "pipeline_runs") return state.runResult;
    return { data: [], error: null };
  };
  const b: Record<string, unknown> = {};
  const chain = () => b;
  b.eq = chain;
  b.is = chain;
  b.order = chain;
  b.maybeSingle = () => Promise.resolve(result());
  b.then = (
    resolve: (v: unknown) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(result()).then(resolve, reject);
  state.calls.push({ table, columns });
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => ({
      select: (columns: string) => builder(table, columns),
    }),
  }),
}));

import { LOOP_REASONS } from "../outcomes";
import {
  getRunView,
  toRunView,
  type AttemptRow,
  type InterruptRow,
  type RunRow,
  type RunRows,
} from "../read-model";
import { STAGE_ORDER } from "../registry";
import type { RunStatus } from "../state-machine";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY
const SECRET = "INTERNAL-SECRET-9f3a"; // TEST ONLY sentinel planted in internal fields
const FORBIDDEN_KEYS = [
  "resume_state",
  "resumeState",
  "worker_state",
  "workerState",
  "error_message",
  "errorMessage",
];

const STATUSES: RunStatus[] = [
  "queued",
  "running",
  "awaiting_input",
  "succeeded",
  "failed",
  "cancelled",
];
const ATTEMPT_STATUSES = [
  "running",
  "succeeded",
  "failed",
  "asked",
  "ended_early",
  "looped_back",
  "abandoned",
  "cancelled",
];

const arbText = fc
  .string({ maxLength: 20 })
  .filter((s) => !s.includes("INTERNAL-SECRET"));
const arbStage = fc.constantFrom(...STAGE_ORDER);

const arbAttempt: fc.Arbitrary<AttemptRow> = fc
  .record({
    stage_name: arbStage,
    status: fc.constantFrom(...ATTEMPT_STATUSES),
    attempt: fc.integer({ min: 1, max: 5 }),
    loop_round: fc.integer({ min: 0, max: 5 }),
    is_stub: fc.boolean(),
    loop_reason: fc.option(fc.constantFrom(...LOOP_REASONS), { nil: null }),
  })
  .map((a) => ({
    ...a,
    // Internal values the view must drop.
    error_message: SECRET,
    resume_state: { secret: SECRET },
    worker_state: { worker_id: SECRET },
  })) as fc.Arbitrary<AttemptRow>;

const arbInterrupt: fc.Arbitrary<InterruptRow> = fc
  .record({
    id: fc.uuid(),
    stage: arbStage,
    question: arbText,
    options: fc.option(fc.array(arbText, { maxLength: 4 }), { nil: null }),
  })
  .map((i) => ({ ...i, resume_state: SECRET })) as fc.Arbitrary<InterruptRow>;

const arbRun: fc.Arbitrary<RunRow> = fc
  .record({
    status: fc.constantFrom(...STATUSES),
    current_stage: fc.option(arbStage, { nil: null }),
    early_end_outcome: fc.oneof(
      fc.constant(null),
      fc.record({
        code: fc.constantFrom("a", "b"),
        stage: arbStage,
        basis: fc.dictionary(fc.constantFrom("x", "y"), fc.integer()),
      }),
    ),
    failure_reason: fc.oneof(
      fc.constant(null),
      fc.record({
        code: fc.constantFrom("attempts_exhausted", "config_error", "stale_heartbeat"),
        copy_key: fc.constantFrom("pipeline_run.failed_stale", "pipeline_run.failed_generic"),
        stage: fc.option(arbStage, { nil: null }),
      }),
    ),
  })
  .map((r) => ({
    ...r,
    resume_state: { secret: SECRET },
    worker_state: { worker_id: SECRET },
    error_message: SECRET,
  })) as fc.Arbitrary<RunRow>;

const arbRows: fc.Arbitrary<RunRows> = fc.record({
  run: arbRun,
  attempts: fc.array(arbAttempt, { maxLength: 12 }),
  openInterrupts: fc.array(arbInterrupt, { maxLength: 3 }),
});

function collectKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const v of value) collectKeys(v, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      collectKeys(v, out);
    }
  }
  return out;
}

describe("Run_Read_Model properties", () => {
  beforeEach(() => {
    state.user = null;
    state.runResult = { data: null, error: null };
    state.calls = [];
  });

  // Feature: pipeline-skeleton, Property 6: The run view never exposes internal fields
  // Validates: Requirements 14.5, 14.6
  it("toRunView output contains no resume_state, worker_state or error_message", () => {
    fc.assert(
      fc.property(arbRows, (rows) => {
        const view = toRunView(rows);
        const json = JSON.stringify(view);
        expect(json).not.toContain(SECRET);
        const keys = collectKeys(view);
        for (const forbidden of FORBIDDEN_KEYS) {
          expect(keys).not.toContain(forbidden);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: pipeline-skeleton, Property 6: The run view never exposes internal fields
  // Validates: Requirements 14.5, 14.6
  it("getRunView returns null for an unknown or foreign run id and selects no internal column", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.constantFrom("signed_out", "unknown_or_foreign", "invalid_id"),
        async (runId, scenario) => {
          state.calls = [];
          state.user = scenario === "signed_out" ? null : { id: "u" };
          state.runResult =
            scenario === "invalid_id"
              ? { data: null, error: { code: "22P02", message: "invalid" } }
              : { data: null, error: null };
          expect(await getRunView(runId)).toBeNull();
          for (const c of state.calls) {
            expect(c.table).not.toBe("worker_state");
            for (const forbidden of ["resume_state", "worker_state", "error_message"]) {
              expect(c.columns).not.toContain(forbidden);
            }
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("getRunView for an own run selects no internal column", async () => {
    state.user = { id: "u" };
    state.runResult = {
      data: { status: "queued", current_stage: null, early_end_outcome: null, failure_reason: null },
      error: null,
    };
    const view = await getRunView("00000000-0000-4000-8000-000000000000");
    expect(view?.status).toBe("queued");
    expect(state.calls.map((c) => c.table).sort()).toEqual([
      "interrupts",
      "pipeline_runs",
      "stage_results",
      "stage_results",
    ]);
    for (const c of state.calls) {
      for (const forbidden of ["resume_state", "worker_state", "error_message"]) {
        expect(c.columns).not.toContain(forbidden);
      }
    }
  });
});
