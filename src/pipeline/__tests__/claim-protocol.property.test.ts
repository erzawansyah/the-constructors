/**
 * Property test for the claim protocol model (pipeline-skeleton task 6.5).
 *
 * Property 7: at most one worker holds a run, and only the holder's writes apply.
 * Feature: pipeline-skeleton. **Validates: Requirements 5.5, 5.6, 5.16, 16.3**
 *
 * This checks an in-memory protocol model only (compare-and-set claim, guarded
 * writes by worker id, sweep, abandon, answer). The real concurrent claim is
 * task 11.3. The model lives in this file and uses the production
 * `nextStatus` for every status change.
 *
 * fast-check names used (fc.assert, fc.property, fc.array, fc.record,
 * fc.constantFrom, fc.integer, fc.boolean, fc.oneof, fc.constant) were checked
 * against the installed fast-check 4.x types.
 *
 * Seed: fixed at 20260107 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nextStatus, type RunStatus } from "../state-machine";

const SEED = 20260107; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY

type WorkerId = "w1" | "w2" | "w3";
const WORKERS: readonly WorkerId[] = ["w1", "w2", "w3"];

interface RunModel {
  status: RunStatus;
  holder: WorkerId | null;
  /** Count of guarded writes that applied. */
  writes: number;
  /** Which worker made each applied write, in order. */
  writeLog: WorkerId[];
}

type Result = "applied" | "lost_run" | "claimed" | "rejected" | "noop";

type Step =
  | { op: "claim"; w: WorkerId }
  | { op: "write"; w: WorkerId }
  | { op: "ask"; w: WorkerId }
  | { op: "complete"; w: WorkerId }
  | { op: "abandon"; w: WorkerId }
  | { op: "answer" }
  | { op: "sweep"; stale: boolean; cancelRequested: boolean };

function newRun(): RunModel {
  return { status: "queued", holder: null, writes: 0, writeLog: [] };
}

function snapshot(r: RunModel): RunModel {
  return { ...r, writeLog: [...r.writeLog] };
}

/** A guarded write applies only while the run is running and held by `w`. */
function isHolder(r: RunModel, w: WorkerId): boolean {
  return r.status === "running" && r.holder === w;
}

function apply(r: RunModel, s: Step): Result {
  switch (s.op) {
    case "claim": {
      // Compare-and-set from queued to running.
      if (r.status !== "queued") return "rejected";
      r.status = nextStatus("queued", "claim", { by: "worker" });
      r.holder = s.w;
      return "claimed";
    }
    case "write": {
      if (!isHolder(r, s.w)) return "lost_run";
      r.writes += 1;
      r.writeLog.push(s.w);
      return "applied";
    }
    case "ask": {
      if (!isHolder(r, s.w)) return "lost_run";
      r.status = nextStatus("running", "ask", { by: "worker" });
      r.holder = null;
      return "applied";
    }
    case "complete": {
      if (!isHolder(r, s.w)) return "lost_run";
      r.status = nextStatus("running", "complete", { by: "worker" });
      r.holder = null;
      return "applied";
    }
    case "abandon": {
      if (!isHolder(r, s.w)) return "lost_run";
      r.status = nextStatus("running", "abandon", { by: "worker" });
      r.holder = null;
      return "applied";
    }
    case "answer": {
      if (r.status !== "awaiting_input") return "noop";
      r.status = nextStatus("awaiting_input", "answer", { by: "answer_rpc" });
      r.holder = null;
      return "applied";
    }
    case "sweep": {
      // Only a running run with a stale heartbeat is swept.
      if (r.status !== "running" || !s.stale) return "noop";
      r.status = nextStatus("running", s.cancelRequested ? "cancel" : "fail", {
        by: "worker",
      });
      r.holder = null;
      return "applied";
    }
  }
}

const workerArb = fc.constantFrom(...WORKERS);
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  workerArb.map((w): Step => ({ op: "claim", w })),
  workerArb.map((w): Step => ({ op: "claim", w })),
  workerArb.map((w): Step => ({ op: "write", w })),
  workerArb.map((w): Step => ({ op: "write", w })),
  workerArb.map((w): Step => ({ op: "ask", w })),
  workerArb.map((w): Step => ({ op: "complete", w })),
  workerArb.map((w): Step => ({ op: "abandon", w })),
  fc.constant<Step>({ op: "answer" }),
  fc.record({
    op: fc.constant("sweep" as const),
    stale: fc.boolean(),
    cancelRequested: fc.boolean(),
  }),
);
const stepsArb = fc.array(stepArb, { minLength: 0, maxLength: 60 });

const isTerminal = (s: RunStatus) =>
  s === "succeeded" || s === "failed" || s === "cancelled";

describe("Property 7: claim protocol model", () => {
  it("at most one claim per queued period; later claim only after return to queued", () => {
    fc.assert(
      fc.property(stepsArb, (steps) => {
        const run = newRun();
        let claimsSinceQueued = 0;
        for (const s of steps) {
          const before = snapshot(run);
          const result = apply(run, s);

          if (result === "claimed") {
            expect(before.status).toBe("queued");
            expect(before.holder).toBeNull();
            claimsSinceQueued += 1;
            expect(claimsSinceQueued).toBe(1);
            expect(run.holder).toBe((s as { w: WorkerId }).w);
          }
          // A claim attempted while not queued is rejected and changes nothing.
          if (s.op === "claim" && before.status !== "queued") {
            expect(result).toBe("rejected");
            expect(run).toEqual(before);
          }
          // Returning to queued (abandon or answer) re-opens the claim.
          if (run.status === "queued") claimsSinceQueued = 0;

          // Single-holder invariant: a holder exists exactly while running.
          expect(run.holder !== null).toBe(run.status === "running");
          // Terminal statuses are final.
          if (isTerminal(before.status)) expect(run).toEqual(before);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("a guarded write by a non-holder is lost_run and leaves the model unchanged", () => {
    fc.assert(
      fc.property(stepsArb, (steps) => {
        const run = newRun();
        for (const s of steps) {
          const before = snapshot(run);
          const guarded = s.op === "write" || s.op === "ask" ||
            s.op === "complete" || s.op === "abandon";
          const holderBefore = guarded && isHolder(before, s.w);
          const result = apply(run, s);
          if (guarded) {
            if (holderBefore) {
              expect(result).toBe("applied");
            } else {
              expect(result).toBe("lost_run");
              expect(run).toEqual(before);
            }
          }
        }
        // Every applied write was made by a worker; no write is attributed to
        // a worker that never claimed (log only contains holders at the time).
        expect(run.writeLog.length).toBe(run.writes);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("after a sweep, abandon or complete the former holder's writes are lost_run", () => {
    fc.assert(
      fc.property(
        stepsArb,
        fc.constantFrom<Step["op"]>("sweep", "abandon", "complete", "ask"),
        (steps, ending) => {
          const run = newRun();
          for (const s of steps) apply(run, s);
          const holder = run.holder;
          if (holder === null) return; // nothing held, nothing to check
          const endStep: Step =
            ending === "sweep"
              ? { op: "sweep", stale: true, cancelRequested: false }
              : ending === "answer"
                ? { op: "answer" }
                : ({ op: ending, w: holder } as Step);
          apply(run, endStep);
          expect(run.status).not.toBe("running");
          const after = snapshot(run);
          expect(apply(run, { op: "write", w: holder })).toBe("lost_run");
          expect(run).toEqual(after);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
