/**
 * Property test for retry accounting (pipeline-skeleton, task 6.4).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.array, fc.constantFrom, fc.integer.
 *
 * Fixture values are TEST ONLY and carry no configured meaning; the runtime
 * config lives in a temporary directory, never in app-config/.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 *
 * The first stage's `run` is replaced with a scripted stage (fails n times,
 * then asks), so no copy text is read. The attempt history before the claim is
 * generated from `failed`, `asked` and `abandoned` attempts.
 */
import fc from "fast-check";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { clearConfigCache } from "@/lib/config/loader";
import {
  copyCommittedConfig,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import {
  runClaimedRun,
  type AttemptRecord,
  type ClaimedRun,
  type EndAttemptParams,
  type FinishRunParams,
  type OpenInterruptParams,
  type StageRunners,
  type StartAttemptParams,
} from "../orchestrator";
import { STAGE_REGISTRY } from "../registry";
import { initialResumeState } from "../resume-state";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const MAX_ATTEMPT_VALUES = [1, 2, 3, 4, 5] as const; // TEST ONLY

const dirs = new Map<number, string>();

beforeAll(() => {
  for (const max of MAX_ATTEMPT_VALUES) {
    const dir = copyCommittedConfig();
    // TEST ONLY values; every other key stays null.
    writeConfigFile(dir, "runtime", {
      worker: {
        poll_interval_seconds: null,
        heartbeat_interval_seconds: null,
        heartbeat_timeout_seconds: null,
        shutdown_grace_seconds: null,
      },
      stages: {
        max_attempts: max,
        attempt_timeout_seconds: 60,
        literature_attempt_timeout_seconds: null,
      },
      runs: {
        max_active_per_creator: null,
        max_request_chars: null,
        max_answer_chars: null,
      },
      ui: { poll_interval_seconds: null },
      literature_tools: {
        openalex: { timeout_seconds: null, min_interval_seconds: null },
        crossref: { timeout_seconds: null, min_interval_seconds: null },
        semantic_scholar: { timeout_seconds: null, min_interval_seconds: null },
        max_results_per_search: null,
      },
    });
    dirs.set(max, dir);
  }
});

afterAll(() => {
  clearConfigCache();
  for (const dir of dirs.values()) removeDir(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Recorder {
  deps: StageRunners;
  starts: StartAttemptParams[];
  ends: EndAttemptParams[];
  finishes: FinishRunParams[];
  interrupts: OpenInterruptParams[];
}

function recorder(): Recorder {
  const r: Recorder = {
    starts: [],
    ends: [],
    finishes: [],
    interrupts: [],
    deps: undefined as unknown as StageRunners,
  };
  let counter = 0;
  r.deps = {
    async startAttempt(p) {
      r.starts.push(p);
      counter += 1;
      return { result: "applied", attemptId: `attempt-${counter}` };
    },
    async endAttempt(p) {
      r.ends.push(p);
      return "applied";
    },
    async openInterrupt(p) {
      r.interrupts.push(p);
      return "applied";
    },
    async abandonRun() {
      return "applied";
    },
    async finishRun(p) {
      r.finishes.push(p);
      return "applied";
    },
    async appendConfigSnapshot() {
      return "applied";
    },
    async heartbeat() {
      return "applied";
    },
    async readCancelRequested() {
      return false;
    },
  };
  return r;
}

const historyArb = fc.array(fc.constantFrom("failed", "asked", "abandoned"), {
  maxLength: 8,
});

describe("Feature: pipeline-skeleton retry accounting", () => {
  // Feature: pipeline-skeleton, Property 4: Only failed attempts count toward the attempt limit
  // Validates: Requirements 9.2, 9.3, 9.8, 16.4
  it("Property 4: only failed attempts count toward the attempt limit", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...MAX_ATTEMPT_VALUES),
        historyArb,
        fc.integer({ min: 0, max: 8 }),
        async (maxAttempts, statuses, failuresBeforeAsk) => {
          let calls = 0;
          vi.spyOn(STAGE_REGISTRY.interviewer, "run").mockImplementation(
            async () => {
              calls += 1;
              if (calls <= failuresBeforeAsk) {
                throw new Error("TEST ONLY scripted failure");
              }
              return {
                kind: "ask",
                question: "TEST ONLY question",
                options: null,
              };
            },
          );

          const history: AttemptRecord[] = statuses.map((status) => ({
            stage: "interviewer",
            loopRound: 0,
            status,
          }));
          const priorFailed = statuses.filter((s) => s === "failed").length;
          const run: ClaimedRun = {
            runId: "TEST ONLY run",
            creatorRole: "scientist",
            resumeState: initialResumeState("TEST ONLY request", "scientist"),
            pendingInterrupt: null,
            attemptHistory: history,
            recordedValues: [],
            claimHashes: null,
            configOptions: { configDir: dirs.get(maxAttempts) as string },
          };
          clearConfigCache();
          const rec = recorder();
          await runClaimedRun(run, rec.deps, new AbortController().signal);

          // The failed attempt that reaches the limit is the last one run; at
          // least one attempt always runs after a claim.
          const allowed = Math.max(1, maxAttempts - priorFailed);
          const exhausted = failuresBeforeAsk >= allowed;
          const expectedRuns = exhausted ? allowed : failuresBeforeAsk + 1;

          expect(rec.starts).toHaveLength(expectedRuns);
          // Attempt numbers count every earlier attempt (any status).
          rec.starts.forEach((s, i) => {
            expect(s.attempt).toBe(statuses.length + i + 1);
          });
          const failedEnds = rec.ends.filter((e) => e.status === "failed");
          expect(failedEnds).toHaveLength(
            exhausted ? expectedRuns : failuresBeforeAsk,
          );
          if (exhausted) {
            expect(rec.interrupts).toHaveLength(0);
            expect(rec.finishes).toHaveLength(1);
            expect(rec.finishes[0].status).toBe("failed");
            expect(rec.finishes[0].failureReason).toEqual({
              code: "attempts_exhausted",
              copy_key: "pipeline_run.failed_attempts",
              stage: "interviewer",
            });
          } else {
            expect(rec.finishes).toHaveLength(0);
            expect(rec.interrupts).toHaveLength(1);
          }
          vi.restoreAllMocks();
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("example: asked and abandoned history do not use up attempts", async () => {
    vi.spyOn(STAGE_REGISTRY.interviewer, "run").mockRejectedValue(
      new Error("TEST ONLY scripted failure"),
    );
    const run: ClaimedRun = {
      runId: "TEST ONLY run",
      creatorRole: "business",
      resumeState: initialResumeState("TEST ONLY request", "business"),
      pendingInterrupt: null,
      attemptHistory: ["asked", "abandoned", "abandoned"].map((status) => ({
        stage: "interviewer" as const,
        loopRound: 0,
        status,
      })),
      recordedValues: [],
      claimHashes: null,
      configOptions: { configDir: dirs.get(2) as string },
    };
    clearConfigCache();
    const rec = recorder();
    await runClaimedRun(run, rec.deps, new AbortController().signal);
    expect(rec.starts.map((s) => s.attempt)).toEqual([4, 5]);
    expect(rec.finishes[0].failureReason?.code).toBe("attempts_exhausted");
  });
});
