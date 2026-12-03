/**
 * Real StructuralDeps (structural-and-rehearsal design "Stage adapter").
 *
 * Nothing runs at import time: the Supabase, embedding and R clients are
 * created on the first call of `createSupabaseStructuralDeps`. No `server-only`
 * import, so the worker can load this module.
 */
import { z } from "zod";

import { createEmbeddingClient } from "@/lib/embeddings/client";
import { createRClientFromEnv } from "@/lib/r-service";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import {
  applyCoverageAnswer,
  planCoverage,
  StorePoolPort,
  SupabaseDroppedItemWriter,
  SupabasePoolStore,
} from "./pool-port";
import type {
  StructuralCommitteeRecord,
  StructuralDecisionWriter,
  StructuralDeps,
  StructuralInterruptRow,
  StructuralInterruptSource,
} from "./screening";

const STAGE = "structural_screening";

/** The part of a supabase-js client the interrupt source and decision writer use. */
export interface StructuralQueryResult {
  data: unknown;
  error: { message: string } | null;
}
export interface StructuralQuery extends PromiseLike<StructuralQueryResult> {
  eq(column: string, value: string): StructuralQuery;
  not(column: string, operator: string, value: unknown): StructuralQuery;
  order(column: string, options?: { ascending?: boolean }): StructuralQuery;
  limit(count: number): StructuralQuery;
}
export interface StructuralRowsClient {
  from(relation: string): {
    select(columns: string): StructuralQuery;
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

/** Reads the latest answered `structural_screening` interrupt of a run. */
export class SupabaseStructuralInterruptSource
  implements StructuralInterruptSource
{
  constructor(private readonly client: StructuralRowsClient) {}

  async latestAnswered(runId: string): Promise<StructuralInterruptRow | null> {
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
export class SupabaseStructuralDecisionWriter
  implements StructuralDecisionWriter
{
  constructor(private readonly client: StructuralRowsClient) {}

  async writeCommitteeOnce(row: StructuralCommitteeRecord): Promise<void> {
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

/** The worker's StructuralDeps. Creates the clients when called. */
export function createSupabaseStructuralDeps(): StructuralDeps {
  const client = createServiceRoleClient();
  const rows = client as unknown as StructuralRowsClient;
  return {
    pool: new StorePoolPort(new SupabasePoolStore(client)),
    dropped: new SupabaseDroppedItemWriter(client),
    decisions: new SupabaseStructuralDecisionWriter(rows),
    interrupts: new SupabaseStructuralInterruptSource(rows),
    embeddings: createEmbeddingClient(),
    rClient: createRClientFromEnv(),
    planCoverage,
    applyCoverageAnswer,
  };
}
