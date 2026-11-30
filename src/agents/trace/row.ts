/**
 * Pure mapping from a Trace_Record to an `agent_calls` row (agent-foundation
 * design, "`agent_calls` row"; Requirements 8.6, 8.7). Holds no configured
 * value and reads no environment variable.
 */
import { traceAnswerToJson, type TraceAnswerJson, type TraceRecord, type Usage3 } from "./record";

/** Thrown when a record cannot become a row, or when the insert fails. */
export class SupabaseSinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseSinkError";
  }
}

export interface UsageJson {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

export interface AgentCallRow {
  run_id: string;
  stage_result_id: string | null;
  stage: string;
  judge_id: string | null;
  prompt_stage: string;
  prompt_version: string;
  item_id: string | null;
  criterion_key: string | null;
  indicator: string | null;
  vendor: string;
  model_id: string;
  model_version: string | null;
  temperature: number;
  generation_settings: { max_tokens: number; timeout_seconds: number };
  token_usage: { primary: UsageJson | null; fallback: UsageJson | null } | null;
  answer: TraceAnswerJson | null;
  fallback_used: boolean;
  latency_ms: number;
  error_message: string | null;
  finished_at: string;
}

function usageToJson(usage: Usage3 | null): UsageJson | null {
  if (usage === null) return null;
  return {
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    total_tokens: usage.totalTokens,
  };
}

/**
 * Maps every column except `id` and `created_at`. Throws `SupabaseSinkError`
 * naming `run_id` or `prompt_version` (or `prompt_stage`) when the record has
 * none, because those columns are `not null`.
 */
export function toAgentCallRow(record: TraceRecord): AgentCallRow {
  if (record.runId === null) {
    throw new SupabaseSinkError(
      "Cannot write agent_calls row: run_id is null. Supply a run id in the call context.",
    );
  }
  if (record.promptVersion === null) {
    throw new SupabaseSinkError(
      "Cannot write agent_calls row: prompt_version is null. Only registered prompts reach agent_calls.",
    );
  }
  if (record.promptStage === null) {
    throw new SupabaseSinkError(
      "Cannot write agent_calls row: prompt_stage is null. Only registered prompts reach agent_calls.",
    );
  }
  return {
    run_id: record.runId,
    stage_result_id: record.stageResultId,
    stage: record.stage,
    judge_id: record.judgeId,
    prompt_stage: record.promptStage,
    prompt_version: record.promptVersion,
    item_id: record.itemId,
    criterion_key: record.criterionKey,
    indicator: record.indicator,
    vendor: record.vendor,
    model_id: record.modelId,
    model_version: record.modelVersion,
    temperature: record.temperature,
    generation_settings: {
      max_tokens: record.generationSettings.maxTokens,
      timeout_seconds: record.generationSettings.timeoutSeconds,
    },
    token_usage:
      record.tokenUsage === null
        ? null
        : {
            primary: usageToJson(record.tokenUsage.primary),
            fallback: usageToJson(record.tokenUsage.fallback),
          },
    answer: traceAnswerToJson(record.answer),
    fallback_used: record.fallbackUsed,
    latency_ms: record.latencyMs,
    error_message: record.errorMessage,
    finished_at: record.finishedAt,
  };
}
