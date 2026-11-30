/**
 * Criterion: one closed-choice question for the Decision_Helper
 * (agent-foundation design, "Criterion"; requirements 5.2, 5.6).
 */

/** The SDK's wire literal for Uncertain. */
export const UNCERTAIN_VALUE = "uncertain";

export interface Criterion {
  readonly key: string;
  readonly question: string;
  readonly choices: "boolean" | readonly [string, ...string[]];
  /** Required: no SDK default is relied on. */
  readonly allowUncertain: boolean;
}

/** Thrown when a Criterion is malformed. The message names the criterion key. */
export class CriterionError extends Error {
  readonly criterionKey: string;

  constructor(criterionKey: string, message: string) {
    super(`Criterion '${criterionKey}': ${message}`);
    this.name = "CriterionError";
    this.criterionKey = criterionKey;
  }
}

/**
 * Throws CriterionError when the key or question is empty, a choice is empty,
 * choices repeat, or allowUncertain is true and a choice equals UNCERTAIN_VALUE.
 */
export function validateCriterion(criterion: Criterion): void {
  const { key, question, choices, allowUncertain } = criterion;

  if (key.trim() === "") {
    throw new CriterionError(key, "key must not be empty.");
  }
  if (question.trim() === "") {
    throw new CriterionError(key, "question must not be empty.");
  }
  if (typeof allowUncertain !== "boolean") {
    throw new CriterionError(key, "allowUncertain is required.");
  }
  if (choices === "boolean") return;

  if (choices.length === 0) {
    throw new CriterionError(key, "choices must not be empty.");
  }
  const seen = new Set<string>();
  for (const choice of choices) {
    if (choice.trim() === "") {
      throw new CriterionError(key, "a choice must not be empty.");
    }
    if (seen.has(choice)) {
      throw new CriterionError(key, `choice '${choice}' is repeated.`);
    }
    seen.add(choice);
    if (allowUncertain && choice === UNCERTAIN_VALUE) {
      throw new CriterionError(
        key,
        `choice '${UNCERTAIN_VALUE}' collides with the Uncertain value while allowUncertain is true.`,
      );
    }
  }
}
