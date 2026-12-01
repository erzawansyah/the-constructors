// Pure, client-safe answer builder for the run screen QuestionPanel
// (run-screen Requirements 7.2 to 7.5). No imports.

export type BuiltAnswer = { ok: true; answer: string } | { ok: false };

export function buildAnswer(
  options: readonly string[] | null,
  input: { optionIndex: number | null; text: string },
): BuiltAnswer {
  if (options !== null) {
    const index = input.optionIndex;
    if (
      index === null ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= options.length
    ) {
      return { ok: false };
    }
    return { ok: true, answer: options[index] };
  }
  if (input.text.trim() === "") {
    return { ok: false };
  }
  return { ok: true, answer: input.text };
}
