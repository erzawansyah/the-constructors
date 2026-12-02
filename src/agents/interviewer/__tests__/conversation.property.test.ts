/**
 * Property tests for the Conversation_Record (interviewer-agent design).
 * This file holds Property 3 (task 9.5); task 9.6 adds Property 4 as its own
 * `describe` block below the shared setup.
 *
 * Fast-check names verified against node_modules/fast-check/lib/fast-check.d.ts
 * (4.x): fc.assert, fc.property, fc.record, fc.array, fc.string, fc.constantFrom,
 * fc.oneof, fc.constant, fc.integer, fc.option, fc.uniqueArray.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed
 * of the existing property tests in src/agents/__tests__/.
 */
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  parseRenderedConversation,
  renderConversation,
  validateConversation,
  type ConversationRecord,
  type ConversationTurn,
  type InterruptRow,
} from "../conversation";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;

// Feature: interviewer-agent, Property 3: Conversation validation accepts exactly the consistent histories
describe("Property 3: Conversation validation accepts exactly the consistent histories", () => {
  /** Purposes: valid checklist purposes, the gate, and values that must not parse. */
  const purposeArb = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.constantFrom(
        "interview_question:construct_definition",
        "interview_question:target_population",
        "interview_question:intended_dimensions",
        "interview_question:time_frame",
        "interview_question:context_of_use",
      ),
    },
    { weight: 3, arbitrary: fc.constant("clinical_gate") },
    {
      weight: 1,
      arbitrary: fc.constantFrom<string | null>(
        null,
        "",
        "foo",
        "interview_question:",
        "interview_question:nope",
        "Clinical_Gate",
      ),
    },
  );
  const optionsArb = fc.option(
    fc.uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), {
      minLength: 1,
      maxLength: 4,
    }),
    { nil: null },
  );

  // Answer kinds: null (unanswered), an option, a string outside the options, a non-string.
  const answerKindArb = fc.oneof(
    { weight: 6, arbitrary: fc.constant("option" as const) },
    { weight: 2, arbitrary: fc.constant("outside" as const) },
    { weight: 2, arbitrary: fc.constant("null" as const) },
    { weight: 1, arbitrary: fc.constant("number" as const) },
  );

  interface RowSpec {
    purpose: string | null;
    options: string[] | null;
    kind: "option" | "outside" | "null" | "number";
    pick: number;
    free: string;
  }
  const rowSpecArb: fc.Arbitrary<RowSpec> = fc.record({
    purpose: purposeArb,
    options: optionsArb,
    kind: answerKindArb,
    pick: fc.nat(),
    free: fc.string({ maxLength: 6 }),
  });

  function toRow(spec: RowSpec, index: number): InterruptRow {
    let answer: unknown;
    switch (spec.kind) {
      case "null":
        answer = null;
        break;
      case "number":
        answer = spec.pick;
        break;
      case "option":
        answer =
          spec.options === null
            ? spec.free
            : spec.options[spec.pick % spec.options.length];
        break;
      case "outside":
        // Guaranteed outside any stored option.
        answer = `${(spec.options ?? []).join("|")}#outside#${spec.free}`;
        break;
    }
    return {
      id: `row-${index}`,
      stage: "interviewer",
      question: `q${index}`,
      options: spec.options,
      answer,
      purpose: spec.purpose,
      createdAt: `2026-01-01T00:00:${String(index).padStart(2, "0")}Z`,
      answeredAt: answer === null ? null : "2026-01-01T01:00:00Z",
    };
  }

  const ctxModeArb = fc.constantFrom(
    "match",
    "absent",
    "differs",
  ) as fc.Arbitrary<"match" | "absent" | "differs">;

  /** Independent oracle: index of the first offending row, or null when consistent. */
  function expectedOffender(
    rows: readonly InterruptRow[],
    ctxAnswer: unknown,
  ): { ok: true } | { ok: false; rowId: string | null } {
    if (rows.length === 0) {
      return ctxAnswer === undefined
        ? { ok: true }
        : { ok: false, rowId: null };
    }
    const latestIndex = rows.length - 1;
    const purposeValid = (p: string | null): boolean =>
      p === "clinical_gate" ||
      (p !== null &&
        [
          "construct_definition",
          "target_population",
          "intended_dimensions",
          "time_frame",
          "context_of_use",
        ].some((id) => p === `interview_question:${id}`));
    let firstGate = -1;
    const offending: number[] = [];
    rows.forEach((row, i) => {
      let bad = false;
      if (i < latestIndex && row.answer === null) bad = true;
      if (!purposeValid(row.purpose)) bad = true;
      if (typeof row.answer !== "string") bad = true;
      else if (row.options !== null && !row.options.includes(row.answer))
        bad = true;
      if (row.purpose === "clinical_gate") {
        if (firstGate === -1) firstGate = i;
        else bad = true;
      }
      if (i === latestIndex) {
        if (
          ctxAnswer === undefined ||
          !isDeepStrictEqual(ctxAnswer, row.answer ?? null)
        ) {
          bad = true;
        }
      }
      if (bad) offending.push(i);
    });
    return offending.length === 0
      ? { ok: true }
      : { ok: false, rowId: rows[offending[0]].id };
  }

  it("succeeds exactly when the history is consistent and names the first offending row otherwise", () => {
    fc.assert(
      fc.property(
        fc.array(rowSpecArb, { maxLength: 6 }),
        ctxModeArb,
        fc.string({ maxLength: 4 }),
        (specs, ctxMode, other) => {
          const rows = specs.map(toRow);
          const latest = rows.length > 0 ? rows[rows.length - 1] : undefined;
          let ctxAnswer: unknown;
          if (ctxMode === "match")
            ctxAnswer = latest === undefined ? undefined : latest.answer;
          else if (ctxMode === "absent") ctxAnswer = undefined;
          else
            ctxAnswer =
              latest !== undefined && latest.answer === other
                ? `${other}!`
                : other;

          const expected = expectedOffender(rows, ctxAnswer);
          let thrown: unknown = null;
          try {
            validateConversation(rows, ctxAnswer);
          } catch (error) {
            thrown = error;
          }
          if (expected.ok) {
            expect(thrown).toBeNull();
          } else {
            expect(thrown).toBeInstanceOf(Error);
            if (expected.rowId !== null) {
              // `row-1` must not match inside `row-10`: ids are single digit here (max 6 rows).
              expect((thrown as Error).message).toContain(expected.rowId);
            }
          }
        },
      ),
      PARAMS,
    );
  });
});

// Feature: interviewer-agent, Property 4: Conversation_Record rendering round trip
// Added by task 9.6. Extra fast-check names verified against the installed
// fast-check .d.ts: fc.constantFrom, fc.array, fc.string({ unit: "grapheme" }),
// fc.record, fc.option, fc.nat, fc.oneof.
describe("Property 4: Conversation_Record rendering round trip", () => {
  const SPECIALS = [
    "<",
    ">",
    "&",
    "{{",
    "}}",
    "{{x}}",
    '"',
    "'",
    "\\",
    "\n",
    "\r\n",
    "\t",
    "</conversation_record>",
    "<conversation_record>",
    "\\u003c",
    "&amp;",
    "é",
    "ß",
    "日本語",
    "😀",
    "\u2028",
    "\u0000",
  ];
  /** Text mixing special fragments with arbitrary Unicode graphemes. */
  const textArb = fc
    .array(
      fc.oneof(
        fc.constantFrom(...SPECIALS),
        fc.string({ unit: "grapheme", maxLength: 6 }),
      ),
      { maxLength: 8 },
    )
    .map((parts) => parts.join(""));

  const purposeArb = fc.constantFrom(
    { kind: "interview_question", checklistId: "construct_definition" },
    { kind: "interview_question", checklistId: "time_frame" },
    { kind: "clinical_gate" },
  );

  const turnArb = fc
    .record({
      purpose: purposeArb,
      question: textArb,
      options: fc.option(fc.array(textArb, { minLength: 1, maxLength: 4 }), {
        nil: null,
      }),
      free: textArb,
      pick: fc.nat(),
    })
    .map(({ purpose, question, options, free, pick }) => ({
      interruptId: "id",
      // The purpose is not rendered; the cast keeps the fixture independent of its exact type.
      purpose: purpose as unknown as ConversationTurn["purpose"],
      question,
      options,
      answer: options === null ? free : options[pick % options.length],
    }));

  const recordArb: fc.Arbitrary<ConversationRecord> = fc.record({
    requestText: textArb,
    creatorRole: fc.constantFrom<"scientist" | "business">(
      "scientist",
      "business",
    ),
    turns: fc.array(turnArb, { maxLength: 6 }),
    constructInUse: fc.constantFrom<"request" | "nearby_construct">(
      "request",
      "nearby_construct",
    ),
  });

  it("parseRenderedConversation(renderConversation(record)) returns the same text, construct and ordered turns", () => {
    fc.assert(
      fc.property(recordArb, (record) => {
        const rendered = renderConversation(record);
        // The raw characters that could break out of the block never appear inside it.
        const inner = rendered.split("\n").slice(1, -1).join("\n");
        expect(inner).not.toMatch(/[<>&]/);
        const parsed = parseRenderedConversation(rendered);
        expect(parsed.requestText).toBe(record.requestText);
        expect(parsed.constructInUse).toBe(record.constructInUse);
        expect(parsed.turns).toEqual(
          record.turns.map((t) => ({
            question: t.question,
            options: t.options,
            answer: t.answer,
          })),
        );
      }),
      PARAMS,
    );
  });
});
