import { Uncertain } from "@strands-agents/sdk";

import type { ConversationRecord, ConversationTurn } from "./conversation";
import type { ChecklistId } from "./purpose";

/** Item reported as not known when the Creator declined the construct (design, Revise_Turn). */
const DECLINED_CONSTRUCT_ITEM: ChecklistId = "construct_definition";

/** Number of answered Interview_Questions (gate turns are not counted). */
export function iterationCount(turns: readonly ConversationTurn[]): number {
  return turns.filter((t) => t.purpose.kind === "interview_question").length;
}

export type GateState =
  | { kind: "none" }
  | {
      kind: "answered";
      choice: "proceed" | "cancel" | "accept" | "revise";
      isLatest: boolean;
    };

/**
 * State of the Clinical_Gate_Question in the record. Options are positional:
 * first = proceed (Scientist) or accept (Business), second = cancel or revise.
 */
export function gateState(record: ConversationRecord): GateState {
  const index = record.turns.findIndex((t) => t.purpose.kind === "clinical_gate");
  if (index === -1) {
    return { kind: "none" };
  }
  const turn = record.turns[index];
  const position = turn.options === null ? -1 : turn.options.indexOf(turn.answer);
  if (position !== 0 && position !== 1) {
    throw new Error(
      `Interrupt_Row ${turn.interruptId} is a clinical_gate row whose answer is not one of its two options.`,
    );
  }
  const choice =
    record.creatorRole === "scientist"
      ? position === 0
        ? "proceed"
        : "cancel"
      : position === 0
        ? "accept"
        : "revise";
  return {
    kind: "answered",
    choice,
    isLatest: index === record.turns.length - 1,
  };
}

export type Step =
  | { kind: "ask_gate" }
  | { kind: "ask_question"; item: ChecklistId }
  | { kind: "ask_revise" }
  | { kind: "build_brief" }
  | { kind: "bound_failure"; notKnown: readonly ChecklistId[] };

/** Revise_Turn: no model call; ask again unless the bound is reached. */
export function planRevise(args: {
  iterationCount: number;
  bound: number;
}): Step {
  if (args.iterationCount < args.bound) {
    return { kind: "ask_revise" };
  }
  return { kind: "bound_failure", notKnown: [DECLINED_CONSTRUCT_ITEM] };
}

export function planTurn(args: {
  checklist: readonly ChecklistId[];
  known: ReadonlyMap<ChecklistId, boolean | Uncertain>;
  classification: "clinical" | "non_clinical" | Uncertain | null;
  gate: GateState;
  iterationCount: number;
  bound: number;
}): Step {
  const { checklist, known, classification, gate } = args;

  // 1. Gate before the Stop_Rule; Uncertain counts as clinical.
  if (gate.kind === "none" && classification !== null) {
    if (classification === "clinical" || classification instanceof Uncertain) {
      return { kind: "ask_gate" };
    }
  }

  // Only an answer of exactly `true` is known.
  const notKnown = checklist.filter((id) => known.get(id) !== true);

  // 2. Stop_Rule.
  if (notKnown.length === 0) {
    return { kind: "build_brief" };
  }

  // 3. Bound.
  if (args.iterationCount >= args.bound) {
    return { kind: "bound_failure", notKnown };
  }

  // 4. First item not known.
  return { kind: "ask_question", item: notKnown[0] };
}
