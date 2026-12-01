/**
 * Claim, sweep and claim loading (pipeline-skeleton design, "Worker").
 * Plain Node: no `server-only`. Config values are never read here except the
 * file hashes recorded at the claim; the timeout for the sweep is passed in.
 */
import { z } from "zod";

import { getConfigHashes } from "@/lib/config/hash";
import type { LoadOptions } from "@/lib/config/paths";

import type {
  AttemptRecord,
  ClaimedRun,
  ResumeInterrupt,
} from "./orchestrator";
import type { ValueEntry } from "./config-snapshot";
import { STAGE_ORDER } from "./registry";
import { initialResumeState, parseResumeState } from "./resume-state";
import type { PipelineClient } from "./traceability";

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what} failed: ${error.message}`);
}

/** Claims the oldest queued run; null when none is queued. */
export async function claimNextRun(
  client: PipelineClient,
  workerId: string,
): Promise<string | null> {
  const { data, error } = await client.rpc("claim_next_run", {
    p_worker_id: workerId,
  });
  if (error) fail("RPC claim_next_run", error);
  return typeof data === "string" && data.length > 0 ? data : null;
}

/** Marks stale running runs failed or cancelled; returns their ids. */
export async function sweepStaleRuns(
  client: PipelineClient,
  timeoutSeconds: number,
): Promise<string[]> {
  const { data, error } = await client.rpc("sweep_stale_runs", {
    p_timeout_seconds: timeoutSeconds,
  });
  if (error) fail("RPC sweep_stale_runs", error);
  return Array.isArray(data) ? (data as string[]) : [];
}

const runRowSchema = z.object({
  id: z.string(),
  creator_role: z.enum(["scientist", "business"]),
  request_text: z.string().nullable(),
  resume_state: z.unknown(),
  config_snapshot: z.unknown(),
});

const valueEntrySchema = z.object({
  at: z.string(),
  key: z.string(),
  file: z.string(),
  value: z.unknown(),
});

const snapshotSchema = z
  .object({ values: z.array(valueEntrySchema).optional() })
  .passthrough();

const attemptRowSchema = z.object({
  stage_name: z.enum(STAGE_ORDER),
  loop_round: z.number().int(),
  status: z.string(),
});

const interruptRowSchema = z.object({
  id: z.string(),
  options: z.array(z.string()).nullable(),
  answer: z.unknown(),
});

function isEmptyJson(value: unknown): boolean {
  return value === null || value === undefined;
}

/**
 * Loads the `ClaimedRun` of a run this worker has just claimed: role,
 * parsed (or initial) Resume_State, attempt history, recorded config values,
 * the hashes of the config files at this claim, and the answered interrupt
 * when the Resume_State names one.
 */
export async function loadClaimedRun(
  client: PipelineClient,
  runId: string,
  configOptions?: LoadOptions,
): Promise<ClaimedRun> {
  const runRes = await client
    .from("pipeline_runs")
    .select("id, creator_role, request_text, resume_state, config_snapshot")
    .eq("id", runId)
    .single();
  if (runRes.error) fail("read of pipeline_runs", runRes.error);
  const row = runRowSchema.parse(runRes.data);

  let resumeState;
  if (isEmptyJson(row.resume_state)) {
    if (row.request_text === null) {
      throw new Error(`Run ${runId} has no request_text and no resume_state.`);
    }
    resumeState = initialResumeState(row.request_text, row.creator_role);
  } else {
    resumeState = parseResumeState(row.resume_state);
  }

  const snapshot = isEmptyJson(row.config_snapshot)
    ? { values: [] }
    : snapshotSchema.parse(row.config_snapshot);
  const recordedValues: ValueEntry[] = snapshot.values ?? [];

  const attemptRes = await client
    .from("stage_results")
    .select("stage_name, loop_round, status")
    .eq("run_id", runId)
    .order("started_at", { ascending: true });
  if (attemptRes.error) fail("read of stage_results", attemptRes.error);
  const attemptHistory: AttemptRecord[] = z
    .array(attemptRowSchema)
    .parse(attemptRes.data ?? [])
    .map((r) => ({ stage: r.stage_name, loopRound: r.loop_round, status: r.status }));

  let pendingInterrupt: ResumeInterrupt | null = null;
  if (resumeState.pendingInterruptId !== null) {
    const intRes = await client
      .from("interrupts")
      .select("id, options, answer")
      .eq("id", resumeState.pendingInterruptId)
      .eq("run_id", runId)
      .single();
    if (intRes.error) fail("read of interrupts", intRes.error);
    const i = interruptRowSchema.parse(intRes.data);
    pendingInterrupt = { id: i.id, options: i.options, answer: i.answer ?? null };
  }

  return {
    runId,
    creatorRole: row.creator_role,
    resumeState,
    pendingInterrupt,
    attemptHistory,
    recordedValues,
    claimHashes: getConfigHashes(configOptions),
    ...(configOptions !== undefined ? { configOptions } : {}),
  };
}
