// Feature: agent-foundation
/**
 * Property tests for the Decision_Helper pieces (design "Correctness
 * Properties"). Property 10 (task 9.7) is appended to this file as a further
 * `describe` block inside the outer `describe`.
 *
 * Property 9 exercises the pure classifier `isForcedToolChoiceRejection`
 * with generated errors and observations. No model, network or config file
 * is used.
 *
 * fast-check names used (`fc.constantFrom`, `fc.oneof`, `fc.record`,
 * `fc.array`, `fc.string`, `fc.boolean`, `fc.option`, `fc.assert`,
 * `fc.property`, `fc.pre`) are from the installed fast-check API.
 * `ModelError`, `MaxTokensError`, `ModelThrottledError`, `ModelNetworkError`,
 * `ContextWindowOverflowError` and `Message` were checked against the
 * installed SDK `.d.ts` files.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY) so
 * failures reproduce.
 */
import {
  ContextWindowOverflowError,
  MaxTokensError,
  Message,
  ModelError,
  ModelNetworkError,
  ModelThrottledError,
  type StopReason,
} from "@strands-agents/sdk";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { UNCERTAIN_VALUE, type Criterion } from "../decision/criterion";
import { buildFallbackSchema } from "../decision/fallback";
import {
  isForcedToolChoiceRejection,
  type StreamObservation,
} from "../decision/observe";
import { ModelTimeoutError } from "../models/bounded-model";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const PARAMS = { seed: SEED, numRuns: NUM_RUNS } as const;

describe("agent-foundation decision helper properties", () => {
  // Feature: agent-foundation, Property 9: Forced_Tool_Choice_Rejection is recognised by class and shape only
  // **Validates: Requirements 5.11, 5.12, 6.1**
  describe("Property 9: Forced_Tool_Choice_Rejection is recognised by class and shape only", () => {
    const STOP_REASONS: readonly StopReason[] = [
      "endTurn",
      "toolUse",
      "maxTokens",
      "contentFiltered",
      "guardrailIntervened",
      "stopSequence",
      "refusal",
      "cancelled",
      "limitStructuredOutputAttempts",
    ];

    // TEST ONLY names; no real tool names.
    const toolName = fc.constantFrom("tool_a", "tool_b", "tool_c");

    const observation: fc.Arbitrary<StreamObservation> = fc.record({
      forcedToolName: fc.option(toolName, { nil: null }),
      toolUseNames: fc.array(toolName, { maxLength: 4 }),
      stopReason: fc.option(fc.constantFrom(...STOP_REASONS), { nil: null }),
      usage: fc.constant(null),
      completed: fc.boolean(),
    });

    const modelErrors: fc.Arbitrary<(message: string) => unknown> =
      fc.constantFrom(
        (m: string) => new ModelError(m),
        (m: string) => new ModelThrottledError(m),
        (m: string) => new ModelNetworkError(m),
        (m: string) => new ContextWindowOverflowError(m),
        (m: string) =>
          new MaxTokensError(
            m,
            new Message({ role: "assistant", content: [] }),
          ),
        (m: string) =>
          new ModelTimeoutError({ kind: "stage", stage: "interviewer" }, m, 1),
      );

    const nonModelErrors: fc.Arbitrary<(message: string) => unknown> =
      fc.constantFrom(
        (m: string) => new Error(m),
        (m: string) => new TypeError(m),
        (m: string) => m,
        (m: string) => ({ message: m }),
        () => null,
        () => undefined,
        () => 42,
      );

    function expected(error: unknown, obs: StreamObservation): boolean {
      return (
        !(error instanceof ModelError) &&
        obs.completed &&
        obs.forcedToolName !== null &&
        !obs.toolUseNames.includes(obs.forcedToolName) &&
        (obs.stopReason === "endTurn" || obs.stopReason === "toolUse")
      );
    }

    it("returns true exactly when the class and shape conditions hold", () => {
      fc.assert(
        fc.property(
          fc.oneof(modelErrors, nonModelErrors),
          fc.string(),
          observation,
          (make, message, obs) => {
            const error = make(message);
            expect(isForcedToolChoiceRejection(error, obs)).toBe(
              expected(error, obs),
            );
          },
        ),
        PARAMS,
      );
    });

    it("returns false for every ModelError, even when the shape qualifies", () => {
      fc.assert(
        fc.property(
          modelErrors,
          fc.string(),
          toolName,
          fc.constantFrom<StopReason>("endTurn", "toolUse"),
          (make, message, forced, stopReason) => {
            const obs: StreamObservation = {
              forcedToolName: forced,
              toolUseNames: [],
              stopReason,
              usage: null,
              completed: true,
            };
            expect(isForcedToolChoiceRejection(make(message), obs)).toBe(false);
          },
        ),
        PARAMS,
      );
    });

    it("returns true for a non-ModelError with a qualifying shape", () => {
      fc.assert(
        fc.property(
          nonModelErrors,
          fc.string(),
          toolName,
          fc.array(toolName, { maxLength: 4 }),
          fc.constantFrom<StopReason>("endTurn", "toolUse"),
          (make, message, forced, used, stopReason) => {
            fc.pre(!used.includes(forced));
            const obs: StreamObservation = {
              forcedToolName: forced,
              toolUseNames: used,
              stopReason,
              usage: null,
              completed: true,
            };
            expect(isForcedToolChoiceRejection(make(message), obs)).toBe(true);
          },
        ),
        PARAMS,
      );
    });

    it("does not change when the error message text changes", () => {
      fc.assert(
        fc.property(
          fc.oneof(modelErrors, nonModelErrors),
          fc.string(),
          fc.string(),
          observation,
          (make, messageA, messageB, obs) => {
            expect(isForcedToolChoiceRejection(make(messageA), obs)).toBe(
              isForcedToolChoiceRejection(make(messageB), obs),
            );
          },
        ),
        PARAMS,
      );
    });
  });

  // Feature: agent-foundation, Property 10: The fallback schema accepts exactly one allowed choice
  // **Validates: Requirements 6.2, 6.3**
  // Scope: the pure schema only. The conversion step lives in runFallback,
  // which needs a model call and is covered by example tests, not here.
  describe("Property 10: The fallback schema accepts exactly one allowed choice", () => {
    // TEST ONLY fixture text.
    const KEY = "test_key";
    const QUESTION = "test question";

    const choiceText = fc
      .string({ minLength: 1, maxLength: 12 })
      .filter((s) => s.trim() !== "" && s !== UNCERTAIN_VALUE);

    const customChoices: fc.Arbitrary<readonly [string, ...string[]]> = fc
      .uniqueArray(choiceText, { minLength: 1, maxLength: 6 })
      .map((list) => list as unknown as readonly [string, ...string[]]);

    const criterion: fc.Arbitrary<Criterion> = fc
      .record({
        choices: fc.oneof(fc.constant("boolean" as const), customChoices),
        allowUncertain: fc.boolean(),
      })
      .map(({ choices, allowUncertain }) => ({
        key: KEY,
        question: QUESTION,
        choices,
        allowUncertain,
      }));

    function accepted(c: Criterion): string[] {
      const base = c.choices === "boolean" ? ["true", "false"] : [...c.choices];
      return c.allowUncertain ? [...base, UNCERTAIN_VALUE] : base;
    }

    it("accepts { answer } exactly for each allowed value", () => {
      fc.assert(
        fc.property(criterion, fc.string(), (c, candidate) => {
          const schema = buildFallbackSchema(c);
          const allowed = accepted(c);
          for (const value of allowed) {
            expect(schema.safeParse({ answer: value }).success).toBe(true);
          }
          expect(schema.safeParse({ answer: candidate }).success).toBe(
            allowed.includes(candidate),
          );
        }),
        PARAMS,
      );
    });

    it("rejects every non-string answer", () => {
      fc.assert(
        fc.property(
          criterion,
          fc.oneof(
            fc.integer(),
            fc.boolean(),
            fc.constant(null),
            fc.constant(undefined),
            fc.array(fc.string(), { maxLength: 3 }),
            fc.dictionary(fc.string(), fc.string(), { maxKeys: 2 }),
          ),
          (c, value) => {
            expect(
              buildFallbackSchema(c).safeParse({ answer: value }).success,
            ).toBe(false);
          },
        ),
        PARAMS,
      );
    });

    it("rejects a missing answer and non-object input", () => {
      fc.assert(
        fc.property(
          criterion,
          fc.oneof(
            fc.string(),
            fc.integer(),
            fc.constant(null),
            fc.constant(undefined),
          ),
          (c, value) => {
            const schema = buildFallbackSchema(c);
            expect(schema.safeParse({}).success).toBe(false);
            expect(schema.safeParse(value).success).toBe(false);
          },
        ),
        PARAMS,
      );
    });

    it("rejects objects with extra keys", () => {
      fc.assert(
        fc.property(
          criterion,
          fc
            .string({ minLength: 1 })
            .filter((k) => k !== "answer" && k !== "reason"),
          fc.string(),
          (c, extraKey, extraValue) => {
            const schema = buildFallbackSchema(c);
            const value = accepted(c)[0];
            expect(
              schema.safeParse({ answer: value, [extraKey]: extraValue })
                .success,
            ).toBe(false);
          },
        ),
        PARAMS,
      );
    });

    it("accepts an optional string reason exactly when allowUncertain is true", () => {
      fc.assert(
        fc.property(criterion, fc.string(), (c, reason) => {
          const schema = buildFallbackSchema(c);
          const value = accepted(c)[0];
          expect(schema.safeParse({ answer: value, reason }).success).toBe(
            c.allowUncertain,
          );
          if (c.allowUncertain) {
            expect(
              schema.safeParse({ answer: UNCERTAIN_VALUE, reason }).success,
            ).toBe(true);
            expect(schema.safeParse({ answer: value, reason: 1 }).success).toBe(
              false,
            );
          }
        }),
        PARAMS,
      );
    });
  });
});
