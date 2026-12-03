import "server-only";
/**
 * Run_Read_Model (pipeline-skeleton Requirement 14, design "Run_Read_Model").
 *
 * Reads through the Session_Client, so RLS limits every read to the caller's
 * own runs. Selects no `resume_state`, no `worker_state` data and no
 * `stage_results.error_message`. Loop_Round and the Loop_Counts come from
 * `stage_results` rows only, never from `resume_state` (Requirement 8.11).
 */
import { z } from "zod";
import {
  interviewBriefSchema,
  type InterviewBrief,
} from "@/agents/interviewer/brief-schema";

import { get } from "@/lib/config";
import { copy, type CopyKeyPath } from "@/lib/copy/copy";
import { createClient } from "@/lib/supabase/server";

import {
  earlyEndOutcomeSchema,
  LOOP_REASONS,
  type EarlyEndOutcome,
  type LoopReason,
} from "./outcomes";
import { STAGE_ORDER, type StageName } from "./registry";
import type { RunStatus } from "./state-machine";

export type StageAttemptStatus =
  | "running"
  | "succeeded"
  | "failed"
  | "asked"
  | "ended_early"
  | "looped_back"
  | "abandoned"
  | "cancelled";

export type StageNameKey = `stage_names.${StageName}`;

/** Whether all, some or none of the run's attempts are Stub_Stage attempts. */
export type StubCoverage = "all" | "some" | "none";

export interface RunView {
  status: RunStatus;
  currentStage: StageName | null;
  loopRound: number;
  loopCounts: Record<LoopReason, number>;
  stubCoverage: StubCoverage;
  /** Interview_Brief, set when the latest interviewer attempt succeeded and its output parses. */
  brief: InterviewBrief | null;
  requestText: string | null;
  stages: Array<{
    name: StageName;
    nameKey: StageNameKey;
    status: StageAttemptStatus | "not_started";
    attempt: number;
    isStub: boolean;
  }>;
  openQuestion?: {
    id: string;
    stage: StageName;
    question: string;
    options: string[] | null;
  };
  terminal?: {
    earlyEnd?: EarlyEndOutcome;
    failure?: RunFailure;
  };
}

export interface RunFailure {
  code: string;
  copyKey: string;
  stage: StageName | null;
  stageNameKey: StageNameKey | null;
  configFile?: string;
  configKey?: string;
}

/** Rows as selected by `getRunView`. Extra fields on a row are ignored. */
export interface RunRow {
  status: RunStatus;
  current_stage: string | null;
  early_end_outcome?: unknown;
  failure_reason?: unknown;
  request_text?: string | null;
}
export interface AttemptRow {
  stage_name: string;
  status: string;
  attempt: number;
  loop_round: number;
  is_stub: boolean;
  started_at?: string | null;
  /** `metrics->>loop_reason`, selected as an alias. */
  loop_reason?: string | null;
}
export interface InterruptRow {
  id: string;
  stage: string;
  question: string;
  options: unknown;
}
export interface RunRows {
  run: RunRow;
  attempts: readonly AttemptRow[];
  /** Unanswered interrupts of the run. */
  openInterrupts: readonly InterruptRow[];
  /** `metrics.output` of the succeeded interviewer attempts, newest first. */
  interviewerOutputs?: readonly unknown[];
}

const STAGE_SET: ReadonlySet<string> = new Set(STAGE_ORDER);
const isStageName = (s: unknown): s is StageName =>
  typeof s === "string" && STAGE_SET.has(s);
const nameKey = (s: StageName): StageNameKey => `stage_names.${s}`;

const failureSchema = z.object({
  code: z.string().min(1),
  copy_key: z.string().min(1),
  stage: z.string().nullish(),
  config_file: z.string().optional(),
  config_key: z.string().optional(),
});
const optionsSchema = z.array(z.string()).nullable();

function isNewer(a: AttemptRow, b: AttemptRow): boolean {
  if (a.loop_round !== b.loop_round) return a.loop_round > b.loop_round;
  if (a.attempt !== b.attempt) return a.attempt > b.attempt;
  return (a.started_at ?? "") > (b.started_at ?? "");
}

function stubCoverageOf(attempts: readonly AttemptRow[]): StubCoverage {
  const stubs = attempts.filter((a) => a.is_stub).length;
  if (stubs === 0) return "none";
  return stubs === attempts.length ? "all" : "some";
}

/** Pure mapping of the selected rows to the view. */
export function toRunView(rows: RunRows): RunView {
  const { run, attempts, openInterrupts, interviewerOutputs = [] } = rows;

  const latest = new Map<StageName, AttemptRow>();
  let loopRound = 0;
  const loopCounts: Record<LoopReason, number> = {
    panel_revision: 0,
    too_few_items: 0,
  };
  for (const a of attempts) {
    loopRound = Math.max(loopRound, a.loop_round);
    if (a.status === "looped_back") {
      const reason = LOOP_REASONS.find((r) => r === a.loop_reason);
      if (reason) loopCounts[reason] += 1;
    }
    if (!isStageName(a.stage_name)) continue;
    const prev = latest.get(a.stage_name);
    if (!prev || isNewer(a, prev)) latest.set(a.stage_name, a);
  }

  const stages = STAGE_ORDER.map((name) => {
    const a = latest.get(name);
    return {
      name,
      nameKey: nameKey(name),
      status: a ? (a.status as StageAttemptStatus) : ("not_started" as const),
      attempt: a ? a.attempt : 0,
      isStub: a ? a.is_stub : false,
    };
  });

  const view: RunView = {
    status: run.status,
    currentStage: isStageName(run.current_stage) ? run.current_stage : null,
    loopRound,
    loopCounts,
    stubCoverage: stubCoverageOf(attempts),
    brief: null,
    requestText: typeof run.request_text === "string" ? run.request_text : null,
    stages,
  };

  if (latest.get("interviewer")?.status === "succeeded") {
    for (const output of interviewerOutputs) {
      const parsed = interviewBriefSchema.safeParse(output);
      if (parsed.success) {
        view.brief = parsed.data;
        break;
      }
    }
  }
  if (run.status === "awaiting_input") {
    const q = openInterrupts.find((i) => isStageName(i.stage));
    if (q) {
      const options = optionsSchema.safeParse(q.options);
      view.openQuestion = {
        id: q.id,
        stage: q.stage as StageName,
        question: q.question,
        options: options.success ? options.data : null,
      };
    }
  }

  if (
    run.status === "succeeded" ||
    run.status === "failed" ||
    run.status === "cancelled"
  ) {
    const terminal: NonNullable<RunView["terminal"]> = {};
    const early = earlyEndOutcomeSchema.safeParse(run.early_end_outcome);
    if (early.success) terminal.earlyEnd = early.data;
    const f = failureSchema.safeParse(run.failure_reason);
    if (f.success) {
      const stage = isStageName(f.data.stage) ? f.data.stage : null;
      terminal.failure = {
        code: f.data.code,
        copyKey: f.data.copy_key,
        stage,
        stageNameKey: stage ? nameKey(stage) : null,
        ...(f.data.config_file ? { configFile: f.data.config_file } : {}),
        ...(f.data.config_key ? { configKey: f.data.config_key } : {}),
      };
    }
    view.terminal = terminal;
  }

  return view;
}

/**
 * Renders the Creator-facing failure text. `{stage}` comes from
 * `stage_names.<stage>` only, with no fallback to the raw Stage_Name or a
 * `labels.*` key. The `stage_names` keys are Drafted_Chrome_Keys: a null or
 * missing key fails copy-text.yaml validation at load (Requirements 13.8, 13.9).
 */
export function renderFailureText(failure: RunFailure): string {
  if (failure.code === "attempts_exhausted") {
    if (!failure.stageNameKey) {
      throw new Error(
        "Failure reason attempts_exhausted carries no stage; cannot fill {stage}.",
      );
    }
    return copy("pipeline_run.failed_attempts", {
      stage: get("copy", failure.stageNameKey),
    });
  }
  if (failure.code === "config_error") {
    if (!failure.configKey) {
      throw new Error("Failure reason config_error carries no config key.");
    }
    return copy("pipeline_run.failed_config", { key: failure.configKey });
  }
  return copy(failure.copyKey as CopyKeyPath);
}

/** Postgres code for an invalid uuid text: the same empty result as unknown. */
const INVALID_TEXT_REPRESENTATION = "22P02";

export async function getRunView(runId: string): Promise<RunView | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const runRes = await supabase
    .from("pipeline_runs")
    .select(
      "status, current_stage, early_end_outcome, failure_reason, request_text",
    )
    .eq("id", runId)
    .maybeSingle();
  if (runRes.error) {
    if (runRes.error.code === INVALID_TEXT_REPRESENTATION) return null;
    throw new Error(`Run read failed: ${runRes.error.message}`);
  }
  if (!runRes.data) return null;

  const attemptsRes = await supabase
    .from("stage_results")
    .select(
      "stage_name, status, attempt, loop_round, is_stub, started_at, loop_reason:metrics->>loop_reason",
    )
    .eq("run_id", runId);
  if (attemptsRes.error) {
    throw new Error(`Attempt read failed: ${attemptsRes.error.message}`);
  }

  const interruptsRes = await supabase
    .from("interrupts")
    .select("id, stage, question, options")
    .eq("run_id", runId)
    .is("answered_at", null)
    .order("created_at", { ascending: true });
  if (interruptsRes.error) {
    throw new Error(`Interrupt read failed: ${interruptsRes.error.message}`);
  }

  const outputsRes = await supabase
    .from("stage_results")
    .select("output:metrics->output")
    .eq("run_id", runId)
    .eq("stage_name", "interviewer")
    .eq("status", "succeeded")
    .order("loop_round", { ascending: false })
    .order("attempt", { ascending: false });
  if (outputsRes.error) {
    throw new Error(`Interview output read failed: ${outputsRes.error.message}`);
  }
  return toRunView({
    interviewerOutputs: (
      (outputsRes.data ?? []) as unknown as Array<{ output: unknown }>
    ).map((r) => r.output),
    run: runRes.data as unknown as RunRow,
    attempts: (attemptsRes.data ?? []) as unknown as AttemptRow[],
    openInterrupts: (interruptsRes.data ?? []) as unknown as InterruptRow[],
  });
}
