/**
 * Property tests for literature Interrupt_Row validation and question state
 * (literature-agent design, "Question_Purpose and interrupt validation").
 *
 * Feature: literature-agent
 * Property 18: Interrupt validation accepts exactly the consistent histories.
 * Validates: Requirements 10.10, 11.3, 11.4
 * (The deriveQuestionState property below supports Requirements 10.4, 11.3.)
 *
 * fast-check names used (fc.assert, fc.property, fc.record, fc.array,
 * fc.uniqueArray, fc.integer, fc.constantFrom, fc.constant, fc.oneof,
 * fc.tuple, fc.boolean, fc.option, fc.string, fc.anything) were checked
 * against the installed node_modules/fast-check/lib/fast-check.d.ts.
 *
 * The oracle below is written independently of the implementation: it takes
 * the first row, in order, that breaks any rule of Property 18.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260102 (TEST ONLY).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  deriveQuestionState,
  validateLiteratureInterrupts,
  type LiteratureInterruptRow,
} from "../interrupts";

const SEED = 20260102; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY

const rowId = (i: number): string => `ir-${String(i).padStart(2, "0")}`;

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const OPTION_POOL = ["a", "b", "c", "d"] as const; // TEST ONLY

interface RowSpec {
  readonly purpose: string | null;
  readonly options: readonly string[] | null;
  readonly answer: unknown;
}

const purposeArb: fc.Arbitrary<string | null> = fc.oneof(
  { weight: 3, arbitrary: fc.constant("existing_scale_gate") },
  {
    weight: 6,
    arbitrary: fc
      .integer({ min: 1, max: 3 })
      .map((n) => `theory_choice:tc${n}`),
  },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      null,
      "",
      "gate",
      "existing_scale_gate ",
      "theory_choice:",
      "theory_choice:tc0",
      "theory_choice:tc01",
      "theory_choice:x1",
      "theory_choice:tc1 ",
    ),
  },
);

const optionsArb: fc.Arbitrary<readonly string[] | null> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.uniqueArray(fc.constantFrom(...OPTION_POOL), {
      minLength: 2,
      maxLength: 2,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.uniqueArray(fc.constantFrom(...OPTION_POOL), {
      minLength: 3,
      maxLength: 4,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.uniqueArray(fc.constantFrom(...OPTION_POOL), {
      minLength: 0,
      maxLength: 1,
    }),
  },
  { weight: 1, arbitrary: fc.constant(null) },
);

/** Answer chosen by index into the options (inside), or an outside value. */
const answerPickArb = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({ kind: fc.constant("inside"), at: fc.nat() }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("outside"), at: fc.constant(0) }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("null"), at: fc.constant(0) }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("number"), at: fc.constant(0) }),
  },
);

const rowSpecArb: fc.Arbitrary<RowSpec> = fc
  .tuple(purposeArb, optionsArb, answerPickArb)
  .map(([purpose, options, pick]) => {
    let answer: unknown;
    if (pick.kind === "inside") {
      answer =
        options !== null && options.length > 0
          ? options[pick.at % options.length]
          : "zz";
    } else if (pick.kind === "outside") answer = "zz";
    else if (pick.kind === "null") answer = null;
    else answer = 7;
    return { purpose, options, answer };
  });

/** A history that follows every rule: optional gate first, distinct theory ids. */
const consistentSpecsArb: fc.Arbitrary<RowSpec[]> = fc
  .tuple(
    fc.boolean(),
    fc.uniqueArray(fc.integer({ min: 1, max: 4 }), { maxLength: 3 }),
    fc.array(fc.nat(), { minLength: 4, maxLength: 4 }),
    fc.array(fc.integer({ min: 2, max: 4 }), { minLength: 4, maxLength: 4 }),
  )
  .map(([hasGate, ids, picks, sizes]) => {
    const specs: RowSpec[] = [];
    let k = 0;
    const make = (purpose: string, size: number): RowSpec => {
      const options = OPTION_POOL.slice(0, size);
      const answer = options[picks[k % picks.length] % options.length];
      k += 1;
      return { purpose, options, answer };
    };
    if (hasGate) specs.push(make("existing_scale_gate", 2));
    for (const id of ids)
      specs.push(make(`theory_choice:tc${id}`, sizes[k % sizes.length]));
    return specs;
  });

type CtxKind = "latest" | "undefined" | "other" | "null" | "number";
const ctxKindArb: fc.Arbitrary<CtxKind> = fc.oneof(
  { weight: 6, arbitrary: fc.constant<CtxKind>("latest") },
  { weight: 1, arbitrary: fc.constant<CtxKind>("undefined") },
  { weight: 1, arbitrary: fc.constant<CtxKind>("other") },
  { weight: 1, arbitrary: fc.constant<CtxKind>("null") },
  { weight: 1, arbitrary: fc.constant<CtxKind>("number") },
);

interface History {
  readonly rows: LiteratureInterruptRow[];
  readonly ctx: unknown;
}

function toHistory(specs: readonly RowSpec[], kind: CtxKind): History {
  const rows = specs.map(
    (s, i): LiteratureInterruptRow => ({
      id: rowId(i),
      stage: "literature",
      question: `Q${i}`, // TEST ONLY
      options: s.options,
      answer: s.answer,
      purpose: s.purpose,
      createdAt: `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`,
      answeredAt:
        s.answer === null
          ? null
          : `2026-01-02T00:00:${String(i).padStart(2, "0")}Z`,
    }),
  );
  const last = rows.length > 0 ? rows[rows.length - 1].answer : undefined;
  let ctx: unknown;
  switch (kind) {
    case "latest":
      ctx = last;
      break;
    case "undefined":
      ctx = undefined;
      break;
    case "other":
      ctx = "other-answer"; // TEST ONLY
      break;
    case "null":
      ctx = null;
      break;
    case "number":
      ctx = 7;
      break;
  }
  return { rows, ctx };
}

const historyArb: fc.Arbitrary<History> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.array(rowSpecArb, { minLength: 0, maxLength: 6 }), ctxKindArb)
      .map(([specs, kind]) => toHistory(specs, kind)),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(consistentSpecsArb, ctxKindArb)
      .map(([specs, kind]) => toHistory(specs, kind)),
  },
  {
    // consistent history with one random row spliced in anywhere
    weight: 1,
    arbitrary: fc
      .tuple(consistentSpecsArb, rowSpecArb, fc.nat(), ctxKindArb)
      .map(([specs, extra, at, kind]) => {
        const copy = [...specs];
        copy.splice(at % (copy.length + 1), 0, extra);
        return toHistory(copy, kind);
      }),
  },
);

// ---------------------------------------------------------------------------
// Independent oracle
// ---------------------------------------------------------------------------

type Verdict = { ok: true } | { ok: false; row: string | null };

const THEORY_RE = /^theory_choice:(tc[1-9][0-9]*)$/;

function oracle(
  rows: readonly LiteratureInterruptRow[],
  ctx: unknown,
): Verdict {
  if (rows.length === 0) {
    return ctx === undefined ? { ok: true } : { ok: false, row: null };
  }
  let gateSeen = false;
  let theorySeen = false;
  const asked = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const isLatest = i === rows.length - 1;
    const bad = { ok: false, row: r.id } as const;
    const answered = r.answer !== null && r.answer !== undefined;
    if (!isLatest && !answered) return bad;
    const gate = r.purpose === "existing_scale_gate";
    const theory = r.purpose === null ? null : THEORY_RE.exec(r.purpose);
    if (!gate && theory === null) return bad;
    if (r.options === null) return bad;
    // A passing latest row has a string answer; it must equal the resume answer.
    if (isLatest && (ctx === undefined || ctx !== (r.answer ?? null)))
      return bad;
    if (typeof r.answer !== "string" || !r.options.includes(r.answer))
      return bad;
    if (gate) {
      if (gateSeen || r.options.length !== 2 || theorySeen) return bad;
      gateSeen = true;
    } else if (theory !== null) {
      if (asked.has(theory[1])) return bad;
      asked.add(theory[1]);
      theorySeen = true;
    }
  }
  return { ok: true };
}

function outcome(h: History): { ok: true } | { ok: false; message: string } {
  try {
    validateLiteratureInterrupts(h.rows, h.ctx);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe("Property 18: Interrupt validation accepts exactly the consistent histories", () => {
  it("succeeds exactly when the oracle accepts, and an error names the first offending row", () => {
    let accepted = 0;
    let rejected = 0;
    fc.assert(
      fc.property(historyArb, (h) => {
        const expected = oracle(h.rows, h.ctx);
        const actual = outcome(h);
        expect(actual.ok).toBe(expected.ok);
        if (expected.ok) {
          accepted += 1;
          return;
        }
        rejected += 1;
        if (!actual.ok && expected.row !== null) {
          expect(actual.message).toContain(expected.row);
          // No row after the first offender is named.
          const offender = h.rows.findIndex((r) => r.id === expected.row);
          for (let j = offender + 1; j < h.rows.length; j++) {
            expect(actual.message).not.toContain(h.rows[j].id);
          }
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
  });

  it("no rows: accepted only without a resume answer", () => {
    fc.assert(
      fc.property(
        fc.anything().filter((v) => v !== undefined),
        (ctx) => {
          expect(() => validateLiteratureInterrupts([], ctx)).toThrow();
          expect(() =>
            validateLiteratureInterrupts([], undefined),
          ).not.toThrow();
        },
      ),
      { numRuns: 100, seed: SEED, verbose: true }, // TEST ONLY
    );
  });
});

describe("deriveQuestionState on validated histories", () => {
  it("derives gate, answered indices and theory count; unknown draft ids throw naming the row", () => {
    fc.assert(
      fc.property(
        consistentSpecsArb,
        fc.uniqueArray(fc.integer({ min: 1, max: 4 }), { maxLength: 4 }),
        (specs, draftNums) => {
          const h = toHistory(specs, "latest");
          fc.pre(h.rows.length > 0);
          validateLiteratureInterrupts(h.rows, h.ctx);
          const draft = {
            theory_choices: draftNums.map((n) => ({
              id: `tc${n}`,
              point: "p", // TEST ONLY
              alternatives: [],
            })),
          } as unknown as Parameters<typeof deriveQuestionState>[1];
          const draftIds = new Set(draftNums.map((n) => `tc${n}`));

          const missing = h.rows.findIndex((r) => {
            const m = r.purpose === null ? null : THEORY_RE.exec(r.purpose);
            return m !== null && !draftIds.has(m[1]);
          });
          if (missing >= 0) {
            expect(() => deriveQuestionState(h.rows, draft)).toThrow(
              h.rows[missing].id,
            );
            return;
          }
          let gate: "none" | "use_existing" | "build_new" = "none";
          const answers = new Map<string, number>();
          let count = 0;
          for (const r of h.rows) {
            const idx = (r.options ?? []).indexOf(r.answer as string);
            if (r.purpose === "existing_scale_gate") {
              gate = idx === 0 ? "use_existing" : "build_new";
            } else {
              count += 1;
              answers.set(THEORY_RE.exec(r.purpose as string)![1], idx);
            }
          }
          const state = deriveQuestionState(h.rows, draft);
          expect(state.gate).toBe(gate);
          expect(state.theoryQuestionCount).toBe(count);
          expect([...state.theoryAnswers.entries()].sort()).toEqual(
            [...answers.entries()].sort(),
          );
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
