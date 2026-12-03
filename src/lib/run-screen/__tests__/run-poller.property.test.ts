/**
 * run-screen property tests for the Run_Poller (design "Correctness Properties").
 * Properties 3 and 4 live here.
 *
 * fast-check API checked against the installed fast-check 4.11.0 types
 * (lib/cjs/fast-check.d.ts): fc.assert, fc.property, fc.constantFrom, fc.string,
 * fc.oneof, fc.record, fc.array, fc.nat, fc.constant, fc.asyncProperty.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createPollLoop, type PollOutcome } from "../run-poller";

import type { RunStatus } from "@/pipeline/state-machine";
import {
  isTerminalStatus,
  RUN_STATUSES,
  type RunScreenView,
  shouldStopPolling,
  TERMINAL_RUN_STATUSES,
} from "../view";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS };

// The spec states the terminal set literally, independent of view.ts.
const EXPECTED_TERMINAL: readonly string[] = [
  "succeeded",
  "failed",
  "cancelled",
];

// Arbitrary statuses: every real one, free strings, and names that collide with
// Object.prototype members or near-miss spellings of real statuses.
const anyStatusArb = fc.oneof(
  fc.constantFrom<string>(...RUN_STATUSES),
  fc.string(),
  fc.constantFrom(
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "",
    "Succeeded",
    "FAILED",
    " cancelled",
    "succeeded ",
    "canceled",
    "awaiting-input",
  ),
);

describe("Run_Poller stop decision", () => {
  // Feature: run-screen, Property 3: Poll stop decision
  // Validates: Requirements 6.2, 6.3, 15.2
  it("Property 3: shouldStopPolling and isTerminalStatus are true exactly for succeeded, failed, cancelled", () => {
    fc.assert(
      fc.property(fc.constantFrom<RunStatus>(...RUN_STATUSES), (status) => {
        const expected = EXPECTED_TERMINAL.includes(status);
        expect(shouldStopPolling(status)).toBe(expected);
        expect(isTerminalStatus(status)).toBe(expected);
      }),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 3: Poll stop decision
  // Validates: Requirements 6.2, 6.3, 15.2
  it("Property 3: over arbitrary status strings the decision is true only for the three terminal names", () => {
    fc.assert(
      fc.property(anyStatusArb, (status) => {
        const expected = EXPECTED_TERMINAL.includes(status);
        expect(shouldStopPolling(status as RunStatus)).toBe(expected);
        expect(isTerminalStatus(status as RunStatus)).toBe(expected);
      }),
      PARAMS,
    );
  });

  it("the exported terminal list equals the three terminal statuses", () => {
    expect([...TERMINAL_RUN_STATUSES].sort()).toEqual(
      [...EXPECTED_TERMINAL].sort(),
    );
  });
});

// ---------------------------------------------------------------------------
// Property 4: Poll loop behavior
// ---------------------------------------------------------------------------

const INTERVAL_MS = 7000; // TEST ONLY: no configured meaning

type Step =
  | { kind: "view"; status: RunStatus; yields: number }
  | { kind: "not_found" | "reload" | "error" | "throw"; yields: number };

const yieldsArb = fc.nat({ max: 3 });
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("view" as const),
    status: fc.constantFrom<RunStatus>(...RUN_STATUSES),
    yields: yieldsArb,
  }),
  fc.record({
    kind: fc.constantFrom(
      "not_found" as const,
      "reload" as const,
      "error" as const,
      "throw" as const,
    ),
    yields: yieldsArb,
  }),
);
// Non-ending steps only: non-terminal views and errors.
const nonEndingStepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("view" as const),
    status: fc.constantFrom<RunStatus>("queued", "running", "awaiting_input"),
    yields: yieldsArb,
  }),
  fc.record({
    kind: fc.constantFrom("error" as const, "throw" as const),
    yields: yieldsArb,
  }),
);

function viewFor(status: RunStatus): RunScreenView {
  return {
    status,
    currentStage: null,
    stubCoverage: "none",
    preparingNextQuestion: false,
    brief: null,
    stages: [],
    openQuestion: null,
    terminal: null,
  };
}

function outcomeOf(step: Step): PollOutcome {
  switch (step.kind) {
    case "view":
      return { kind: "view", view: viewFor(step.status) };
    case "throw":
      return { kind: "error" };
    default:
      return { kind: step.kind };
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

/** Hand-written fake scheduler plus a poll whose settlement the test controls. */
function harness(steps: Step[]) {
  const timers: {
    fn: () => void;
    ms: number;
    cancelled: boolean;
    fired: boolean;
  }[] = [];
  const received: PollOutcome[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let polls = 0;
  let pending: {
    resolve: (o: PollOutcome) => void;
    reject: (e: Error) => void;
  } | null = null;

  const loop = createPollLoop({
    intervalMs: INTERVAL_MS,
    schedule: (fn, ms) => {
      const t = { fn, ms, cancelled: false, fired: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    poll: () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      polls++;
      return new Promise<PollOutcome>((resolve, reject) => {
        pending = { resolve, reject };
      });
    },
    onOutcome: (o) => received.push(o),
  });

  const active = () => timers.filter((t) => !t.cancelled && !t.fired);

  /** Fire the active timer, then settle the poll it started with steps[index]. */
  async function fireAndSettle(
    index: number,
    beforeSettle?: () => void,
  ): Promise<void> {
    const t = active()[0];
    t.fired = true;
    t.fn();
    await flush();
    beforeSettle?.();
    const step = steps[index];
    for (let i = 0; i < step.yields; i++) await Promise.resolve();
    inFlight--;
    const p = pending!;
    if (step.kind === "throw") p.reject(new Error("TEST ONLY poll failure"));
    else p.resolve(outcomeOf(step));
    await flush();
  }

  return {
    loop,
    timers,
    received,
    active,
    fireAndSettle,
    get polls() {
      return polls;
    },
    get maxInFlight() {
      return maxInFlight;
    },
  };
}

describe("Run_Poller poll loop", () => {
  // Feature: run-screen, Property 4: Poll loop behavior
  // Validates: Requirements 6.1, 6.2, 6.3, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8
  it("Property 4: follows the outcome sequence, one poll at a time, scheduling only after each settles", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(stepArb, { minLength: 1, maxLength: 12 }),
        async (steps) => {
          const h = harness(steps);
          h.loop.start();

          // First poll only after the interval: scheduled once, nothing polled yet.
          expect(h.polls).toBe(0);
          expect(h.timers).toHaveLength(1);
          expect(h.timers[0].ms).toBe(INTERVAL_MS);

          const expected: PollOutcome[] = [];
          let ended = false;
          let consumed = 0;
          for (let i = 0; i < steps.length && !ended; i++) {
            expect(h.active()).toHaveLength(1);
            await h.fireAndSettle(i, () => {
              // In flight: the next timer is not scheduled yet.
              expect(h.active()).toHaveLength(0);
              expect(h.timers).toHaveLength(consumed + 1);
              expect(h.polls).toBe(consumed + 1);
            });
            consumed++;
            const o = outcomeOf(steps[i]);
            expected.push(o);
            if (
              o.kind === "view"
                ? shouldStopPolling(o.view.status)
                : o.kind !== "error"
            )
              ended = true;
          }

          expect(h.maxInFlight).toBe(1);
          expect(h.received).toEqual(expected);
          expect(h.polls).toBe(consumed);
          if (ended) {
            // terminal view, not_found, reload: no further timer
            expect(h.active()).toHaveLength(0);
            expect(h.timers).toHaveLength(consumed);
          } else {
            // non-terminal view or error: exactly one more timer
            expect(h.active()).toHaveLength(1);
            expect(h.timers).toHaveLength(consumed + 1);
            expect(h.timers[consumed].ms).toBe(INTERVAL_MS);
            h.loop.stop();
            expect(h.active()).toHaveLength(0);
            expect(h.timers[consumed].cancelled).toBe(true);
          }
        },
      ),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 4: Poll loop behavior
  // Validates: Requirements 6.1, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8
  it("Property 4: stop() during an in-flight poll ignores the late response and schedules nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(nonEndingStepArb, { minLength: 1, maxLength: 8 }),
        fc.nat({ max: 7 }),
        async (steps, k0) => {
          const k = k0 % steps.length;
          const h = harness(steps);
          h.loop.start();
          for (let i = 0; i < k; i++) await h.fireAndSettle(i);
          const before = h.received.length;
          const timersBefore = h.timers.length;
          await h.fireAndSettle(k, () => h.loop.stop());
          expect(h.received).toHaveLength(before);
          expect(h.timers).toHaveLength(timersBefore);
          expect(h.active()).toHaveLength(0);
          expect(h.maxInFlight).toBe(1);
          h.loop.start(); // a stopped loop never restarts
          expect(h.timers).toHaveLength(timersBefore);
        },
      ),
      PARAMS,
    );
  });

  // Feature: run-screen, Property 4: Poll loop behavior
  // Validates: Requirements 6.1, 6.11
  it("Property 4: stop() before the first poll cancels the timer and nothing is ever polled", () => {
    const h = harness([]);
    h.loop.start();
    h.loop.stop();
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].cancelled).toBe(true);
    expect(h.polls).toBe(0);
    expect(h.received).toHaveLength(0);
  });
});
