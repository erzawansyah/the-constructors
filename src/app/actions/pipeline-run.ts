"use server";

import { ConfigError, get } from "@/lib/config";
import { surfaceConfigError } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";
import { createClient as createServiceRoleClient } from "@/lib/supabase/admin";
import { createClient as createSessionClient } from "@/lib/supabase/server";

/**
 * Start_Path, Cancel_Path and answer wrapper (pipeline-skeleton Requirements 1, 6, 10).
 * Every returned text comes through `copy()`.
 */

export type StartRunResult =
  | { status: "started"; runId: string }
  | { status: "refused"; message: string };

export type CancelRunResult =
  | { status: "cancelled"; message: string }
  | { status: "refused"; message: string }
  /** Unknown id and another Creator's id give this same result. */
  | { status: "not_found" };

export type AnswerResult =
  | { status: "answered" }
  | { status: "refused"; message: string };

const CREATOR_ROLES = ["scientist", "business"] as const;

/** Logs a ConfigError through the existing helper and returns the page-config text. */
function configErrorMessage(error: ConfigError): string {
  try {
    surfaceConfigError(error); // logs the key server-side, then throws
  } catch {
    // The text below is what the caller shows; the helper's throw is not needed here.
  }
  return copy("errors.page_config", { key: error.key });
}

async function sessionUserId(): Promise<string | null> {
  try {
    const supabase = await createSessionClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return data.user.id;
  } catch {
    return null;
  }
}

/**
 * Starts a run for the signed-in Creator. The creator id is always the session
 * user's; the input carries no id. Refused with no RPC call when there is no
 * session or a `runs.*` limit is unset.
 */
export async function startRun(
  requestText: string,
  creatorRole: string,
): Promise<StartRunResult> {
  const userId = await sessionUserId();
  if (userId === null) {
    return { status: "refused", message: copy("pipeline_run.start_error") };
  }

  let maxActive: number;
  let maxChars: number;
  try {
    maxActive = get("runtime", "runs.max_active_per_creator");
    maxChars = get("runtime", "runs.max_request_chars");
  } catch (error) {
    if (error instanceof ConfigError) {
      return { status: "refused", message: configErrorMessage(error) };
    }
    throw error;
  }

  const role = (CREATOR_ROLES as readonly string[]).includes(creatorRole)
    ? creatorRole
    : null;

  let data: unknown;
  try {
    const admin = createServiceRoleClient();
    const response = await admin.rpc("start_run", {
      p_creator_id: userId,
      p_request_text: typeof requestText === "string" ? requestText : "",
      // An unknown role is passed through so the RPC returns `invalid_role`.
      p_creator_role: role ?? String(creatorRole),
      p_max_active: maxActive,
      p_max_chars: maxChars,
    });
    if (response.error) {
      console.error(
        `[pipeline-run] start_run failed: ${response.error.message}`,
      );
      return { status: "refused", message: copy("pipeline_run.start_error") };
    }
    data = response.data;
  } catch (error) {
    console.error("[pipeline-run] start_run threw", error);
    return { status: "refused", message: copy("pipeline_run.start_error") };
  }

  const result = (data ?? {}) as { run_id?: unknown; refusal?: unknown };
  if (typeof result.run_id === "string") {
    return { status: "started", runId: result.run_id };
  }
  switch (result.refusal) {
    case "empty":
    case "invalid_role":
      return { status: "refused", message: copy("measure.validation_empty") };
    case "too_long":
      return {
        status: "refused",
        message: copy("pipeline_run.start_refused_too_long", {
          limit: maxChars,
        }),
      };
    case "active_limit":
      return {
        status: "refused",
        message: copy("pipeline_run.start_refused_active_limit", {
          limit: maxActive,
        }),
      };
    default:
      console.error("[pipeline-run] start_run returned an unexpected result");
      return { status: "refused", message: copy("pipeline_run.start_error") };
  }
}

/**
 * Cancels an own run. `queued` and `awaiting_input` end at once; `running`
 * records a Cancel_Request for the worker; a terminal run is refused. Unknown
 * and foreign ids return the same `not_found` result.
 */
export async function cancelRun(runId: string): Promise<CancelRunResult> {
  const userId = await sessionUserId();
  if (userId === null || typeof runId !== "string")
    return { status: "not_found" };

  try {
    const admin = createServiceRoleClient();

    const ended = await admin
      .from("pipeline_runs")
      .update({ status: "cancelled", finished_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("creator_id", userId)
      .in("status", ["queued", "awaiting_input"])
      .select("id");
    if (ended.error) throw ended.error;
    if (ended.data.length > 0) {
      return {
        status: "cancelled",
        message: copy("pipeline_run.cancel_confirmed"),
      };
    }

    const found = await admin
      .from("pipeline_runs")
      .select("status")
      .eq("id", runId)
      .eq("creator_id", userId)
      .maybeSingle();
    if (found.error) throw found.error;
    if (found.data === null) return { status: "not_found" };

    if (found.data.status === "running") {
      const requested = await admin
        .from("worker_state")
        .update({ cancel_requested: true })
        .eq("run_id", runId);
      if (requested.error) throw requested.error;
      return {
        status: "cancelled",
        message: copy("pipeline_run.cancel_confirmed"),
      };
    }
    return { status: "refused", message: copy("pipeline_run.cancel_refused") };
  } catch (error) {
    console.error("[pipeline-run] cancelRun failed", error);
    return { status: "refused", message: copy("pipeline_run.cancel_refused") };
  }
}

/**
 * Answers an open question through the `answer_interrupt` RPC, called with the
 * Creator's own session so the RPC sees `auth.uid()`.
 */
export async function answerInterrupt(
  interruptId: string,
  answer: unknown,
): Promise<AnswerResult> {
  const notAwaiting: AnswerResult = {
    status: "refused",
    message: copy("pipeline_run.answer_refused_not_awaiting"),
  };
  const answerError = (): AnswerResult => ({
    status: "refused",
    message: copy("pipeline_run.answer_error"),
  });
  let maxAnswerChars: number;
  try {
    maxAnswerChars = get("runtime", "runs.max_answer_chars");
  } catch (error) {
    if (error instanceof ConfigError) {
      return { status: "refused", message: configErrorMessage(error) };
    }
    throw error;
  }
  try {
    const supabase = await createSessionClient();
    const { data, error } = await supabase.rpc("answer_interrupt", {
      p_interrupt_id: interruptId,
      p_answer: answer,
      p_max_answer_chars: maxAnswerChars,
    });
    if (error) {
      console.error(`[pipeline-run] answer_interrupt failed: ${error.message}`);
      return answerError();
    }
    const result = (data ?? {}) as { result?: unknown; refusal?: unknown };
    if (result.result === "answered") return { status: "answered" };
    if (result.refusal === "answer_refused_invalid_option") {
      return {
        status: "refused",
        message: copy("pipeline_run.answer_refused_invalid_option"),
      };
    }
    if (result.refusal === "answer_refused_too_long") {
      return {
        status: "refused",
        message: copy("pipeline_run.answer_refused_too_long", {
          limit: maxAnswerChars,
        }),
      };
    }
    return notAwaiting;
  } catch (error) {
    if (error instanceof ConfigError) {
      return { status: "refused", message: configErrorMessage(error) };
    }
    console.error("[pipeline-run] answerInterrupt threw", error);
    return answerError();
  }
}
