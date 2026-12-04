/**
 * `StageRunners` over the Service_Role_Client (pipeline-skeleton design,
 * "Write inventory"). One typed wrapper per worker RPC.
 *
 * A guarded RPC returns `true` when it applied and `false` (or a null attempt
 * id) when the worker guard failed; the wrappers map that to `"applied"` /
 * `"lost_run"`. A transport or database error is thrown with the RPC name,
 * never swallowed. Plain Node: no `server-only`, no `admin.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  AbandonRunParams,
  AppendConfigSnapshotParams,
  EndAttemptParams,
  FinishRunParams,
  OpenInterruptParams,
  StageRunners,
  StartAttemptParams,
  WriteResult,
} from "./orchestrator";

/** The slice of the supabase-js client the wrappers use. */
export type PipelineClient = Pick<SupabaseClient, "rpc" | "from">;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what} failed: ${error.message}`);
}

export function createStageRunners(
  client: PipelineClient,
  runId: string,
  workerId: string,
): StageRunners {
  const callBoolean = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> => {
    const { data, error } = await client.rpc(name, args);
    if (error) fail(`RPC ${name}`, error);
    return data === true ? "applied" : "lost_run";
  };

  return {
    async startAttempt(params: StartAttemptParams) {
      const { data, error } = await client.rpc("start_attempt", {
        p_run_id: runId,
        p_worker_id: workerId,
        p_stage: params.stage,
        p_attempt: params.attempt,
        p_loop_round: params.loopRound,
        p_is_stub: params.isStub,
      });
      if (error) fail("RPC start_attempt", error);
      if (typeof data === "string" && data.length > 0) {
        return { result: "applied", attemptId: data };
      }
      return { result: "lost_run" };
    },

    endAttempt(params: EndAttemptParams) {
      return callBoolean("end_attempt", {
        p_run_id: runId,
        p_worker_id: workerId,
        p_attempt_id: params.attemptId,
        p_status: params.status,
        p_error_message: params.errorMessage,
        p_resume_state: params.resumeState,
        p_loop_reason: params.loopReason,
        p_output: params.output,
      });
    },

    openInterrupt(params: OpenInterruptParams) {
      return callBoolean("open_interrupt", {
        p_run_id: runId,
        p_worker_id: workerId,
        p_attempt_id: params.attemptId,
        p_stage: params.stage,
        p_question: params.question,
        p_options: params.options === null ? null : [...params.options],
        p_purpose: params.purpose,
        p_resume_state: params.resumeState,
      });
    },

    abandonRun(params: AbandonRunParams) {
      return callBoolean("abandon_run", {
        p_run_id: runId,
        p_worker_id: workerId,
        p_attempt_id: params.attemptId,
        p_resume_state: params.resumeState,
      });
    },

    finishRun(params: FinishRunParams) {
      return callBoolean("finish_run", {
        p_output: params.output,
        p_run_id: runId,
        p_worker_id: workerId,
        p_attempt_id: params.attemptId,
        p_attempt_status: params.attemptStatus,
        p_error_message: params.errorMessage,
        p_status: params.status,
        p_failure_reason: params.failureReason,
        p_early_end_outcome: params.earlyEndOutcome,
      });
    },

    appendConfigSnapshot(params: AppendConfigSnapshotParams) {
      return callBoolean("append_config_snapshot", {
        p_run_id: runId,
        p_worker_id: workerId,
        p_hash_entry: params.hashEntry,
        p_value_entries: [...params.valueEntries],
      });
    },

    async heartbeat(): Promise<WriteResult> {
      const { data, error } = await client
        .from("worker_state")
        .update({ heartbeat_at: new Date().toISOString() })
        .eq("run_id", runId)
        .eq("worker_id", workerId)
        .select("run_id");
      if (error) fail("heartbeat update of worker_state", error);
      return Array.isArray(data) && data.length > 0 ? "applied" : "lost_run";
    },

    async readCancelRequested(): Promise<boolean> {
      const { data, error } = await client
        .from("worker_state")
        .select("cancel_requested")
        .eq("run_id", runId)
        .single();
      if (error) fail("read of worker_state.cancel_requested", error);
      return (data as { cancel_requested: boolean }).cancel_requested === true;
    },
  };
}
