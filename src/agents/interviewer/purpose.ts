import { BRIEF_CHECKLIST_IDS } from "./brief-schema";

/** Question_Purpose: `interview_question:<checklist id>` or `clinical_gate`. */
export type ChecklistId = (typeof BRIEF_CHECKLIST_IDS)[number];

export type QuestionPurpose =
  | { kind: "interview_question"; item: ChecklistId }
  | { kind: "clinical_gate" };

const INTERVIEW_QUESTION_PREFIX = "interview_question:";
const CLINICAL_GATE = "clinical_gate";

const CHECKLIST_ID_SET: ReadonlySet<string> = new Set(BRIEF_CHECKLIST_IDS);

/**
 * Parses the `purpose` column of an Interrupt_Row.
 * Throws an error naming the row id for any other value, including `null`.
 */
export function parsePurpose(
  text: string | null,
  interruptRowId: string,
): QuestionPurpose {
  if (text === CLINICAL_GATE) {
    return { kind: "clinical_gate" };
  }
  if (typeof text === "string" && text.startsWith(INTERVIEW_QUESTION_PREFIX)) {
    const item = text.slice(INTERVIEW_QUESTION_PREFIX.length);
    if (CHECKLIST_ID_SET.has(item)) {
      return { kind: "interview_question", item: item as ChecklistId };
    }
  }
  throw new Error(
    `Interrupt_Row ${interruptRowId} has an unrecognised purpose (${
      text === null ? "null" : JSON.stringify(text)
    }); expected "interview_question:<checklist id>" or "clinical_gate".`,
  );
}

export function formatPurpose(purpose: QuestionPurpose): string {
  return purpose.kind === "clinical_gate"
    ? CLINICAL_GATE
    : `${INTERVIEW_QUESTION_PREFIX}${purpose.item}`;
}
