/**
 * Property tests for the pure turn planner `planTurn` (interviewer-agent
 * design, Properties 6 to 8). Property 6 (task 9.8) is the first block.
 * Properties 7 and 8 (tasks 9.9, 9.10) are appended as further top-level
 * `describe` blocks and reuse `SEED`, `PARAMS`, `NOT_NEEDED_GATE` and the
 * arbitraries of the shared section.
 *
 * Fast-check names verified against node_modules/fast-check/lib/fast-check.d.ts
 * (4.x): fc.assert, fc.property, fc.shuffledSubarray, fc.constantFrom,
 * fc.oneof, fc.constant, fc.string, fc.integer, fc.tuple, fc.array.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed
 * of the existing property tests in src/agents/__tests__/.
 */
import { Uncertain } from "@strands-agents/sdk";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { BRIEF_CHECKLIST_IDS } from "../brief-schema";
import type { ConversationRecord, ConversationTurn } from "../conversation";
import {
  gateState,
  iterationCount,
  planRevise,
  planTurn,
  type GateState,
  type Step,
} from "../plan";
import type { ChecklistId } from "../purpose";

// ---------------------------------------------------------------------------
// Shared section (reused by Properties 7 and 8)
// ---------------------------------------------------------------------------

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const MAX_BOUND = 12; // TEST ONLY: upper end of generated bounds

const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;

/** A gate that needs no question: the classification is non clinical. */
const NOT_NEEDED_GATE: GateState = { kind: "none" };

type KnownAnswer = boolean | Uncertain;

/** Non-empty Checklist: any subset of the ids in any order. */
const checklistArb: fc.Arbitrary<ChecklistId[]> = fc.shuffledSubarray(
  [...BRIEF_CHECKLIST_IDS],
  { minLength: 1 },
);

const answerArb: fc.Arbitrary<KnownAnswer> = fc.oneof(
  fc.constant(true),
  fc.constant(false),
  fc.constant(null).map(() => new Uncertain()),
  fc.string().map((reason) => new Uncertain(reason)),
);

/** A Checklist with one Known_Decision answer per item. */
const checklistWithAnswersArb: fc.Arbitrary<{
  checklist: ChecklistId[];
  known: Map<ChecklistId, KnownAnswer>;
}> = checklistArb.chain((checklist) =>
  fc
    .array(answerArb, {
      minLength: checklist.length,
      maxLength: checklist.length,
    })
    .map((answers) => ({
      checklist,
      known: new Map(checklist.map((id, i) => [id, answers[i]] as const)),
    })),
);

const boundArb = fc.integer({ min: 1, max: MAX_BOUND });

// Feature: interviewer-agent, Property 6: The Stop_Rule exits exactly when every item is known
describe("interviewer-agent plan properties: Stop_Rule", () => {
  /**
   * **Validates: Requirements 3.2, 4.5, 4.7, 4.8, 4.9, 4.12, 5.9**
   */
  it("Property 6: build_brief exactly when every answer is true; otherwise the first not-known item or the bound failure", () => {
    fc.assert(
      fc.property(
        checklistWithAnswersArb,
        boundArb,
        fc.integer({ min: 0, max: 2 * MAX_BOUND }),
        fc.constantFrom("non_clinical" as const, null),
        ({ checklist, known }, bound, count, classification) => {
          const step = planTurn({
            checklist,
            known,
            classification,
            gate: NOT_NEEDED_GATE,
            iterationCount: count,
            bound,
          });

          const notKnown = checklist.filter((id) => known.get(id) !== true);

          if (notKnown.length === 0) {
            expect(step).toEqual({ kind: "build_brief" });
            return;
          }
          // An Uncertain or false answer never yields a brief.
          expect(step.kind).not.toBe("build_brief");
          if (count >= bound) {
            expect(step).toEqual({ kind: "bound_failure", notKnown });
          } else {
            expect(step).toEqual({ kind: "ask_question", item: notKnown[0] });
          }
        },
      ),
      PARAMS,
    );
  });
});

// Feature: interviewer-agent, Property 7: The clinical gate is asked exactly for clinical or Uncertain
describe("interviewer-agent plan properties: clinical gate", () => {
  /** Classification answers: clinical, non_clinical or an Uncertain instance. */
  const classificationArb: fc.Arbitrary<
    "clinical" | "non_clinical" | Uncertain
  > = fc.oneof(
    fc.constantFrom("clinical" as const, "non_clinical" as const),
    fc.constant(null).map(() => new Uncertain()),
    fc.string().map((reason) => new Uncertain(reason)),
  );

  /**
   * planTurn takes no Creator_Role: the role only changes the gate wording,
   * so the property holds for both roles by construction.
   *
   * **Validates: Requirements 6.3, 6.4, 6.17**
   */
  it("Property 7: ask_gate exactly when the classification is clinical or Uncertain and no gate row exists", () => {
    fc.assert(
      fc.property(
        checklistWithAnswersArb,
        classificationArb,
        boundArb,
        fc.integer({ min: 0, max: 2 * MAX_BOUND }),
        ({ checklist, known }, classification, bound, count) => {
          const step = planTurn({
            checklist,
            known,
            classification,
            gate: NOT_NEEDED_GATE,
            iterationCount: count,
            bound,
          });

          const expectsGate =
            classification === "clinical" ||
            classification instanceof Uncertain;
          expect(step.kind === "ask_gate").toBe(expectsGate);
        },
      ),
      PARAMS,
    );
  });
});

// Feature: interviewer-agent, Property 8: An interview never exceeds its bound and asks the gate at most once
describe("interviewer-agent plan properties: whole interview", () => {
  /** One scripted step: what the model decisions and the Creator answer. */
  const SCRIPT_LENGTH = 2 * MAX_BOUND + 4; // TEST ONLY: more than any interview can use

  type Classification = "clinical" | "non_clinical" | Uncertain | null;

  const classificationArb: fc.Arbitrary<Classification> = fc.oneof(
    fc.constantFrom("clinical" as const, "non_clinical" as const, null),
    fc.constant(null).map(() => new Uncertain()),
    fc.string().map((reason) => new Uncertain(reason)),
  );

  /** Known_Decision answers weighted towards `true` so that some interviews reach build_brief. */
  const weightedAnswerArb: fc.Arbitrary<KnownAnswer> = fc.oneof(
    { weight: 6, arbitrary: fc.constant<KnownAnswer>(true) },
    { weight: 1, arbitrary: fc.constant<KnownAnswer>(false) },
    { weight: 1, arbitrary: answerArb },
  );

  const stepScriptArb = fc.record({
    classification: classificationArb,
    answers: fc.array(weightedAnswerArb, {
      minLength: BRIEF_CHECKLIST_IDS.length,
      maxLength: BRIEF_CHECKLIST_IDS.length,
    }),
    gatePosition: fc.constantFrom(0, 1),
  });

  const interviewArb = fc.record({
    role: fc.constantFrom("scientist" as const, "business" as const),
    bound: boundArb,
    checklist: checklistArb,
    script: fc.array(stepScriptArb, {
      minLength: SCRIPT_LENGTH,
      maxLength: SCRIPT_LENGTH,
    }),
  });

  /**
   * Gate turns carry two stored options and the answer is one of them, as
   * `gateState` requires; Interview_Question turns carry a free-text answer.
   *
   * **Validates: Requirements 2.12, 5.4, 5.5, 5.11, 6.9**
   */
  it("Property 8: at most bound Interview_Questions, at most one gate, and the run ends in build_brief or bound_failure", () => {
    fc.assert(
      fc.property(interviewArb, ({ role, bound, checklist, script }) => {
        const turns: ConversationTurn[] = [];
        const record = (): ConversationRecord => ({
          requestText: "TEST ONLY request",
          creatorRole: role,
          turns,
          constructInUse: "request",
        });

        let ended: Step | null = null;
        let gateAsks = 0;
        let guard = 0;

        while (ended === null) {
          // Every non-final step adds a turn, so the script is never exhausted.
          expect(guard).toBeLessThan(SCRIPT_LENGTH);
          const scripted = script[guard];
          guard += 1;

          const current = record();
          const gate = gateState(current);
          const count = iterationCount(current.turns);

          // Revise_Turn: the latest row is a gate answered with the second option.
          const step: Step =
            gate.kind === "answered" &&
            gate.isLatest &&
            (gate.choice === "cancel" || gate.choice === "revise")
              ? planRevise({ iterationCount: count, bound })
              : planTurn({
                  checklist,
                  known: new Map(
                    BRIEF_CHECKLIST_IDS.map(
                      (id, i) => [id, scripted.answers[i]] as const,
                    ),
                  ),
                  classification: scripted.classification,
                  gate,
                  iterationCount: count,
                  bound,
                });

          switch (step.kind) {
            case "ask_gate": {
              gateAsks += 1;
              const options = ["TEST ONLY first", "TEST ONLY second"];
              turns.push({
                interruptId: `gate-${turns.length}`,
                purpose: { kind: "clinical_gate" },
                question: "TEST ONLY gate",
                options,
                answer: options[scripted.gatePosition],
              });
              break;
            }
            case "ask_question":
            case "ask_revise": {
              const item: ChecklistId =
                step.kind === "ask_question"
                  ? step.item
                  : "construct_definition";
              turns.push({
                interruptId: `question-${turns.length}`,
                purpose: { kind: "interview_question", item },
                question: "TEST ONLY question",
                options: null,
                answer: "TEST ONLY answer",
              });
              break;
            }
            case "build_brief":
            case "bound_failure":
              ended = step;
              break;
          }

          expect(iterationCount(record().turns)).toBeLessThanOrEqual(bound);
        }

        expect(["build_brief", "bound_failure"]).toContain(ended.kind);
        expect(iterationCount(record().turns)).toBeLessThanOrEqual(bound);
        expect(gateAsks).toBeLessThanOrEqual(1);
        expect(
          record().turns.filter((t) => t.purpose.kind === "clinical_gate")
            .length,
        ).toBeLessThanOrEqual(1);
      }),
      PARAMS,
    );
  });
});
