/**
 * DroppedItemWriter: writes `public.dropped_items` rows for items an agent
 * stage drops (NFR-1). Imports nothing from `src/pipeline/`.
 *
 * shortcut (D-IP7): `dropped_items` has no unique key, so the Supabase writer
 * selects then inserts. That relies on one worker per run (claim protocol);
 * upgrade to a unique index if two workers can ever share a run.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const TABLE = "public.dropped_items";

export const DROPPED_STAGES = [
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
] as const;
export type DroppedStage = (typeof DROPPED_STAGES)[number];

export interface DroppedItemRow {
  runId: string;
  itemRef: string; // "<itemId>@v<version>"
  stage: DroppedStage;
  reason: string;
  metricValues: Record<string, unknown> | null;
  thresholdValue: number | null;
  configHash: string;
}

export interface DroppedItemWriter {
  /** Writes the row unless one with the same run, item_ref, stage and reason exists. */
  writeOnce(row: DroppedItemRow): Promise<"written" | "exists">;
  listForRun(runId: string): Promise<readonly DroppedItemRow[]>;
}

function sameKey(a: DroppedItemRow, b: DroppedItemRow): boolean {
  return (
    a.runId === b.runId &&
    a.itemRef === b.itemRef &&
    a.stage === b.stage &&
    a.reason === b.reason
  );
}

export class MemoryDroppedItemWriter implements DroppedItemWriter {
  private readonly rows: DroppedItemRow[] = [];

  async writeOnce(row: DroppedItemRow): Promise<"written" | "exists"> {
    if (this.rows.some((r) => sameKey(r, row))) return "exists";
    this.rows.push({ ...row });
    return "written";
  }

  async listForRun(runId: string): Promise<readonly DroppedItemRow[]> {
    return this.rows.filter((r) => r.runId === runId).map((r) => ({ ...r }));
  }
}

/** The slice of the supabase-js client the writer uses. */
export type DroppedWriterClient = Pick<SupabaseClient, "from">;

export class SupabaseDroppedItemWriter implements DroppedItemWriter {
  constructor(private readonly client: DroppedWriterClient) {}

  async writeOnce(row: DroppedItemRow): Promise<"written" | "exists"> {
    const found = await this.client
      .from("dropped_items")
      .select("id")
      .eq("run_id", row.runId)
      .eq("item_ref", row.itemRef)
      .eq("stage", row.stage)
      .eq("reason", row.reason)
      .limit(1);
    if (found.error) {
      throw new Error(`Reading ${TABLE} failed: ${found.error.message}`);
    }
    if ((found.data ?? []).length > 0) return "exists";

    const { error } = await this.client.from("dropped_items").insert({
      run_id: row.runId,
      item_ref: row.itemRef,
      stage: row.stage,
      reason: row.reason,
      metric_values: row.metricValues,
      threshold_value: row.thresholdValue,
      config_hash: row.configHash,
    });
    if (error) {
      throw new Error(
        `Writing ${TABLE} row (item ${row.itemRef}, stage ${row.stage}) failed: ${error.message}`,
      );
    }
    return "written";
  }

  async listForRun(runId: string): Promise<readonly DroppedItemRow[]> {
    const { data, error } = await this.client
      .from("dropped_items")
      .select(
        "run_id, item_ref, stage, reason, metric_values, threshold_value, config_hash",
      )
      .eq("run_id", runId)
      .order("created_at");
    if (error) {
      throw new Error(`Reading ${TABLE} failed: ${error.message}`);
    }
    return (data ?? []).map((r) => {
      const stage = String(r.stage);
      if (!(DROPPED_STAGES as readonly string[]).includes(stage)) {
        throw new Error(
          `Malformed ${TABLE} row (item ${String(r.item_ref)}): unknown stage ${stage}`,
        );
      }
      return {
        runId: String(r.run_id),
        itemRef: String(r.item_ref),
        stage: stage as DroppedStage,
        reason: String(r.reason),
        metricValues:
          (r.metric_values as Record<string, unknown> | null) ?? null,
        thresholdValue:
          r.threshold_value === null || r.threshold_value === undefined
            ? null
            : Number(r.threshold_value),
        configHash: String(r.config_hash ?? ""),
      };
    });
  }
}
