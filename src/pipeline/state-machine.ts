/**
 * Run_State_Machine: the one pure function every component that writes a
 * Run_Status calls (pipeline-skeleton Requirements 2.1 to 2.3, 2.6 to 2.8, 5.15).
 * The database trigger is defense in depth; this is the primary definition.
 */

export type RunStatus =
  | "queued"
  | "running"
  | "awaiting_input"
  | "succeeded"
  | "failed"
  | "cancelled";

export type RunTransition =
  | "claim" // queued -> running
  | "ask" // running -> awaiting_input
  | "answer" // awaiting_input -> queued (Answer_RPC only)
  | "complete" // running -> succeeded
  | "fail" // running -> failed
  | "cancel" // queued | awaiting_input | running -> cancelled
  | "abandon" // running -> queued (clean SIGTERM/SIGINT only)
  | "early_end"; // running -> succeeded

export interface TransitionContext {
  by: "worker" | "answer_rpc" | "creator";
}

export class RunTransitionError extends Error {
  readonly from: RunStatus;
  readonly transition: RunTransition;

  constructor(from: RunStatus, transition: RunTransition, detail?: string) {
    super(
      `Run status transition "${transition}" is not allowed from "${from}"` +
        (detail ? `: ${detail}` : "."),
    );
    this.name = "RunTransitionError";
    this.from = from;
    this.transition = transition;
  }
}

/** Source statuses and target status of each transition (Requirement 2.1). */
const TRANSITIONS: Readonly<
  Record<RunTransition, { from: readonly RunStatus[]; to: RunStatus }>
> = {
  claim: { from: ["queued"], to: "running" },
  ask: { from: ["running"], to: "awaiting_input" },
  answer: { from: ["awaiting_input"], to: "queued" },
  complete: { from: ["running"], to: "succeeded" },
  fail: { from: ["running"], to: "failed" },
  cancel: { from: ["queued", "awaiting_input", "running"], to: "cancelled" },
  abandon: { from: ["running"], to: "queued" },
  early_end: { from: ["running"], to: "succeeded" },
};

/** Returns the target status, or throws RunTransitionError for a disallowed move. */
export function nextStatus(
  from: RunStatus,
  transition: RunTransition,
  ctx: TransitionContext,
): RunStatus {
  // Terminal statuses are final (Requirement 2.3). Covered by the table too,
  // since no terminal status is a source, but stated for clarity.
  if (from === "succeeded" || from === "failed" || from === "cancelled") {
    throw new RunTransitionError(from, transition, "the run is in a terminal status");
  }
  const rule = TRANSITIONS[transition];
  if (!rule || !rule.from.includes(from)) {
    throw new RunTransitionError(from, transition);
  }
  if (transition === "answer" && ctx.by !== "answer_rpc") {
    throw new RunTransitionError(from, transition, "only the answer RPC may move a run to queued");
  }
  return rule.to;
}
