/**
 * Property tests for the resume-time answer check (pipeline-skeleton design,
 * Property 8, Requirement 6.10).
 *
 * fast-check names used (checked against the installed fast-check 4.x types,
 * as in resume-state.property.test.ts): fc.assert, fc.asyncProperty,
 * fc.property, fc.array, fc.string, fc.oneof, fc.integer, fc.double,
 * fc.boolean, fc.constant, fc.constantFrom, fc.uuid, fc.record, fc.jsonValue,
 * fc.pre.
 *
 * Fixture values are TEST ONLY and carry no configured meaning. The
 * orchestrator path never reads a config value before the answer check
 * (no claim hashes, no recorded reads), so no config directory is needed.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  checkResumeAnswer,
  runClaimedRun,
  type ClaimedRun,
  type FinishRunParams,
  type StageRunners,
} from "../orchestrator";
import { STAGE_REGISTRY } from "../registry";
import { initialResumeState, parseResumeState } from "../resume-state";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const options = fc.array(fc.string({ maxLength: 12 }), { maxLength: 8 });

/** An answer that is not a member of `opts`: any string outside, or a non-string. */
function outsideAnswer(opts: readonly string[]): fc.Arbitrary<unknown> {
  return fc.oneof(
    fc.string({ maxLength: 12 }).filter((s) => !opts.includes(s)),
    fc.integer(),
    fc.double({ noNaN: true }),
    fc.boolean(),
    fc.constant(null),
    fc.constant(undefined),
    fc.constant({}),
    fc.constant(["x"]),
  );
}

const optionsAndOutsideAnswer = options.chain((opts) =>
  fc.record({ opts: fc.constant(opts), answer: outsideAnswer(opts) }),
);

function buildRun(
  opts: readonly string[] | null,
  answer: unknown,
): ClaimedRun {
  const base = initialResumeState("TEST ONLY request", "scientist");
  const resumeState = parseResumeState({
    ...base,
    pendingInterruptId: "00000000-0000-4000-8000-000000000001",
  });
  return {
    runId: "run-test-only",
    creatorRole: "scientist",
    resumeState,
    pendingInterrupt: { id: "interrupt-test-only", options: opts, answer },
    attemptHistory: [],
    recordedValues: [],
    claimHashes: null,
  };
}

function fakeRunners() {
  const finishRun = vi.fn(
    async (_p: FinishRunParams) => "applied" as const,
  );
  const startAttempt = vi.fn(async () => ({
    result: "applied" as const,
    attemptId: "attempt-test-only",
  }));
  const other = vi.fn(async () => "applied" as const);
  const runners: StageRunners = {
    startAttempt,
    endAttempt: other,
    openInterrupt: other,
    abandonRun: other,
    finishRun,
    appendConfigSnapshot: other,
    heartbeat: other,
    readCancelRequested: async () => false,
  };
  return { runners, finishRun, startAttempt, other };
}

describe("checkResumeAnswer", () => {
  it("Feature: pipeline-skeleton, Property 8: an out-of-options answer is rejected", () => {
    // Validates: Requirements 6.10, 16.11
    fc.assert(
      fc.property(optionsAndOutsideAnswer, ({ opts, answer }) => {
        expect(checkResumeAnswer({ options: opts }, answer)).toBe(false);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("accepts every member of a non-empty option list", () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 12 }), { minLength: 1, maxLength: 8 }),
        fc.nat({ max: 7 }),
        (opts, i) => {
          expect(checkResumeAnswer({ options: opts }, opts[i % opts.length])).toBe(
            true,
          );
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("with no options, rejects only a missing answer", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (answer) => {
        expect(checkResumeAnswer({ options: null }, answer)).toBe(answer !== null);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
    expect(checkResumeAnswer({ options: null }, undefined)).toBe(false);
  });
});

describe("runClaimedRun with an invalid answer on resume", () => {
  it("Feature: pipeline-skeleton, Property 8: fails with unexpected_error and runs no stage", async () => {
    // Validates: Requirements 6.10, 16.11
    const runSpy = vi.spyOn(STAGE_REGISTRY.interviewer, "run");
    try {
      await fc.assert(
        fc.asyncProperty(optionsAndOutsideAnswer, async ({ opts, answer }) => {
          runSpy.mockClear();
          const { runners, finishRun, startAttempt, other } = fakeRunners();

          await runClaimedRun(
            buildRun(opts, answer),
            runners,
            new AbortController().signal,
          );

          // No attempt starts, so no answer reaches the stage.
          expect(startAttempt).not.toHaveBeenCalled();
          expect(runSpy).not.toHaveBeenCalled();
          expect(other).not.toHaveBeenCalled();
          expect(finishRun).toHaveBeenCalledTimes(1);
          const p = finishRun.mock.calls[0][0];
          expect(p.status).toBe("failed");
          expect(p.failureReason).toMatchObject({
            code: "unexpected_error",
            copy_key: "pipeline_run.failed_generic",
          });
          // No raw message or stack in failure_reason.
          expect(JSON.stringify(p.failureReason)).not.toContain("options");
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    } finally {
      runSpy.mockRestore();
    }
  });
});
