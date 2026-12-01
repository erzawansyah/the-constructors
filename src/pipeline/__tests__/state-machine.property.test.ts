/**
 * Property test for the Run_State_Machine (pipeline-skeleton task 5.2).
 *
 * Property 1: the state machine accepts exactly the allowed transitions.
 * The expected table below is written from Requirement 2.1 and is independent
 * of the implementation's table.
 *
 * fast-check names used (fc.assert, fc.property, fc.constantFrom) were checked
 * against the installed fast-check 4.x types.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  nextStatus,
  RunTransitionError,
  type RunStatus,
  type RunTransition,
  type TransitionContext,
} from "../state-machine";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const STATUSES: readonly RunStatus[] = [
  "queued",
  "running",
  "awaiting_input",
  "succeeded",
  "failed",
  "cancelled",
];
const TRANSITIONS: readonly RunTransition[] = [
  "claim",
  "ask",
  "answer",
  "complete",
  "fail",
  "cancel",
  "abandon",
  "early_end",
];
const CONTEXTS: readonly TransitionContext["by"][] = ["worker", "answer_rpc", "creator"];
const TERMINAL: readonly RunStatus[] = ["succeeded", "failed", "cancelled"];

/** Requirement 2.1 as (from -> to) pairs, each with the transitions that realise it. */
const ALLOWED: ReadonlyArray<{
  from: RunStatus;
  to: RunStatus;
  via: RunTransition[];
  answerRpcOnly?: boolean;
}> = [
  { from: "queued", to: "running", via: ["claim"] },
  { from: "queued", to: "cancelled", via: ["cancel"] },
  { from: "running", to: "awaiting_input", via: ["ask"] },
  { from: "running", to: "succeeded", via: ["complete", "early_end"] },
  { from: "running", to: "failed", via: ["fail"] },
  { from: "running", to: "cancelled", via: ["cancel"] },
  { from: "running", to: "queued", via: ["abandon"] },
  { from: "awaiting_input", to: "queued", via: ["answer"], answerRpcOnly: true },
  { from: "awaiting_input", to: "cancelled", via: ["cancel"] },
];

function expected(
  from: RunStatus,
  transition: RunTransition,
  by: TransitionContext["by"],
): RunStatus | null {
  for (const row of ALLOWED) {
    if (row.from === from && row.via.includes(transition)) {
      if (row.answerRpcOnly && by !== "answer_rpc") return null;
      return row.to;
    }
  }
  return null;
}

const statusArb = fc.constantFrom(...STATUSES);
const transitionArb = fc.constantFrom(...TRANSITIONS);
const contextArb = fc.constantFrom(...CONTEXTS);

const PARAMS = { seed: SEED, numRuns: NUM_RUNS } as const;

describe("pipeline-skeleton Run_State_Machine properties", () => {
  // Feature: pipeline-skeleton, Property 1: The state machine accepts exactly the allowed transitions
  it("accepts exactly the transitions of Requirement 2.1 and rejects every other", () => {
    fc.assert(
      fc.property(statusArb, transitionArb, contextArb, (from, transition, by) => {
        const want = expected(from, transition, by);
        if (want === null) {
          expect(() => nextStatus(from, transition, { by })).toThrow(RunTransitionError);
        } else {
          expect(nextStatus(from, transition, { by })).toBe(want);
        }
      }),
      PARAMS,
    );
  });

  // Feature: pipeline-skeleton, Property 1: The state machine accepts exactly the allowed transitions
  it("keeps every Terminal_Status final", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TERMINAL),
        transitionArb,
        contextArb,
        (from, transition, by) => {
          expect(() => nextStatus(from, transition, { by })).toThrow(RunTransitionError);
        },
      ),
      PARAMS,
    );
  });

  // Feature: pipeline-skeleton, Property 1: The state machine accepts exactly the allowed transitions
  it("yields queued from running only through abandon, and from awaiting_input only through answer by the answer RPC", () => {
    fc.assert(
      fc.property(statusArb, transitionArb, contextArb, (from, transition, by) => {
        let result: RunStatus | null = null;
        try {
          result = nextStatus(from, transition, { by });
        } catch (error) {
          expect(error).toBeInstanceOf(RunTransitionError);
        }
        if (result === "queued" && from === "running") {
          expect(transition).toBe("abandon");
        }
        if (result === "queued" && from === "awaiting_input") {
          expect(transition).toBe("answer");
          expect(by).toBe("answer_rpc");
        }
      }),
      PARAMS,
    );
  });
});
