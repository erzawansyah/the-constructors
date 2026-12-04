/**
 * Orchestrator: advances one claimed run through the Stage_Registry
 * (pipeline-skeleton design, "Orchestrator" and "Error Handling").
 *
 * Control flow only. Every database write goes through the injected
 * `StageRunners`, so the loop is unit-testable. The module imports no Next.js
 * code, no model factory and no SDK member, so it runs in the plain-Node worker.
 *
 * Any `lost_run` result stops the function at once with no further write.
 */
import path from "node:path";

import { ConfigError } from "@/lib/config/errors";
import { CONFIG_FILES, type ConfigFileId } from "@/lib/config/files";
import { getByPath } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";

import {
  buildHashEntry,
  planValueEntries,
  type ConfigRead,
  type HashEntry,
  type ValueEntry,
} from "./config-snapshot";
import {
  stageOutcomeSchema,
  NonRetryableStageFailure,
  type EarlyEndOutcome,
  type LoopReason,
  type StageContext,
  type StageImplementation,
  type StageOutcome,
} from "./outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "./registry";
import { serializeResumeState, type ResumeState } from "./resume-state";
import { nextStatus } from "./state-machine";

/** Result of every worker-side write that changes a running run. */
export type WriteResult = "applied" | "lost_run";

export type AttemptEndStatus = "succeeded" | "failed" | "looped_back";

export type FailureReason = Readonly<Record<string, string>>;

export interface StartAttemptParams {
  stage: StageName;
  attempt: number;
  loopRound: number;
  isStub: boolean;
}

export interface EndAttemptParams {
  attemptId: string;
  status: AttemptEndStatus;
  errorMessage: string | null;
  /** Written to the run with `current_stage`; null leaves the run unchanged. */
  resumeState: ResumeState | null;
  /** Set only with status `looped_back` (the RPC's `p_loop_reason`). */
  loopReason: LoopReason | null;
  /** Validated stage output for a `persistOutput` stage; null otherwise (`p_output`). */
  output: unknown | null;
}

export interface OpenInterruptParams {
  attemptId: string;
  stage: StageName;
  question: string;
  options: readonly string[] | null;
  /** Machine-readable question purpose; null when the stage gave none (`p_purpose`). */
  purpose: string | null;
  resumeState: ResumeState;
}

export interface AbandonRunParams {
  /** Null when no attempt is open (abandon at a Stage_Boundary). */
  attemptId: string | null;
  resumeState: ResumeState;
}

export interface FinishRunParams {
  attemptId: string | null;
  /** Required when `attemptId` is set. */
  attemptStatus: "succeeded" | "failed" | "ended_early" | "cancelled" | null;
  errorMessage: string | null;
  status: "succeeded" | "failed" | "cancelled";
  failureReason: FailureReason | null;
  earlyEndOutcome: EarlyEndOutcome | null;
  /** Validated stage output for a `persistOutput` stage (`p_output`); null otherwise. */
  output: unknown | null;
}

export interface AppendConfigSnapshotParams {
  hashEntry: HashEntry | null;
  valueEntries: readonly ValueEntry[];
}

export interface StageRunners {
  startAttempt(
    params: StartAttemptParams,
  ): Promise<{ result: "applied"; attemptId: string } | { result: "lost_run" }>;
  endAttempt(params: EndAttemptParams): Promise<WriteResult>;
  openInterrupt(params: OpenInterruptParams): Promise<WriteResult>;
  abandonRun(params: AbandonRunParams): Promise<WriteResult>;
  finishRun(params: FinishRunParams): Promise<WriteResult>;
  appendConfigSnapshot(
    params: AppendConfigSnapshotParams,
  ): Promise<WriteResult>;
  heartbeat(): Promise<WriteResult>;
  readCancelRequested(): Promise<boolean>;
}

/** One earlier Stage_Attempt of the run (a `stage_results` row). */
export interface AttemptRecord {
  stage: StageName;
  loopRound: number;
  status: string;
}

/** The answered question the run resumes with. */
export interface ResumeInterrupt {
  id: string;
  options: readonly string[] | null;
  answer: unknown;
}

export interface ClaimedRun {
  runId: string;
  creatorRole: "scientist" | "business";
  /** Already parsed with `parseResumeState`. */
  resumeState: ResumeState;
  /** Set when `resumeState.pendingInterruptId` is set; the answered interrupt. */
  pendingInterrupt: ResumeInterrupt | null;
  /** Earlier attempts of this run, used for attempt numbers and retry counts. */
  attemptHistory: readonly AttemptRecord[];
  /** `config_snapshot.values` recorded so far. */
  recordedValues: readonly ValueEntry[];
  /** Hashes of the config files at this claim; null appends no hash entry. */
  claimHashes: Readonly<Record<string, string>> | null;
  configOptions?: LoadOptions;
}

/**
 * Pure check of an answer found on resume (Requirement 6.10). With options
 * set, the answer must be one of them; without options any non-null answer
 * (free text) is accepted.
 */
export function checkResumeAnswer(
  interrupt: Pick<ResumeInterrupt, "options">,
  answer: unknown,
): boolean {
  if (answer === undefined || answer === null) return false;
  if (interrupt.options === null) return true;
  return typeof answer === "string" && interrupt.options.includes(answer);
}

/** Thrown to unwind when a write reports `lost_run`. */
class LostRun extends Error {}

class StageAborted extends Error {}

class StageTimeout extends Error {
  constructor(stage: StageName, key: string) {
    super(`Stage ${stage} exceeded the time limit set by ${key}.`);
    this.name = "StageTimeout";
  }
}

class InvalidLoopBack extends Error {}

const TIMEOUT_KEY = "stages.attempt_timeout_seconds";
const LITERATURE_TIMEOUT_KEY = "stages.literature_attempt_timeout_seconds";
const ITEM_WRITER_TIMEOUT_KEY = "stages.item_writer_attempt_timeout_seconds";
const LANGUAGE_REVIEWER_TIMEOUT_KEY =
  "stages.language_reviewer_attempt_timeout_seconds";
const CONTENT_PANEL_TIMEOUT_KEY =
  "stages.content_panel_attempt_timeout_seconds";

const STRUCTURAL_SCREENING_TIMEOUT_KEY =
  "stages.structural_screening_attempt_timeout_seconds";

const SIMULATION_TIMEOUT_KEY = "stages.simulation_attempt_timeout_seconds";

/** The timeout key name of a stage. Chooses a key, never a value. */
export function timeoutKeyFor(stage: StageName): string {
  if (stage === "simulation") return SIMULATION_TIMEOUT_KEY;
  if (stage === "structural_screening") return STRUCTURAL_SCREENING_TIMEOUT_KEY;
  if (stage === "item_writer") return ITEM_WRITER_TIMEOUT_KEY;
  if (stage === "language_reviewer") return LANGUAGE_REVIEWER_TIMEOUT_KEY;
  if (stage === "content_panel") return CONTENT_PANEL_TIMEOUT_KEY;
  return stage === "literature" ? LITERATURE_TIMEOUT_KEY : TIMEOUT_KEY;
}

const MAX_ATTEMPTS_KEY = "stages.max_attempts";
const RETRY_BACKOFF_KEY = "stages.retry_backoff_seconds";

/**
 * HTTP status codes of a provider throttle or outage (protocol constants, not
 * config values): too many requests, server errors and "overloaded".
 */
const TRANSIENT_PROVIDER_STATUSES: ReadonlySet<number> = new Set([
  429, 500, 502, 503, 504, 529,
]);

/** `name` of the SDK error class for a throttled provider. */
const THROTTLED_ERROR_NAME = "ModelThrottledError";

/**
 * True when `value` or an error in its `cause` chain is a transient provider
 * error: a numeric `status` or `statusCode` in TRANSIENT_PROVIDER_STATUSES, or
 * the SDK's throttle error class (matched by `name`, because this module
 * imports no SDK member). Cycle-safe. Reads no message text.
 */
export function isTransientProviderError(value: unknown): boolean {
  const visited = new Set<object>();
  let node: unknown = value;
  while (typeof node === "object" && node !== null && !visited.has(node)) {
    visited.add(node);
    const record = node as {
      status?: unknown;
      statusCode?: unknown;
      name?: unknown;
      cause?: unknown;
    };
    for (const code of [record.status, record.statusCode]) {
      if (typeof code === "number" && TRANSIENT_PROVIDER_STATUSES.has(code)) {
        return true;
      }
    }
    if (record.name === THROTTLED_ERROR_NAME) return true;
    node = record.cause;
  }
  return false;
}

/** Resolves after `ms`, or at once when `signal` aborts. */
function waitOrAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
const ITEM_WRITER_INDEX = STAGE_ORDER.indexOf("item_writer");

function applied(result: WriteResult): void {
  if (result === "lost_run") throw new LostRun();
}

function raceStage(
  impl: StageImplementation,
  ctx: StageContext,
  timeoutSeconds: number,
  timeoutKey: string,
  signal: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    // seconds to milliseconds is a unit conversion, not a config value
    const timer = setTimeout(
      () => reject(new StageTimeout(impl.name, timeoutKey)),
      timeoutSeconds * 1000,
    );
    const onAbort = () => reject(new StageAborted());
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve()
      .then(() => impl.run(ctx))
      .then(resolve, reject)
      .finally(() => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      });
  });
}

/**
 * Advances one claimed run until it asks, abandons, finishes, loses the run or
 * is cancelled. Resolves without throwing for every handled outcome.
 */
export async function runClaimedRun(
  run: ClaimedRun,
  deps: StageRunners,
  signal: AbortSignal,
): Promise<void> {
  let resume: ResumeState = run.resumeState;
  let pending: ResumeInterrupt | null = run.pendingInterrupt;
  const history: AttemptRecord[] = [...run.attemptHistory];
  const recorded: ValueEntry[] = [...run.recordedValues];
  const reads: ConfigRead[] = [];
  let hashPending = run.claimHashes !== null;
  let currentStage: StageName = resume.nextStage;
  let openAttemptId: string | null = null;
  let boundReached: { reason: LoopReason } | undefined;

  const readConfig = (file: ConfigFileId, key: string): number => {
    const value = getByPath(file, key, run.configOptions);
    if (typeof value !== "number") {
      throw new Error(`Config value ${key} of ${file} is not a number.`);
    }
    reads.push({
      at: new Date().toISOString(),
      key,
      file: CONFIG_FILES[file].fileName,
      value,
    });
    return value;
  };

  const flushSnapshot = async (): Promise<void> => {
    const planned = planValueEntries(recorded, reads);
    reads.length = 0;
    const hashEntry =
      hashPending && run.claimHashes !== null
        ? buildHashEntry(new Date().toISOString(), { ...run.claimHashes })
        : null;
    if (hashEntry === null && planned.length === 0) return;
    applied(
      await deps.appendConfigSnapshot({ hashEntry, valueEntries: planned }),
    );
    hashPending = false;
    recorded.push(...planned);
  };

  const failureReason = (err: unknown): FailureReason => {
    if (err instanceof ConfigError) {
      return {
        code: "config_error",
        copy_key: "pipeline_run.failed_config",
        stage: currentStage,
        config_file: err.file ? path.basename(err.file) : "",
        config_key: err.key,
      };
    }
    if (err instanceof NonRetryableStageFailure) {
      return {
        ...err.details,
        code: err.code,
        copy_key: err.copyKey,
        stage: currentStage,
      };
    }
    return {
      code: "unexpected_error",
      copy_key: "pipeline_run.failed_generic",
      stage: currentStage,
    };
  };

  const finishFailed = async (reason: FailureReason, message: string) => {
    nextStatus("running", "fail", { by: "worker" });
    const attemptId = openAttemptId;
    openAttemptId = null;
    applied(
      await deps.finishRun({
        attemptId,
        attemptStatus: attemptId === null ? null : "failed",
        errorMessage: attemptId === null ? null : message,
        status: "failed",
        failureReason: reason,
        earlyEndOutcome: null,
        output: null,
      }),
    );
  };

  const abandon = async () => {
    nextStatus("running", "abandon", { by: "worker" });
    const attemptId = openAttemptId;
    openAttemptId = null;
    applied(await deps.abandonRun({ attemptId, resumeState: resume }));
  };

  try {
    await flushSnapshot();

    if (pending !== null && !checkResumeAnswer(pending, pending.answer)) {
      // No answer is passed to the stage.
      throw new Error(
        "The answer found on resume is not one of the question's options.",
      );
    }

    for (;;) {
      currentStage = resume.nextStage;
      const impl = STAGE_REGISTRY[currentStage];

      if (signal.aborted) {
        await abandon();
        return;
      }
      if (await deps.readCancelRequested()) {
        nextStatus("running", "cancel", { by: "worker" });
        applied(
          await deps.finishRun({
            attemptId: null,
            attemptStatus: null,
            errorMessage: null,
            status: "cancelled",
            failureReason: null,
            earlyEndOutcome: null,
            output: null,
          }),
        );
        return;
      }

      const maxAttempts = readConfig("runtime", MAX_ATTEMPTS_KEY);
      const timeoutKey = timeoutKeyFor(currentStage);
      const timeoutSeconds = readConfig("runtime", timeoutKey);
      await flushSnapshot();

      const inRound = history.filter(
        (h) => h.stage === currentStage && h.loopRound === resume.loopRound,
      );
      const started = await deps.startAttempt({
        stage: currentStage,
        attempt: inRound.length + 1,
        loopRound: resume.loopRound,
        isStub: impl.isStub,
      });
      if (started.result === "lost_run") throw new LostRun();
      openAttemptId = started.attemptId;

      let outcome: StageOutcome;
      try {
        const ctx: StageContext = {
          runId: run.runId,
          creatorRole: run.creatorRole,
          input: impl.inputSchema.parse(resume.stageInput),
          stageResultId: started.attemptId,
          resumeState: resume,
          ...(pending !== null ? { answer: pending.answer } : {}),
          ...(boundReached !== undefined ? { boundReached } : {}),
        };
        const raw: unknown = await raceStage(
          impl,
          ctx,
          timeoutSeconds,
          timeoutKey,
          signal,
        );
        const parsed = stageOutcomeSchema.safeParse(raw);
        if (!parsed.success) {
          if (
            typeof raw === "object" &&
            raw !== null &&
            (raw as { kind?: unknown }).kind === "loop_back"
          ) {
            // An invalid loop_back is a stage bug, not a transient failure.
            throw new InvalidLoopBack(
              `Stage ${currentStage} returned loop_back with a missing or unknown reason.`,
            );
          }
          throw parsed.error;
        }
        outcome = parsed.data;
        if (outcome.kind === "completed") {
          impl.outputSchema.parse(outcome.output);
        }
      } catch (err) {
        if (err instanceof LostRun) throw err;
        if (err instanceof StageAborted) {
          await abandon();
          return;
        }
        if (err instanceof ConfigError) throw err; // no retry
        if (err instanceof NonRetryableStageFailure) throw err; // no retry
        if (err instanceof InvalidLoopBack) throw err; // no retry
        const message = err instanceof Error ? err.message : String(err);
        const attemptId = openAttemptId;
        openAttemptId = null;
        applied(
          await deps.endAttempt({
            attemptId: attemptId as string,
            status: "failed",
            errorMessage: message,
            resumeState: null,
            loopReason: null,
            output: null,
          }),
        );
        history.push({
          stage: currentStage,
          loopRound: resume.loopRound,
          status: "failed",
        });
        const failed = history.filter(
          (h) =>
            h.stage === currentStage &&
            h.loopRound === resume.loopRound &&
            h.status === "failed",
        ).length;
        if (failed >= maxAttempts) {
          nextStatus("running", "fail", { by: "worker" });
          applied(
            await deps.finishRun({
              attemptId: null,
              attemptStatus: null,
              errorMessage: null,
              status: "failed",
              failureReason: {
                code: "attempts_exhausted",
                copy_key: "pipeline_run.failed_attempts",
                stage: currentStage,
              },
              earlyEndOutcome: null,
              output: null,
            }),
          );
          return;
        }
        if (isTransientProviderError(err)) {
          // A provider throttle or outage: wait before the next attempt, so
          // the attempts do not all meet the same outage. The wait doubles on
          // each further failed attempt and ends at once when the run aborts;
          // the checks at the top of the loop then abandon or cancel as usual.
          const backoffSeconds = readConfig("runtime", RETRY_BACKOFF_KEY);
          // seconds to milliseconds is a unit conversion, not a config value
          await waitOrAbort(backoffSeconds * 2 ** (failed - 1) * 1000, signal);
        }
        continue;
      }

      const attemptId = openAttemptId as string;
      const record = (status: string) =>
        history.push({
          stage: currentStage,
          loopRound: resume.loopRound,
          status,
        });

      if (outcome.kind === "completed") {
        const index = STAGE_ORDER.indexOf(currentStage);
        if (currentStage === "reporter") {
          nextStatus("running", "complete", { by: "worker" });
          openAttemptId = null;
          applied(
            await deps.finishRun({
              attemptId,
              attemptStatus: "succeeded",
              errorMessage: null,
              status: "succeeded",
              failureReason: null,
              earlyEndOutcome: null,
              // Already validated by impl.outputSchema.parse above.
              output: impl.persistOutput ? outcome.output : null,
            }),
          );
          return;
        }
        const next = STAGE_ORDER[index + 1];
        const advanced = serializeResumeState({
          ...resume,
          nextStage: next,
          stageInput: outcome.output,
          pendingInterruptId: null,
          itemWriterInput:
            next === "item_writer" ? outcome.output : resume.itemWriterInput,
        });
        openAttemptId = null;
        applied(
          await deps.endAttempt({
            attemptId,
            status: "succeeded",
            errorMessage: null,
            resumeState: advanced,
            loopReason: null,
            output: impl.persistOutput ? outcome.output : null,
          }),
        );
        record("succeeded");
        resume = advanced;
        pending = null;
        boundReached = undefined;
        continue;
      }

      if (outcome.kind === "ask") {
        nextStatus("running", "ask", { by: "worker" });
        openAttemptId = null;
        applied(
          await deps.openInterrupt({
            attemptId,
            stage: currentStage,
            question: outcome.question,
            options: outcome.options,
            purpose: outcome.purpose ?? null,
            resumeState: serializeResumeState({
              ...resume,
              pendingInterruptId: null, // the RPC sets the new interrupt id
            }),
          }),
        );
        return;
      }

      if (outcome.kind === "end_early") {
        nextStatus("running", "early_end", { by: "worker" });
        openAttemptId = null;
        applied(
          await deps.finishRun({
            attemptId,
            attemptStatus: "ended_early",
            errorMessage: null,
            status: "succeeded",
            failureReason: null,
            earlyEndOutcome: outcome.outcome,
            output: null,
          }),
        );
        return;
      }

      // loop_back
      const reason = outcome.reason;
      if (STAGE_ORDER.indexOf(currentStage) <= ITEM_WRITER_INDEX) {
        throw new InvalidLoopBack(
          `Stage ${currentStage} returned loop_back, which is not allowed at or before item_writer.`,
        );
      }
      if (reason === "panel_revision" && currentStage !== "content_panel") {
        throw new InvalidLoopBack(
          `Stage ${currentStage} returned loop_back with reason panel_revision.`,
        );
      }
      if (boundReached !== undefined) {
        throw new InvalidLoopBack(
          `Stage ${currentStage} returned loop_back again after its bound was reached.`,
        );
      }
      const bound =
        reason === "panel_revision"
          ? readConfig("procedure", "content_panel.max_revision_rounds")
          : run.creatorRole === "scientist"
            ? readConfig("procedure", "rewrite.max_rounds_scientist")
            : readConfig("procedure", "rewrite.max_rounds_business");
      await flushSnapshot();

      if (resume.loopCounts[reason] + 1 > bound) {
        // Bound reached: no loop. Close this attempt and rerun the stage with
        // "bound reached"; the attempt status set has no better value than
        // `succeeded`, and `succeeded` does not count toward the retry limit.
        openAttemptId = null;
        applied(
          await deps.endAttempt({
            attemptId,
            status: "succeeded",
            errorMessage: null,
            resumeState: null,
            loopReason: null,
            output: null,
          }),
        );
        record("succeeded");
        boundReached = { reason };
        continue;
      }

      if (resume.itemWriterInput == null) {
        throw new InvalidLoopBack(
          "The input of item_writer is missing from Resume_State, so the run cannot loop back.",
        );
      }
      const looped = serializeResumeState({
        nextStage: "item_writer",
        loopRound: resume.loopRound + 1,
        loopCounts: {
          ...resume.loopCounts,
          [reason]: resume.loopCounts[reason] + 1,
        },
        stageInput: resume.itemWriterInput,
        pendingInterruptId: null,
        itemWriterInput: resume.itemWriterInput,
      });
      openAttemptId = null;
      applied(
        await deps.endAttempt({
          attemptId,
          status: "looped_back",
          errorMessage: null,
          resumeState: looped,
          loopReason: reason,
          output: null,
        }),
      );
      record("looped_back");
      resume = looped;
      pending = null;
    }
  } catch (err) {
    if (err instanceof LostRun) return;
    const message = err instanceof Error ? err.message : String(err);
    await finishFailed(failureReason(err), message).catch((inner: unknown) => {
      if (inner instanceof LostRun) return;
      throw inner;
    });
  }
}
