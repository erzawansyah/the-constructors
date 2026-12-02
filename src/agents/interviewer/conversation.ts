import { isDeepStrictEqual } from "node:util";

import { parsePurpose, type QuestionPurpose } from "./purpose";

export type CreatorRole = "scientist" | "business";

/** One `public.interrupts` row of the run's `interviewer` Stage_Slot. */
export interface InterruptRow {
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

export interface ConversationTurn {
  readonly interruptId: string;
  readonly purpose: QuestionPurpose;
  readonly question: string;
  readonly options: readonly string[] | null;
  readonly answer: string;
}

export interface ConversationRecord {
  readonly requestText: string;
  readonly creatorRole: CreatorRole;
  readonly turns: readonly ConversationTurn[];
  readonly constructInUse: "request" | "nearby_construct";
}

/**
 * Checks the rows (in `created_at` order) against the resume answer.
 * Every error names the first offending Interrupt_Row id. Runs before any model call.
 */
export function validateConversation(
  rows: readonly InterruptRow[],
  ctxAnswer: unknown,
): void {
  if (rows.length === 0) {
    if (ctxAnswer !== undefined) {
      throw new Error(
        "The stage context carries an answer but the run has no Interrupt_Row for the interviewer stage.",
      );
    }
    return;
  }

  const latestIndex = rows.length - 1;

  // One pass in created_at order, so the first error always names the earliest
  // offending row. The resume-answer check applies to the latest row.
  let gateRowId: string | null = null;
  for (const [index, row] of rows.entries()) {
    if (
      index < latestIndex &&
      (row.answer === null || row.answer === undefined)
    ) {
      throw new Error(
        `Interrupt_Row ${row.id} has no answer but is not the latest row.`,
      );
    }
    const purpose = parsePurpose(row.purpose, row.id);
    if (typeof row.answer !== "string") {
      throw new Error(
        `Interrupt_Row ${row.id} has an answer that is not a string.`,
      );
    }
    if (row.options !== null && !row.options.includes(row.answer)) {
      throw new Error(
        `Interrupt_Row ${row.id} has an answer that is not one of its stored options.`,
      );
    }
    if (purpose.kind === "clinical_gate") {
      if (gateRowId !== null) {
        throw new Error(
          `Interrupt_Row ${row.id} is a second clinical_gate row; the first is ${gateRowId}.`,
        );
      }
      gateRowId = row.id;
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
  }
}

export interface BuildConversationInput {
  readonly rows: readonly InterruptRow[];
  readonly ctxAnswer: unknown;
  readonly requestText: string;
  readonly creatorRole: CreatorRole;
}

/** Validates the rows and builds the Conversation_Record. */
export function buildConversation(
  input: BuildConversationInput,
): ConversationRecord {
  validateConversation(input.rows, input.ctxAnswer);

  const turns: ConversationTurn[] = input.rows.map((row) => ({
    interruptId: row.id,
    purpose: parsePurpose(row.purpose, row.id),
    question: row.question,
    options: row.options === null ? null : [...row.options],
    answer: row.answer as string,
  }));

  const gate = turns.find((t) => t.purpose.kind === "clinical_gate");
  const constructInUse =
    input.creatorRole === "business" &&
    gate !== undefined &&
    gate.options !== null &&
    gate.answer === gate.options[0]
      ? "nearby_construct"
      : "request";

  return {
    requestText: input.requestText,
    creatorRole: input.creatorRole,
    turns,
    constructInUse,
  };
}

const OPEN_DELIMITER = "<conversation_record>";
const CLOSE_DELIMITER = "</conversation_record>";

/** What the rendered text carries; purposes, ids and role are not rendered. */
export interface RenderedConversation {
  readonly requestText: string;
  readonly turns: readonly {
    readonly question: string;
    readonly options: readonly string[] | null;
    readonly answer: string;
  }[];
  readonly constructInUse: "request" | "nearby_construct";
}

export function renderConversation(record: ConversationRecord): string {
  const value = {
    request_text: record.requestText,
    turns: record.turns.map((t) => ({
      question: t.question,
      options: t.options,
      answer: t.answer,
    })),
    construct_in_use: record.constructInUse,
  };
  const json = JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return `${OPEN_DELIMITER}\n${json}\n${CLOSE_DELIMITER}`;
}

export function parseRenderedConversation(text: string): RenderedConversation {
  const lines = text.split("\n");
  if (
    lines[0] !== OPEN_DELIMITER ||
    lines[lines.length - 1] !== CLOSE_DELIMITER
  ) {
    throw new Error(
      "Rendered conversation is missing its <conversation_record> delimiter lines.",
    );
  }
  const parsed = JSON.parse(lines.slice(1, -1).join("\n")) as {
    request_text: string;
    turns: { question: string; options: string[] | null; answer: string }[];
    construct_in_use: "request" | "nearby_construct";
  };
  return {
    requestText: parsed.request_text,
    turns: parsed.turns.map((t) => ({
      question: t.question,
      options: t.options,
      answer: t.answer,
    })),
    constructInUse: parsed.construct_in_use,
  };
}
