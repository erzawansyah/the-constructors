/**
 * Decision_Writer: persists Committee_Decisions in `public.agent_decisions`
 * with `stage = 'literature'` (Requirements 10.5, 12.4, 12.5) and finds them
 * again through `details.theory_choice_id` so a retry writes no second row
 * (LD13). No network or environment access at import time.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const TABLE = "public.agent_decisions";
const STAGE = "literature";

export const committeeDecisionDetailsSchema = z.object({
  theory_choice_id: z.string().min(1),
  alternative_index: z.number().int().min(0),
  model_id: z.string().min(1),
  vendor: z.string().min(1),
  temperature: z.number().min(0),
  generation_settings: z.record(z.string(), z.unknown()),
  prompt_stage: z.string().min(1),
  prompt_version: z.string().min(1),
  stage_result_id: z.string().nullable(),
});
export type CommitteeDecisionDetails = z.infer<
  typeof committeeDecisionDetailsSchema
>;

export interface CommitteeDecisionRow {
  readonly runId: string;
  readonly theoryChoiceId: string;
  readonly alternativeIndex: number;
  /** The chosen alternative's statement text. */
  readonly decision: string;
  readonly rationale: string;
  readonly details: CommitteeDecisionDetails;
}

export interface FoundCommitteeDecision {
  readonly id: string;
  readonly theoryChoiceId: string;
  readonly alternativeIndex: number;
}

export interface DecisionWriter {
  /** Returns `agent_decisions.id`. */
  write(row: CommitteeDecisionRow): Promise<string>;
  findCommitteeDecisions(
    runId: string,
  ): Promise<readonly FoundCommitteeDecision[]>;
}

/** The slice of the supabase-js client the writer uses. */
export type DecisionWriterClient = Pick<SupabaseClient, "from">;

const storedRowSchema = z.object({
  id: z.string().min(1),
  details: committeeDecisionDetailsSchema,
});

export class SupabaseDecisionWriter implements DecisionWriter {
  constructor(private readonly client: DecisionWriterClient) {}

  async write(row: CommitteeDecisionRow): Promise<string> {
    const details = committeeDecisionDetailsSchema.parse(row.details);
    const { data, error } = await this.client
      .from("agent_decisions")
      .insert({
        run_id: row.runId,
        stage: STAGE,
        decision: row.decision,
        rationale: row.rationale,
        details,
      })
      .select("id")
      .single();
    if (error) {
      throw new Error(
        `Writing ${TABLE} row for ${row.theoryChoiceId} failed: ${error.message}`,
      );
    }
    const id = (data as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error(
        `Writing ${TABLE} row for ${row.theoryChoiceId} returned no id.`,
      );
    }
    return id;
  }

  async findCommitteeDecisions(
    runId: string,
  ): Promise<readonly FoundCommitteeDecision[]> {
    const { data, error } = await this.client
      .from("agent_decisions")
      .select("id, details")
      .eq("run_id", runId)
      .eq("stage", STAGE)
      .order("created_at")
      .order("id");
    if (error) {
      throw new Error(`Reading ${TABLE} failed: ${error.message}`);
    }
    return (data ?? []).map((raw) => {
      const parsed = storedRowSchema.safeParse(raw);
      if (!parsed.success) {
        const id = (raw as { id?: unknown } | null)?.id;
        throw new Error(
          `Malformed details in ${TABLE} row ${String(id)}: ${parsed.error.message}`,
        );
      }
      return {
        id: parsed.data.id,
        theoryChoiceId: parsed.data.details.theory_choice_id,
        alternativeIndex: parsed.data.details.alternative_index,
      };
    });
  }
}

export class MemoryDecisionWriter implements DecisionWriter {
  private readonly stored: { id: string; row: CommitteeDecisionRow }[] = [];

  async write(row: CommitteeDecisionRow): Promise<string> {
    const details = committeeDecisionDetailsSchema.parse(row.details);
    const id = randomUUID();
    this.stored.push({ id, row: { ...row, details } });
    return id;
  }

  async findCommitteeDecisions(
    runId: string,
  ): Promise<readonly FoundCommitteeDecision[]> {
    return this.stored
      .filter((s) => s.row.runId === runId)
      .map((s) => ({
        id: s.id,
        theoryChoiceId: s.row.details.theory_choice_id,
        alternativeIndex: s.row.details.alternative_index,
      }));
  }

  /** Rows written, in order. */
  rows(): readonly CommitteeDecisionRow[] {
    return this.stored.map((s) => s.row);
  }
}
