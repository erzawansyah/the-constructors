import "server-only";
/**
 * Report read model (report-and-review task 8.1, FR-REP-44 to FR-REP-46,
 * FR-REP-49). Reads through the Session_Client, so RLS limits every read to the
 * caller's own runs. The stored Run_Report is frozen; human edits are read live
 * from `item_edits` and returned beside it (the Human_Edit_Overlay).
 */
import { reporterOutputSchema, type RunReport } from "@/agents/reporter/schemas";
import type { ItemEditRow } from "@/lib/review/edited";
import { createClient } from "@/lib/supabase/server";

import type { SourceClient, SourceQuery } from "@/agents/reporter/source";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportView =
  | { kind: "not_found" }
  | { kind: "unavailable"; runStatus: string }
  | {
      kind: "ready";
      report: RunReport;
      scaleId: string;
      validityTier: number;
      edits: ItemEditRow[];
      scaleExists: boolean;
    };

async function selectRows(query: SourceQuery, table: string): Promise<unknown[]> {
  const { data, error } = await query;
  if (error !== null) {
    throw new Error(`Query on table ${table} failed: ${error.message}`);
  }
  return Array.isArray(data) ? (data as unknown[]) : [];
}

/** Injectable form of `getReportView`: the client is passed in. */
export async function readReportView(
  client: SourceClient,
  runId: string,
): Promise<ReportView> {
  if (!UUID.test(runId)) return { kind: "not_found" };

  const [run] = (await selectRows(
    client.from("pipeline_runs").select("id,status").eq("id", runId),
    "pipeline_runs",
  )) as { id: string; status: string }[];
  if (run === undefined) return { kind: "not_found" };
  if (run.status !== "succeeded") {
    return { kind: "unavailable", runStatus: run.status };
  }

  const [stored] = (await selectRows(
    client
      .from("stage_results")
      .select("output:metrics->output")
      .eq("run_id", runId)
      .eq("stage_name", "reporter")
      .eq("status", "succeeded")
      .order("loop_round", { ascending: false })
      .order("attempt", { ascending: false })
      .limit(1),
    "stage_results",
  )) as { output: unknown }[];
  if (stored === undefined || stored.output === null || stored.output === undefined) {
    return { kind: "unavailable", runStatus: run.status };
  }

  const parsed = reporterOutputSchema.safeParse(stored.output);
  if (!parsed.success) {
    throw new Error(
      `The stored report of run ${runId} does not parse: ${parsed.error.issues[0]?.message ?? "invalid"}`,
    );
  }
  const { report, scaleId, validityTier } = parsed.data;

  const edits = (await selectRows(
    client
      .from("item_edits")
      .select("item_id,edit_type,previous_text,new_text,created_at")
      .eq("scale_id", scaleId)
      .order("created_at")
      .order("id"),
    "item_edits",
  )) as ItemEditRow[];

  const scaleRows = await selectRows(
    client.from("scales").select("id").eq("id", scaleId),
    "scales",
  );

  return {
    kind: "ready",
    report,
    scaleId,
    validityTier,
    edits,
    scaleExists: scaleRows.length > 0,
  };
}

export async function getReportView(runId: string): Promise<ReportView> {
  const client = (await createClient()) as unknown as SourceClient;
  return readReportView(client, runId);
}

/** The export body: the frozen report and the live edits, under separate keys. Null unless ready. */
export async function getReportExport(
  runId: string,
): Promise<{ report: RunReport; humanEdits: ItemEditRow[] } | null> {
  const view = await getReportView(runId);
  return view.kind === "ready"
    ? { report: view.report, humanEdits: view.edits }
    : null;
}
