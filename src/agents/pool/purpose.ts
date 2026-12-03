/**
 * Question_Purpose of a Coverage_Gate Interrupt_Row:
 * `coverage:<dimension id>` (choice question) or
 * `coverage_merge:<dimension id>` (merge target question).
 * Pattern of `src/agents/literature/purpose.ts`.
 */
export type CoveragePurpose = {
  step: "choice" | "merge_target";
  dimensionId: string;
};

const CHOICE_PREFIX = "coverage:";
const MERGE_PREFIX = "coverage_merge:";
const DIMENSION_ID = /^d[1-9][0-9]*$/;

export function formatCoveragePurpose(purpose: CoveragePurpose): string {
  if (!DIMENSION_ID.test(purpose.dimensionId)) {
    throw new Error(
      `Cannot format a coverage purpose for dimension id ${JSON.stringify(purpose.dimensionId)}; expected d<n>.`,
    );
  }
  return `${purpose.step === "choice" ? CHOICE_PREFIX : MERGE_PREFIX}${purpose.dimensionId}`;
}

/**
 * Parses the `purpose` column of an Interrupt_Row. Throws an error naming the
 * row id for any other value, including `null`.
 */
export function parseCoveragePurpose(
  text: string | null,
  interruptRowId: string,
): CoveragePurpose {
  if (typeof text === "string") {
    // `coverage_merge:` does not start with `coverage:`, so the order is safe.
    for (const [prefix, step] of [
      [CHOICE_PREFIX, "choice"],
      [MERGE_PREFIX, "merge_target"],
    ] as const) {
      if (text.startsWith(prefix)) {
        const dimensionId = text.slice(prefix.length);
        if (DIMENSION_ID.test(dimensionId)) return { step, dimensionId };
      }
    }
  }
  throw new Error(
    `Interrupt_Row ${interruptRowId} has an unrecognised purpose (${
      text === null ? "null" : JSON.stringify(text)
    }); expected "coverage:<dimension id>" or "coverage_merge:<dimension id>".`,
  );
}
