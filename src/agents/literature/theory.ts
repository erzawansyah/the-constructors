/**
 * Theory plan (Requirement 10): pure decision of the next theory step.
 * The bound is a parameter (`literature.max_theory_questions`); no default.
 */

export type TheoryStep =
  | { kind: "check"; ids: readonly string[] }
  | { kind: "ask"; id: string }
  | { kind: "resolve"; ids: readonly string[] }
  | { kind: "done" };

export type KeyCheckAnswer = "true" | "false" | "uncertain";

export interface PlanTheoryArgs {
  role: "scientist" | "business";
  /** Theory_Choice ids in draft order. */
  choiceIds: readonly string[];
  /** Choices the Creator has answered. */
  answered: ReadonlySet<string>;
  /** Choices that already have a Committee_Decision. */
  committee: ReadonlySet<string>;
  /** Cached Key_Decision_Check answers (Business only). */
  keyChecks: ReadonlyMap<string, KeyCheckAnswer>;
  /** Theory_Questions asked in the run so far. */
  asked: number;
  /** literature.max_theory_questions. */
  bound: number;
}

export function planTheory(args: PlanTheoryArgs): TheoryStep {
  const { role, choiceIds, answered, committee, keyChecks, asked, bound } = args;
  const unresolved = choiceIds.filter((id) => !answered.has(id) && !committee.has(id));
  if (unresolved.length === 0) {
    return { kind: "done" };
  }
  const canAsk = asked < bound;

  if (role === "scientist") {
    return canAsk
      ? { kind: "ask", id: unresolved[0] }
      : { kind: "resolve", ids: unresolved };
  }

  const unchecked = unresolved.filter((id) => !keyChecks.has(id));
  if (unchecked.length > 0) {
    return { kind: "check", ids: unchecked };
  }
  if (canAsk) {
    const key = unresolved.find((id) => keyChecks.get(id) === "true");
    if (key !== undefined) {
      return { kind: "ask", id: key };
    }
  }
  return { kind: "resolve", ids: unresolved };
}
