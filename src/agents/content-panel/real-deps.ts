/**
 * Real ContentPanelDeps (content-panel design "Pipeline wiring").
 *
 * Nothing runs at import time: the Supabase client is created on the first
 * call of `createSupabaseContentPanelDeps`, and a model is built only when the
 * core calls `buildModel`.
 */
import { z } from "zod";

import {
  getConfigHash,
  getJudges,
  type LoadOptions,
  type PromptStage,
} from "@/lib/config";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { Clock } from "../decision/decide";
import { buildModel } from "../models/factory";
import { loadPrompt } from "../prompt-registry/registry";
import type { TraceSink } from "../trace/sink";
import { SupabaseSink, type AgentCallsClient } from "../trace/supabase-sink";
import type {
  ContentPanelDeps,
  PanelCommitteeRecord,
  PanelDecisionWriter,
  PanelInterruptRow,
  PanelInterruptSource,
} from "./panel";
import {
  applyCoverageAnswer,
  planCoverage,
  StorePanelPoolPort,
  SupabaseDroppedItemWriter,
  SupabasePoolStore,
  type DroppedItemWriter,
  type PoolStore,
} from "./pool-port";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

const STAGE = "content_panel";

/** The part of a supabase-js client the interrupt source and decision writer use. */
export interface PanelQueryResult {
  data: unknown;
  error: { message: string } | null;
}
export interface PanelQuery extends PromiseLike<PanelQueryResult> {
  eq(column: string, value: string): PanelQuery;
  not(column: string, operator: string, value: unknown): PanelQuery;
  order(column: string, options?: { ascending?: boolean }): PanelQuery;
  limit(count: number): PanelQuery;
}
export interface PanelRowsClient {
  from(relation: string): {
    select(columns: string): PanelQuery;
    insert(row: Record<string, unknown>): PromiseLike<{
      error: { message: string } | null;
    }>;
  };
}

const interruptRowSchema = z.object({
  id: z.string().min(1),
  purpose: z.string().nullable(),
  options: z.array(z.string()).nullable(),
  answer: z.unknown(),
});

/** Reads the latest answered `content_panel` interrupt of a run. */
export class SupabasePanelInterruptSource implements PanelInterruptSource {
  constructor(private readonly client: PanelRowsClient) {}

  async latestAnswered(runId: string): Promise<PanelInterruptRow | null> {
    const { data, error } = await this.client
      .from("interrupts")
      .select("id, purpose, options, answer")
      .eq("run_id", runId)
      .eq("stage", STAGE)
      .not("answered_at", "is", null)
      .order("answered_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
    if (error !== null) {
      throw new Error(`Query on table interrupts failed: ${error.message}`);
    }
    const rows = Array.isArray(data) ? data : [];
    const first: unknown = rows[0];
    if (first === undefined) return null;
    const parsed = interruptRowSchema.safeParse(first);
    if (!parsed.success) {
      throw new Error(
        `Malformed row from table interrupts: ${parsed.error.message}`,
      );
    }
    const r = parsed.data;
    return {
      id: r.id,
      purpose: r.purpose,
      options: r.options ?? [],
      answer: typeof r.answer === "string" ? r.answer : null,
    };
  }
}

const decisionDetailsSchema = z.object({
  dimension_id: z.string(),
  round: z.number().int(),
});

/** Writes committee coverage decisions to `agent_decisions`, once per run, stage, dimension and round. */
export class SupabasePanelDecisionWriter implements PanelDecisionWriter {
  constructor(private readonly client: PanelRowsClient) {}

  async writeCommitteeOnce(row: PanelCommitteeRecord): Promise<void> {
    const { data, error } = await this.client
      .from("agent_decisions")
      .select("id, details")
      .eq("run_id", row.runId)
      .eq("stage", row.stage);
    if (error !== null) {
      throw new Error(`Reading agent_decisions failed: ${error.message}`);
    }
    const exists = (Array.isArray(data) ? data : []).some((raw) => {
      const d = decisionDetailsSchema.safeParse(
        (raw as { details?: unknown } | null)?.details,
      );
      return (
        d.success &&
        d.data.dimension_id === row.dimensionId &&
        d.data.round === row.round
      );
    });
    if (exists) return;
    const { error: insertError } = await this.client
      .from("agent_decisions")
      .insert({
        run_id: row.runId,
        stage: row.stage,
        decision: row.choice,
        rationale: row.rationale,
        details: {
          dimension_id: row.dimensionId,
          round: row.round,
          decided_by: "committee",
          config_hash: row.configHash,
          stage_result_id: row.stageResultId,
        },
      });
    if (insertError !== null) {
      throw new Error(
        `Writing agent_decisions row for ${row.dimensionId} failed: ${insertError.message}`,
      );
    }
  }
}

export interface RealContentPanelParts {
  readonly sink: TraceSink;
  readonly pool: PoolStore;
  readonly dropped: DroppedItemWriter;
  readonly decisions: PanelDecisionWriter;
  readonly interrupts: PanelInterruptSource;
  readonly clock?: Clock;
  readonly config?: LoadOptions;
}

export function createRealContentPanelDeps(
  parts: RealContentPanelParts,
): ContentPanelDeps {
  return {
    getJudges,
    buildModel: (judgeId: string, config?: LoadOptions) =>
      buildModel(judgeId, config),
    loadPrompt: (stage: PromptStage, config?: LoadOptions) =>
      loadPrompt(stage, config === undefined ? undefined : { config }),
    sink: parts.sink,
    pool: new StorePanelPoolPort(parts.pool),
    dropped: parts.dropped,
    decisions: parts.decisions,
    interrupts: parts.interrupts,
    planCoverage,
    applyCoverageAnswer,
    clock: parts.clock ?? systemClock,
    configHash: () => getConfigHash("procedure", parts.config),
    ...(parts.config === undefined ? {} : { config: parts.config }),
  };
}

/** The worker's ContentPanelDeps. Creates the service-role client when called. */
export function createSupabaseContentPanelDeps(): ContentPanelDeps {
  const client = createServiceRoleClient();
  const rows = client as unknown as PanelRowsClient;
  return createRealContentPanelDeps({
    sink: new SupabaseSink(client as unknown as AgentCallsClient),
    pool: new SupabasePoolStore(client),
    dropped: new SupabaseDroppedItemWriter(client),
    decisions: new SupabasePanelDecisionWriter(rows),
    interrupts: new SupabasePanelInterruptSource(rows),
  });
}
