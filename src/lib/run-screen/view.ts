/**
 * Display model of the run screen. Pure and client-safe: no directive, no value
 * import from src/pipeline/, src/lib/copy/ or Supabase. Type-only imports create
 * no import-graph edge.
 */
import type { StageName } from "@/pipeline/registry";
import type { StageAttemptStatus, StubCoverage } from "@/pipeline/read-model";
import type { RunStatus } from "@/pipeline/state-machine";

export const TERMINAL_RUN_STATUSES = [
  "succeeded",
  "failed",
  "cancelled",
] as const satisfies readonly RunStatus[];

export const RUN_STATUSES = [
  "queued",
  "running",
  "awaiting_input",
  "succeeded",
  "failed",
  "cancelled",
] as const satisfies readonly RunStatus[];

export const ATTEMPT_STATUS_VALUES = [
  "not_started",
  "running",
  "succeeded",
  "failed",
  "asked",
  "ended_early",
  "looped_back",
  "abandoned",
  "cancelled",
] as const satisfies readonly (StageAttemptStatus | "not_started")[];

export type DisplayAttemptStatus = (typeof ATTEMPT_STATUS_VALUES)[number];

/** Displayed_Stage_Status (run-screen 16.1): the nine attempt values plus `answered`. */
export const STAGE_DISPLAY_STATUS_VALUES = [
  ...ATTEMPT_STATUS_VALUES,
  "answered",
] as const;

export type StageDisplayStatus = (typeof STAGE_DISPLAY_STATUS_VALUES)[number];

/** 16.1, 16.2: only an `asked` slot depends on the Run_Status. */
export function displayStageStatus(
  attempt: DisplayAttemptStatus,
  run: RunStatus,
): StageDisplayStatus {
  if (attempt !== "asked") return attempt;
  if (run === "awaiting_input") return "asked";
  if (run === "cancelled") return "cancelled";
  return "answered";
}

export function isTerminalStatus(s: RunStatus): boolean {
  return (TERMINAL_RUN_STATUSES as readonly RunStatus[]).includes(s);
}

export const shouldStopPolling = isTerminalStatus;

export type TerminalDisplay =
  | { kind: "succeeded"; linkText: string; href: string }
  | { kind: "early_end"; heading: string; body: string; stageLine: string }
  | { kind: "failed"; body: string; configFileLine: string | null }
  | { kind: "cancelled" };

/** Read-only Interview_Brief, every text already resolved from copy (run-screen follow-up 4). */
export type BriefDisplay = {
  heading: string;
  constructLabel: string;
  constructName: string;
  entries: Array<{ id: string; label: string; value: string }>;
  classificationLabel: string;
  classificationValue: string;
};

export const STUB_COVERAGE_VALUES = [
  "all",
  "some",
  "none",
] as const satisfies readonly StubCoverage[];

export type RunScreenView = {
  status: RunStatus;
  currentStage: StageName | null;
  stubCoverage: StubCoverage;
  /** True while a queued run waits for the next interviewer question after an answer. */
  preparingNextQuestion: boolean;
  brief: BriefDisplay | null;
  stages: Array<{ name: StageName; status: StageDisplayStatus }>;
  openQuestion: {
    id: string;
    stage: StageName;
    question: string;
    options: string[] | null;
  } | null;
  terminal: TerminalDisplay | null;
};

export type PollResult =
  | { kind: "view"; view: RunScreenView }
  | { kind: "not_found" }
  | { kind: "reload" };

export type RunScreenLabels = {
  runStatus: Record<RunStatus, string>;
  attemptStatus: Record<DisplayAttemptStatus, string>;
  answeredLabel: string;
  stageNames: Record<StageName, string>;
  heading: string;
  stagesHeading: string;
  currentStepLabel: string;
  questionHeading: string;
  answerOptionsLabel: string;
  answerTextLabel: string;
  answerSubmit: string;
  answerEmpty: string;
  answerSent: string;
  cancelButton: string;
  cancelPrompt: string;
  cancelYes: string;
  cancelNo: string;
  pollError: string;
  notFound: string;
  backToDashboard: string;
  stubNotice: string;
  partialStubNotice: string;
  preparingNextQuestion: string;
};

export type Tone = "neutral" | "active" | "waiting" | "kept" | "dropped";

export const RUN_STATUS_TONE: Record<RunStatus, Tone> = {
  queued: "active",
  running: "active",
  awaiting_input: "waiting",
  succeeded: "neutral",
  failed: "dropped",
  cancelled: "neutral",
};

export const ATTEMPT_STATUS_TONE: Record<DisplayAttemptStatus, Tone> = {
  not_started: "neutral",
  running: "active",
  succeeded: "kept",
  failed: "dropped",
  asked: "waiting",
  ended_early: "neutral",
  looped_back: "neutral",
  abandoned: "neutral",
  cancelled: "neutral",
};

export const STAGE_STATUS_TONE: Record<StageDisplayStatus, Tone> = {
  ...ATTEMPT_STATUS_TONE,
  answered: "neutral",
};

export type RunListRow = {
  id: string;
  status: RunStatus;
  requestText: string | null;
  createdAt: string;
};

/**
 * Non-terminal runs first, then terminal; each group newest createdAt first.
 * Ties keep input order (Array.prototype.sort is stable). Returns a new array.
 */
export function orderRunList<
  T extends { status: RunStatus; createdAt: string },
>(rows: readonly T[]): T[] {
  const keyed = rows.map((row, index) => {
    const time = Date.parse(row.createdAt);
    if (Number.isNaN(time)) {
      throw new Error(
        `Run list row has an unparsable createdAt: ${JSON.stringify(row.createdAt)}.`,
      );
    }
    return { row, time, terminal: isTerminalStatus(row.status), index };
  });
  keyed.sort((a, b) => {
    if (a.terminal !== b.terminal) return a.terminal ? 1 : -1;
    if (a.time !== b.time) return b.time - a.time;
    return a.index - b.index;
  });
  return keyed.map((k) => k.row);
}
