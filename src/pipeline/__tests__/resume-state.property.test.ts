/**
 * Property tests for Resume_State (pipeline-skeleton design, Property 5).
 *
 * fast-check names used (checked against the installed fast-check 4.x types):
 * fc.assert, fc.property, fc.constantFrom, fc.integer, fc.uuid, fc.option,
 * fc.jsonValue, fc.string, fc.record, fc.oneof, fc.double, fc.boolean.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { STAGE_ORDER } from "../registry";
import {
  parseResumeState,
  resumeStateSchema,
  serializeResumeState,
  type ResumeState,
} from "../resume-state";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const DECLARED = [
  "nextStage",
  "loopRound",
  "loopCounts",
  "stageInput",
  "pendingInterruptId",
  "itemWriterInput",
] as const;

const count = fc.integer({ min: 0, max: 1_000_000 });

const validResumeState: fc.Arbitrary<ResumeState> = fc.record({
  nextStage: fc.constantFrom(...STAGE_ORDER),
  loopRound: count,
  loopCounts: fc.record({ panel_revision: count, too_few_items: count }),
  stageInput: fc.jsonValue(),
  pendingInterruptId: fc.option(fc.uuid(), { nil: null }),
  itemWriterInput: fc.option(fc.jsonValue(), { nil: null }),
}) as fc.Arbitrary<ResumeState>;

const secretLikeKey = fc.constantFrom(
  "apiKey",
  "token",
  "env",
  "secret",
  "password",
  "process_env",
  "authorization",
);

const undeclaredKey = fc
  .oneof(secretLikeKey, fc.string({ minLength: 1, maxLength: 20 }))
  .filter(
    (k) => !(DECLARED as readonly string[]).includes(k) && k !== "__proto__",
  );

// Values that are never a valid number, string-enum member, uuid or object.
const wrongTypeValue = fc.oneof(
  fc.boolean(),
  fc.constant([] as unknown),
  fc.double({ noNaN: false }).map((d) => String(d)),
);

describe("pipeline-skeleton Resume_State properties", () => {
  // Feature: pipeline-skeleton, Property 5: Resume_State admits only its declared fields
  // **Validates: Requirements 6.6, 8.10**
  it("accepts every valid state and round-trips it through serialize and parse", () => {
    fc.assert(
      fc.property(validResumeState, (state) => {
        expect(resumeStateSchema.safeParse(state).success).toBe(true);
        const stored = serializeResumeState(state);
        expect(parseResumeState(stored)).toEqual(state);
        expect(parseResumeState(JSON.parse(JSON.stringify(stored)))).toEqual(
          state,
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: pipeline-skeleton, Property 5: Resume_State admits only its declared fields
  // **Validates: Requirements 6.6, 8.10**
  it("rejects a valid state carrying any undeclared top-level key", () => {
    fc.assert(
      fc.property(
        validResumeState,
        undeclaredKey,
        fc.jsonValue(),
        (state, key, value) => {
          const extended = { ...state, [key]: value };
          expect(resumeStateSchema.safeParse(extended).success).toBe(false);
          expect(() => parseResumeState(extended)).toThrow();
          expect(() =>
            serializeResumeState(extended as unknown as ResumeState),
          ).toThrow();
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: pipeline-skeleton, Property 5: Resume_State admits only its declared fields
  // **Validates: Requirements 6.6, 8.10**
  it("rejects an undeclared key inside loopCounts", () => {
    fc.assert(
      fc.property(validResumeState, undeclaredKey, count, (state, key, n) => {
        const bad = {
          ...state,
          loopCounts: { ...state.loopCounts, [key]: n },
        };
        expect(resumeStateSchema.safeParse(bad).success).toBe(false);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: pipeline-skeleton, Property 5: Resume_State admits only its declared fields
  // **Validates: Requirements 6.6, 8.10**
  it("rejects a state with a field of the wrong type, a bad value or a missing field", () => {
    const mutated = fc.tuple(
      validResumeState,
      fc.constantFrom(
        "nextStage",
        "loopRound",
        "loopCounts",
        "pendingInterruptId",
      ),
      wrongTypeValue,
    );
    fc.assert(
      fc.property(mutated, ([state, field, bad]) => {
        const broken = { ...state, [field]: bad };
        expect(resumeStateSchema.safeParse(broken).success).toBe(false);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );

    fc.assert(
      fc.property(
        validResumeState,
        fc.constantFrom("loopRound", "panel_revision", "too_few_items"),
        fc.oneof(
          fc.integer({ min: -1_000_000, max: -1 }),
          fc
            .double({ min: 0.001, max: 1000, noNaN: true })
            .filter((d) => !Number.isInteger(d)),
        ),
        (state, field, badNumber) => {
          const broken =
            field === "loopRound"
              ? { ...state, loopRound: badNumber }
              : {
                  ...state,
                  loopCounts: { ...state.loopCounts, [field]: badNumber },
                };
          expect(resumeStateSchema.safeParse(broken).success).toBe(false);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );

    fc.assert(
      fc.property(
        validResumeState,
        fc.constantFrom("nextStage", "loopRound", "loopCounts"),
        (state, field) => {
          const { [field]: _omitted, ...rest } = state;
          void _omitted;
          expect(resumeStateSchema.safeParse(rest).success).toBe(false);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );

    fc.assert(
      fc.property(
        validResumeState,
        fc
          .string()
          .filter((s) => !(STAGE_ORDER as readonly string[]).includes(s)),
        (state, stage) => {
          expect(
            resumeStateSchema.safeParse({ ...state, nextStage: stage }).success,
          ).toBe(false);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
