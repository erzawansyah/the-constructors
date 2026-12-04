/**
 * ReportSource: everything the reporter reads, already loaded (report-and-
 * review design "Source loader").
 *
 * Types, `readAllPages` and `loadReportSource` (task 7.1, below the types).
 *
 * `SimulationInput` is the real `SimulationOutput` of
 * `src/agents/simulation/schemas.ts` (the reporter's input is the simulation
 * stage's output).
 */
import type { ContentPanelOutput } from "../content-panel/schemas";
import type { SimulationOutput } from "../simulation/schemas";
import type { StructuralOutput } from "../structural/schemas";
import type { PoolRecord } from "./pool-port";

export type SimulationInput = SimulationOutput;

export interface DroppedSourceRow {
  item_ref: string;
  stage: string;
  reason: string;
  metric_values: unknown;
  threshold_value: number | null;
  config_hash: string | null;
  created_at: string;
}

export interface DecisionSourceRow {
  stage: string;
  decision: string | null;
  rationale: string;
  details: unknown;
  created_at: string;
}

export interface InterruptSourceRow {
  stage: string;
  question: string;
  options: unknown;
  answer: unknown;
  purpose: string | null;
  created_at: string;
  answered_at: string | null;
}

/** One distinct `agent_calls` tuple with its call count (aggregated in code). */
export interface ModelUseSourceRow {
  stage: string;
  judge_id: string | null;
  prompt_stage: string | null;
  prompt_version: string | null;
  vendor: string | null;
  model_id: string | null;
  model_version: string | null;
  temperature: number | null;
  calls: number;
}

export interface ReportSource {
  runId: string;
  creatorRole: "scientist" | "business";
  input: SimulationInput;
  /** Id of the simulation attempt, when known. */
  simulationAttemptId?: string | null;
  contentPanel: { attemptId: string; output: ContentPanelOutput } | null;
  structural: { attemptId: string; output: StructuralOutput } | null;
  pool: PoolRecord;
  dropped: DroppedSourceRow[];
  decisions: DecisionSourceRow[];
  interrupts: InterruptSourceRow[];
  modelUse: ModelUseSourceRow[];
  rehearsal: { round: number; labelText: string; results: unknown } | null;
  configSnapshot: {
    hashes: Record<string, string>;
    values: { file: string; key: string; value: unknown }[];
  };
}

// ---------------------------------------------------------------------------
// Loader (task 7.1). Reads only rows of the given run, never `human_responses`.
// ---------------------------------------------------------------------------

import { z } from "zod";

import { contentPanelOutputSchema } from "../content-panel/schemas";
import { structuralOutputSchema } from "../structural/schemas";
import type { ReportPoolPort } from "./pool-port";
import { latestSucceeded } from "./tier";

/** The part of a supabase-js query builder the loader uses. */
export interface SourceResult {
  data: unknown;
  error: { message: string } | null;
}
export interface SourceQuery extends PromiseLike<SourceResult> {
  eq(column: string, value: string): SourceQuery;
  in(column: string, values: readonly string[]): SourceQuery;
  order(column: string, options?: { ascending?: boolean }): SourceQuery;
  range(from: number, to: number): SourceQuery;
  limit(count: number): SourceQuery;
}
export interface SourceClient {
  from(table: string): { select(columns: string): SourceQuery };
}

export interface LoadDeps {
  /** A Service_Role_Client in production, a fake in tests. */
  client: SourceClient;
  pool: ReportPoolPort;
}

/** Transport page size below the API row cap; not an owner value. */
const PAGE_SIZE = 500;

/**
 * Calls `page(from, to)` (inclusive range) until a page is shorter than the page size.
 * shortcut: no cap on the number of pages; the tables are bounded by one run.
 */
export async function readAllPages<T>(
  page: (from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const rows = await page(from, from + PAGE_SIZE - 1);
    all.push(...rows);
    if (rows.length < PAGE_SIZE) return all;
  }
}

async function rows<T>(
  query: SourceQuery,
  table: string,
  schema: z.ZodType<T>,
): Promise<T[]> {
  const { data, error } = await query;
  if (error !== null) {
    throw new Error(`Query on table ${table} failed: ${error.message}`);
  }
  const parsed = z.array(schema).safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error(
      `Malformed row from table ${table}: ${parsed.error.issues[0]?.message ?? "invalid"}`,
    );
  }
  return parsed.data;
}

async function paged<T>(
  client: SourceClient,
  table: string,
  columns: string,
  runId: string,
  orderBy: readonly string[],
  schema: z.ZodType<T>,
): Promise<T[]> {
  return readAllPages((from, to) => {
    let q = client.from(table).select(columns).eq("run_id", runId);
    for (const column of orderBy) q = q.order(column);
    return rows(q.range(from, to), table, schema);
  });
}

const stageRowSchema = z.object({
  id: z.string(),
  stage_name: z.string(),
  attempt: z.number().int(),
  loop_round: z.number().int(),
  status: z.string(),
  output: z.unknown(),
});

const droppedSchema = z.object({
  item_ref: z.string(),
  stage: z.string(),
  reason: z.string(),
  metric_values: z.unknown(),
  threshold_value: z.number().nullable(),
  config_hash: z.string().nullable(),
  created_at: z.string(),
});
const decisionSchema = z.object({
  stage: z.string(),
  decision: z.string().nullable(),
  rationale: z.string(),
  details: z.unknown(),
  created_at: z.string(),
});
const interruptSchema = z.object({
  stage: z.string(),
  question: z.string(),
  options: z.unknown(),
  answer: z.unknown(),
  purpose: z.string().nullable(),
  created_at: z.string(),
  answered_at: z.string().nullable(),
});
const callSchema = z.object({
  stage: z.string(),
  judge_id: z.string().nullable(),
  prompt_stage: z.string().nullable(),
  prompt_version: z.string().nullable(),
  vendor: z.string().nullable(),
  model_id: z.string().nullable(),
  model_version: z.string().nullable(),
  // numeric columns can arrive as strings
  temperature: z.union([z.number(), z.string()]).nullable(),
});
const runSchema = z.object({
  creator_role: z.enum(["scientist", "business"]),
  config_snapshot: z.unknown(),
});
const rehearsalRowSchema = z.object({
  round: z.number().int(),
  label_text: z.string(),
  results: z.unknown(),
});

/** Counts `agent_calls` rows per distinct tuple, in first-seen order. */
function aggregateCalls(
  calls: readonly z.infer<typeof callSchema>[],
): ModelUseSourceRow[] {
  const out = new Map<string, ModelUseSourceRow>();
  for (const c of calls) {
    const temperature = c.temperature === null ? null : Number(c.temperature);
    const key = JSON.stringify([
      c.stage,
      c.judge_id,
      c.prompt_stage,
      c.prompt_version,
      c.vendor,
      c.model_id,
      c.model_version,
      temperature,
    ]);
    const hit = out.get(key);
    if (hit !== undefined) {
      hit.calls += 1;
    } else {
      out.set(key, {
        stage: c.stage,
        judge_id: c.judge_id,
        prompt_stage: c.prompt_stage,
        prompt_version: c.prompt_version,
        vendor: c.vendor,
        model_id: c.model_id,
        model_version: c.model_version,
        temperature,
        calls: 1,
      });
    }
  }
  return [...out.values()];
}

/** Hashes of the last hash entry; the last recorded value per (file, key). */
function readConfigSnapshot(raw: unknown): ReportSource["configSnapshot"] {
  const entries =
    typeof raw === "object" && raw !== null && "entries" in raw
      ? (raw as { entries: unknown }).entries
      : [];
  const list = Array.isArray(entries) ? (entries as unknown[]) : [];
  let hashes: Record<string, string> = {};
  const values = new Map<string, { file: string; key: string; value: unknown }>();
  for (const e of list) {
    if (typeof e !== "object" || e === null) continue;
    const r = e as Record<string, unknown>;
    if (typeof r.hashes === "object" && r.hashes !== null) {
      hashes = { ...(r.hashes as Record<string, string>) };
    } else if (typeof r.file === "string" && typeof r.key === "string") {
      values.set(JSON.stringify([r.file, r.key]), {
        file: r.file,
        key: r.key,
        value: r.value,
      });
    }
  }
  return { hashes, values: [...values.values()] };
}

/**
 * Loads everything the reporter reads. `input` is the stage input (the
 * simulation output). A missing or unparsable content-panel or structural
 * output is `null`; the core turns that into `report_source_missing`.
 */
export async function loadReportSource(
  deps: LoadDeps,
  runId: string,
  input: SimulationInput,
): Promise<ReportSource> {
  const { client } = deps;

  const [run] = await rows(
    client.from("pipeline_runs").select("creator_role,config_snapshot").eq("id", runId),
    "pipeline_runs",
    runSchema,
  );
  if (run === undefined) {
    throw new Error(`Run ${runId} not found while loading the report source`);
  }

  const stageRows = await rows(
    client
      .from("stage_results")
      .select("id,stage_name,attempt,loop_round,status,output:metrics->output")
      .eq("run_id", runId)
      .in("stage_name", ["content_panel", "structural_screening", "simulation"])
      .eq("status", "succeeded"),
    "stage_results",
    stageRowSchema,
  );
  const picked = (name: string) => latestSucceeded(stageRows, name);

  const cpRow = picked("content_panel");
  const cp = cpRow ? contentPanelOutputSchema.safeParse(cpRow.output) : null;
  const stRow = picked("structural_screening");
  const st = stRow ? structuralOutputSchema.safeParse(stRow.output) : null;
  const simRow = picked("simulation");

  const [pool, dropped, decisions, interrupts, calls] = await Promise.all([
    deps.pool.load(runId),
    paged(
      client,
      "dropped_items",
      "item_ref,stage,reason,metric_values,threshold_value,config_hash,created_at",
      runId,
      ["created_at", "id"],
      droppedSchema,
    ),
    paged(
      client,
      "agent_decisions",
      "stage,decision,rationale,details,created_at",
      runId,
      ["created_at", "id"],
      decisionSchema,
    ),
    paged(
      client,
      "interrupts",
      "stage,question,options,answer,purpose,created_at,answered_at",
      runId,
      ["created_at", "id"],
      interruptSchema,
    ),
    paged(
      client,
      "agent_calls",
      "stage,judge_id,prompt_stage,prompt_version,vendor,model_id,model_version,temperature",
      runId,
      ["id"],
      callSchema,
    ),
  ]);

  let rehearsal: ReportSource["rehearsal"] = null;
  if (!input.skipped) {
    const [row] = await rows(
      client
        .from("sim_cfa_rehearsals")
        .select("round,label_text,results")
        .eq("run_id", runId)
        .order("round", { ascending: false })
        .limit(1),
      "sim_cfa_rehearsals",
      rehearsalRowSchema,
    );
    rehearsal =
      row === undefined
        ? null
        : { round: row.round, labelText: row.label_text, results: row.results };
  }

  return {
    runId,
    creatorRole: run.creator_role,
    input,
    simulationAttemptId: simRow?.id ?? null,
    contentPanel:
      cpRow && cp?.success ? { attemptId: cpRow.id, output: cp.data } : null,
    structural:
      stRow && st?.success ? { attemptId: stRow.id, output: st.data } : null,
    pool,
    dropped,
    decisions,
    interrupts,
    modelUse: aggregateCalls(calls),
    rehearsal,
    configSnapshot: readConfigSnapshot(run.config_snapshot),
  };
}
