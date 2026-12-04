/**
 * Real ReporterDeps (report-and-review task 7.3).
 *
 * Nothing runs at import time: the Service_Role_Client is created on the first
 * call of `createSupabaseReporterDeps`. No `server-only` import, so the worker
 * can load this module.
 */
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import {
  createStorePoolPort,
  SupabasePoolStore,
  type ReportPoolPort,
} from "./pool-port";
import type { ReporterDeps } from "./reporter";
import { loadReportSource, type SourceClient } from "./source";

/** The part of supabase-js the attacher uses. */
export interface RpcClient {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** Calls `attach_run_scale`; throws on a database error or a non-string id. */
export function createAttacher(client: RpcClient): ReporterDeps["attachScale"] {
  return async (runId, draft, tier) => {
    const { data, error } = await client.rpc("attach_run_scale", {
      p_run_id: runId,
      p_scale: draft,
      p_validity_tier: tier,
    });
    if (error !== null) {
      throw new Error(`attach_run_scale failed: ${error.message}`);
    }
    if (typeof data !== "string") {
      throw new Error("attach_run_scale returned no scale id");
    }
    return data;
  };
}

/** The worker's ReporterDeps. Creates the client when called. */
export function createSupabaseReporterDeps(): ReporterDeps {
  const client = createServiceRoleClient();
  const pool: ReportPoolPort = createStorePoolPort(new SupabasePoolStore(client));
  return {
    // supabase-js builders satisfy SourceClient structurally at run time.
    loadSource: (runId, input) =>
      loadReportSource(
        { client: client as unknown as SourceClient, pool },
        runId,
        input,
      ),
    attachScale: createAttacher(client as unknown as RpcClient),
    clock: () => new Date(),
  };
}
