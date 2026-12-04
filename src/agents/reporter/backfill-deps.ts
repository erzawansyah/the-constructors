/**
 * Real BackfillDeps (task 3.6): service-role reads and one guarded write.
 * Nothing runs at import time. Not imported by tests.
 */
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { BackfillDeps } from "./backfill";
import { createReporterCore } from "./reporter";
import { createSupabaseReporterDeps } from "./real-deps";

function fail(what: string, error: { message: string }): never {
  throw new Error(`backfill: ${what} failed: ${error.message}`);
}

export function createSupabaseBackfillDeps(): BackfillDeps {
  const client = createServiceRoleClient();
  return {
    async loadRun(runId) {
      const { data, error } = await client
        .from("pipeline_runs")
        .select("status,scale_id")
        .eq("id", runId)
        .maybeSingle();
      if (error) return fail("pipeline_runs read", error);
      return data ? { status: String(data.status), scaleId: data.scale_id ?? null } : null;
    },
    async loadReporterRow(runId) {
      const { data, error } = await client
        .from("stage_results")
        .select("id,metrics,started_at")
        .eq("run_id", runId)
        .eq("stage_name", "reporter")
        .eq("status", "succeeded")
        .order("started_at", { ascending: false })
        .limit(1);
      if (error) return fail("reporter row read", error);
      const row = data?.[0];
      return row ? { id: String(row.id), metrics: row.metrics } : null;
    },
    async loadLastSimulationOutput(runId) {
      const { data, error } = await client
        .from("stage_results")
        .select("metrics,started_at")
        .eq("run_id", runId)
        .eq("stage_name", "simulation")
        .eq("status", "succeeded")
        .order("started_at", { ascending: false })
        .limit(1);
      if (error) return fail("simulation row read", error);
      const metrics = data?.[0]?.metrics as { output?: unknown } | null | undefined;
      return metrics?.output ?? null;
    },
    reporter: createReporterCore(createSupabaseReporterDeps()),
    async writeOutput(rowId, output) {
      const { data: current, error: readError } = await client
        .from("stage_results")
        .select("metrics")
        .eq("id", rowId)
        .single();
      if (readError) return fail("reporter row read", readError);
      const metrics =
        typeof current.metrics === "object" && current.metrics !== null
          ? (current.metrics as Record<string, unknown>)
          : {};
      if (metrics.output !== undefined && metrics.output !== null) return false;
      // The guard on metrics->output keeps a concurrent writer from being overwritten.
      const { data, error } = await client
        .from("stage_results")
        .update({ metrics: { ...metrics, output } })
        .eq("id", rowId)
        .is("metrics->output", null)
        .select("id");
      if (error) return fail("reporter row write", error);
      return (data?.length ?? 0) === 1;
    },
  };
}
