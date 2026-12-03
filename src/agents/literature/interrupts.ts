/**
 * Pure validation and state derivation for the literature Interrupt_Rows
 * (literature-agent design, "Question_Purpose and interrupt validation").
 * Every error names the first offending Interrupt_Row id.
 */
import { isDeepStrictEqual } from "node:util";

import type { DraftReport } from "./schemas";
import { parseLiteraturePurpose } from "./purpose";

/** One `public.interrupts` row of the run's `literature` Stage_Slot. */
export interface LiteratureInterruptRow {
  readonly id: string;
  readonly stage: string;
  readonly question: string;
  readonly options: readonly string[] | null;
  /** jsonb in the table: `null` while unanswered; a valid answer is a string. */
  readonly answer: unknown;
  readonly purpose: string | null;
  readonly createdAt: string;
  readonly answeredAt: string | null;
}

export type GateState = "none" | "use_existing" | "build_new";

export interface QuestionState {
  readonly gate: GateState;
  /** Answered option index (position in the stored options) per Theory_Choice id. */
  readonly theoryAnswers: ReadonlyMap<string, number>;
  /** Number of theory rows, answered or not. */
  readonly theoryQuestionCount: number;
}

const isUnanswered = (answer: unknown): boolean =>
  answer === null || answer === undefined;

/**
 * Checks the rows (in `created_at` order) against the resume answer.
 * Runs before any model call.
 */
export function validateLiteratureInterrupts(
  rows: readonly LiteratureInterruptRow[],
  ctxAnswer: unknown,
): void {
  if (rows.length === 0) {
    if (ctxAnswer !== undefined) {
      throw new Error(
        "The stage context carries an answer but the run has no Interrupt_Row for the literature stage.",
      );
    }
    return;
  }

  const latestIndex = rows.length - 1;
  let gateRowId: string | null = null;
  let firstTheoryRowId: string | null = null;
  const theoryIds = new Map<string, string>();

  for (const [index, row] of rows.entries()) {
    if (index < latestIndex && isUnanswered(row.answer)) {
      throw new Error(
        `Interrupt_Row ${row.id} has no answer but is not the latest row.`,
      );
    }
    const purpose = parseLiteraturePurpose(row.purpose, row.id);
    if (row.options === null) {
      throw new Error(`Interrupt_Row ${row.id} has no stored options.`);
    }
    if (index === latestIndex) {
      if (ctxAnswer === undefined) {
        throw new Error(
          `Interrupt_Row ${row.id} is the latest row but the stage context carries no answer.`,
        );
      }
      if (!isDeepStrictEqual(ctxAnswer, row.answer ?? null)) {
        throw new Error(
          `The answer in the stage context differs from the answer of Interrupt_Row ${row.id}.`,
        );
      }
    }
    if (typeof row.answer !== "string") {
      throw new Error(
        `Interrupt_Row ${row.id} has an answer that is not a string.`,
      );
    }
    if (!row.options.includes(row.answer)) {
      throw new Error(
        `Interrupt_Row ${row.id} has an answer that is not one of its stored options.`,
      );
    }
    if (purpose.kind === "existing_scale_gate") {
      if (gateRowId !== null) {
        throw new Error(
          `Interrupt_Row ${row.id} is a second existing_scale_gate row; the first is ${gateRowId}.`,
        );
      }
      if (row.options.length !== 2) {
        throw new Error(
          `Interrupt_Row ${row.id} is an existing_scale_gate row with ${String(row.options.length)} options; expected 2.`,
        );
      }
      if (firstTheoryRowId !== null) {
        throw new Error(
          `Interrupt_Row ${row.id} is an existing_scale_gate row that comes after theory row ${firstTheoryRowId}.`,
        );
      }
      gateRowId = row.id;
    } else {
      const earlier = theoryIds.get(purpose.choiceId);
      if (earlier !== undefined) {
        throw new Error(
          `Interrupt_Row ${row.id} names Theory_Choice ${purpose.choiceId}, already named by Interrupt_Row ${earlier}.`,
        );
      }
      theoryIds.set(purpose.choiceId, row.id);
      firstTheoryRowId ??= row.id;
    }
  }
}

/**
 * Derives the question state from rows that passed
 * `validateLiteratureInterrupts`. A theory row whose Theory_Choice id is not
 * in the stored draft is an error naming the row.
 */
export function deriveQuestionState(
  rows: readonly LiteratureInterruptRow[],
  draft: Pick<DraftReport, "theory_choices">,
): QuestionState {
  const draftIds = new Set(draft.theory_choices.map((c) => c.id));
  let gate: GateState = "none";
  const theoryAnswers = new Map<string, number>();
  let theoryQuestionCount = 0;

  for (const row of rows) {
    const purpose = parseLiteraturePurpose(row.purpose, row.id);
    const index =
      typeof row.answer === "string" && row.options !== null
        ? row.options.indexOf(row.answer)
        : -1;
    if (purpose.kind === "existing_scale_gate") {
      if (index === 0) gate = "use_existing";
      else if (index === 1) gate = "build_new";
      continue;
    }
    if (!draftIds.has(purpose.choiceId)) {
      throw new Error(
        `Interrupt_Row ${row.id} names Theory_Choice ${purpose.choiceId}, which is not in the stored draft.`,
      );
    }
    theoryQuestionCount += 1;
    if (index >= 0) theoryAnswers.set(purpose.choiceId, index);
  }
  return { gate, theoryAnswers, theoryQuestionCount };
}
