/**
 * The Creator's answer to a Theory_Question maps to the alternative the
 * chosen option describes, whatever order the model writes the options in.
 *
 * Feature: literature-agent (Theory_Question answers)
 * Validates: Requirements 10.4, 11.3 (the answered option index is the
 * alternative index used by the framework and the report).
 *
 * Regression: production run f9d355ac. The model listed the options of the
 * "habit" choice in another order than the alternatives; the stored position
 * of the Creator's answer then named the wrong alternative.
 *
 * fast-check names used (fc.assert, fc.property, fc.integer, fc.uniqueArray,
 * fc.string, fc.shuffledSubarray, fc.nat) were checked against the installed
 * node_modules/fast-check/lib/fast-check.d.ts.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20261205 (TEST ONLY).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { deriveQuestionState, type LiteratureInterruptRow } from "../interrupts";
import { formatLiteraturePurpose } from "../purpose";
import {
  optionLabel,
  optionLabels,
  orderedTheoryOptions,
  theoryQuestionSchema,
} from "../schemas";

const SEED = 20261205; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const CHOICE_ID = "tc1"; // TEST ONLY

/** One answered theory row, as the run page stores it. */
function answeredRow(
  options: readonly string[],
  answer: string,
): LiteratureInterruptRow {
  return {
    id: "ir-01",
    stage: "literature",
    question: "TEST ONLY question",
    options,
    answer,
    purpose: formatLiteraturePurpose({
      kind: "theory_choice",
      choiceId: CHOICE_ID,
    }),
    createdAt: "2026-12-05T00:00:00.000Z",
    answeredAt: "2026-12-05T00:01:00.000Z",
  };
}

/** The alternative index stored for the Creator's answer. */
function storedAlternative(options: readonly string[], answer: string): number {
  const state = deriveQuestionState([answeredRow(options, answer)], {
    theory_choices: [{ id: CHOICE_ID }],
  } as never);
  const index = state.theoryAnswers.get(CHOICE_ID);
  if (index === undefined) throw new Error("TEST ONLY: no stored answer");
  return index;
}

/** Model output with the labelled options written in `keyOrder`. */
function modelOutput(
  texts: readonly string[],
  keyOrder: readonly number[],
): unknown {
  return {
    question: "TEST ONLY question",
    options: Object.fromEntries(
      keyOrder.map((i) => [optionLabel(i), texts[i]]),
    ),
  };
}

describe("Theory_Question option order", () => {
  it("maps the chosen option to the alternative it describes, for any key order and wording", () => {
    const caseArb = fc
      .integer({ min: 2, max: 6 })
      .chain((n) =>
        fc.record({
          n: fc.constant(n),
          // The model's own wording of each alternative (distinct).
          texts: fc.uniqueArray(fc.string({ minLength: 1, maxLength: 12 }), {
            minLength: n,
            maxLength: n,
          }),
          // The order the model writes the keys in.
          keyOrder: fc.shuffledSubarray(
            Array.from({ length: n }, (_, i) => i),
            { minLength: n, maxLength: n },
          ),
          chosen: fc.nat({ max: n - 1 }),
        }),
      );
    fc.assert(
      fc.property(caseArb, ({ n, texts, keyOrder, chosen }) => {
        const parsed = theoryQuestionSchema(n).parse(
          modelOutput(texts, keyOrder),
        );
        const stored = orderedTheoryOptions(parsed.options, n);
        // Stored option i is the text written for alternative i.
        expect(stored).toEqual(texts);
        // The Creator picks the text written for alternative `chosen`.
        expect(storedAlternative(stored, texts[chosen])).toBe(chosen);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("regression f9d355ac: choosing 'Regularly used practices' stores alternative 0", () => {
    // TEST ONLY: the three alternatives of the production run, in draft order.
    const texts = ["Regularly used practices", "Automatic habits", "Skills"];
    // The model wrote "Automatic habits" first.
    const parsed = theoryQuestionSchema(3).parse(modelOutput(texts, [1, 0, 2]));
    const stored = orderedTheoryOptions(parsed.options, 3);
    expect(stored).toEqual(texts);
    expect(storedAlternative(stored, "Regularly used practices")).toBe(0);
    expect(storedAlternative(stored, "Automatic habits")).toBe(1);
    expect(storedAlternative(stored, "Skills")).toBe(2);
  });

  it("rejects the old unlabelled list, a missing or extra label, and repeated texts", () => {
    const schema = theoryQuestionSchema(3);
    const q = "TEST ONLY question";
    expect(schema.safeParse({ question: q, options: ["x", "y", "z"] }).success).toBe(false);
    expect(schema.safeParse({ question: q, options: { A: "x", B: "y" } }).success).toBe(false);
    expect(
      schema.safeParse({ question: q, options: { A: "x", B: "y", C: "z", D: "w" } }).success,
    ).toBe(false);
    expect(schema.safeParse({ question: q, options: { A: "x", B: "x", C: "z" } }).success).toBe(false);
    expect(optionLabels(3)).toEqual(["A", "B", "C"]);
  });

  it("orderedTheoryOptions names a missing label", () => {
    expect(() => orderedTheoryOptions({ A: "x", C: "z" }, 3)).toThrow(
      "Theory_Question has no option text for label B.",
    );
  });
});
