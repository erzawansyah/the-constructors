// Feature: ui-shell, Property 11: Submit arguments never carry a user agent
/**
 * Property 11 (Requirement 8.7). For any token, any answers object and any
 * start/end timestamps (milliseconds) with start <= end, `buildSubmitArgs`
 * returns `p_user_agent === null` and a `p_completion_time` that is a
 * non-negative integer equal to the elapsed whole seconds.
 *
 * The oracle for whole seconds does not reuse the implementation formula: it
 * requires s * 1000 <= elapsed < (s + 1) * 1000 for the returned s. Elapsed
 * times are drawn freely or near a multiple of 1000 ms (offset -2..+2) so the
 * second boundaries are hit often, and zero elapsed time is included. Start
 * timestamps are either integers (Date.now()-like) or fractional values
 * (performance.now()-like). The result must hold exactly the four RPC keys,
 * so no user agent can travel under another name.
 *
 * Tokens, answers and timestamps are TEST ONLY generated data.
 * Seed: fixed at 20260111 (TEST ONLY) so failures reproduce.
 * fast-check arbitraries used (verified in node_modules/fast-check types):
 * fc.string, fc.dictionary, fc.integer, fc.nat, fc.double, fc.oneof,
 * fc.constantFrom, fc.tuple.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSubmitArgs } from "../submission";

const SEED = 20260111; // TEST ONLY
const NUM_RUNS = 500; // TEST ONLY

/** TEST ONLY: up to ~10 years after the epoch origin of 2020, in ms. */
const MAX_START_MS = 1_577_836_800_000 + 10 * 365 * 24 * 3600 * 1000;

const startArb = fc.oneof(
  fc.integer({ min: 0, max: MAX_START_MS }),
  fc.double({ min: 0, max: 1e7, noNaN: true, noDefaultInfinity: true }),
);

/** TEST ONLY elapsed milliseconds, biased toward whole-second boundaries. */
const elapsedArb = fc.oneof(
  fc.constant(0),
  fc.nat({ max: 3 * 3600 * 1000 }),
  fc
    .tuple(fc.nat({ max: 7200 }), fc.integer({ min: -2, max: 2 }))
    .map(([seconds, offset]) => Math.max(0, seconds * 1000 + offset)),
);

/** TEST ONLY answers object: item id -> numeric option value. */
const answersArb = fc.dictionary(
  fc.string({ minLength: 1, maxLength: 12 }),
  fc.integer({ min: -10, max: 10 }),
  { maxKeys: 30 },
);

const tokenArb = fc.string({ maxLength: 64 });

describe("Feature: ui-shell, Property 11: Submit arguments never carry a user agent", () => {
  it("returns p_user_agent null and the elapsed whole seconds for start <= end", () => {
    fc.assert(
      fc.property(
        tokenArb,
        answersArb,
        startArb,
        elapsedArb,
        (token, answers, startedAt, elapsedMs) => {
          const endedAt = startedAt + elapsedMs;
          fc.pre(endedAt >= startedAt && Number.isFinite(endedAt));
          const elapsed = endedAt - startedAt;

          const args = buildSubmitArgs(token, answers, startedAt, endedAt);

          expect(args.p_user_agent).toBeNull();
          expect(Object.keys(args).sort()).toEqual([
            "p_answers",
            "p_completion_time",
            "p_token",
            "p_user_agent",
          ]);
          expect(args.p_token).toBe(token);
          expect(args.p_answers).toEqual(answers);

          const seconds = args.p_completion_time;
          expect(Number.isInteger(seconds)).toBe(true);
          expect(seconds).toBeGreaterThanOrEqual(0);
          expect(seconds * 1000).toBeLessThanOrEqual(elapsed);
          expect(elapsed).toBeLessThan((seconds + 1) * 1000);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
