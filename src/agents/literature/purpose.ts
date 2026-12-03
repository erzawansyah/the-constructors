/** Question_Purpose of a literature Interrupt_Row: `existing_scale_gate` or `theory_choice:tc<n>`. */
export type LiteraturePurpose =
  | { kind: "existing_scale_gate" }
  | { kind: "theory_choice"; choiceId: string };

const GATE = "existing_scale_gate";
const THEORY_PREFIX = "theory_choice:";
const THEORY_CHOICE_ID = /^tc[1-9][0-9]*$/;

/**
 * Parses the `purpose` column of an Interrupt_Row.
 * Throws an error naming the row id for any other value, including `null`.
 */
export function parseLiteraturePurpose(
  text: string | null,
  interruptRowId: string,
): LiteraturePurpose {
  if (text === GATE) {
    return { kind: "existing_scale_gate" };
  }
  if (typeof text === "string" && text.startsWith(THEORY_PREFIX)) {
    const choiceId = text.slice(THEORY_PREFIX.length);
    if (THEORY_CHOICE_ID.test(choiceId)) {
      return { kind: "theory_choice", choiceId };
    }
  }
  throw new Error(
    `Interrupt_Row ${interruptRowId} has an unrecognised purpose (${
      text === null ? "null" : JSON.stringify(text)
    }); expected "existing_scale_gate" or "theory_choice:tc<n>".`,
  );
}

export function formatLiteraturePurpose(purpose: LiteraturePurpose): string {
  return purpose.kind === "existing_scale_gate"
    ? GATE
    : `${THEORY_PREFIX}${purpose.choiceId}`;
}
