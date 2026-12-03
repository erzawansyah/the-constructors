/**
 * Real SimulationDeps (structural-and-rehearsal design "Stage adapter").
 *
 * Nothing runs at import time: the Supabase and R clients are created on the
 * first call of `createSupabaseSimulationDeps`. No `server-only` import, so the
 * worker can load this module.
 */
import {
  getConfigHash,
  type LoadOptions,
  type PromptStage,
} from "@/lib/config";
import { createRClientFromEnv } from "@/lib/r-service";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { Clock } from "../decision/decide";
import { buildStageModel } from "../models/factory";
import { SupabasePoolStore } from "./pool-port";
import { loadPrompt } from "../prompt-registry/registry";
import { SupabaseSink, type AgentCallsClient } from "../trace/supabase-sink";
import { StoreSimPoolPort } from "./pool-port";
import type { SimulationDeps } from "./rehearsal";
import { SupabaseSimStore } from "./sim-store";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

/** The worker's SimulationDeps. Creates the clients when called. */
export function createSupabaseSimulationDeps(): SimulationDeps {
  const client = createServiceRoleClient();
  return {
    buildModel: (config?: LoadOptions) =>
      buildStageModel("persona_simulator", config),
    loadPrompt: (stage: PromptStage, config?: LoadOptions) =>
      loadPrompt(stage, config === undefined ? undefined : { config }),
    sink: new SupabaseSink(client as unknown as AgentCallsClient),
    store: new SupabaseSimStore(client),
    pool: new StoreSimPoolPort(new SupabasePoolStore(client)),
    rClient: createRClientFromEnv(),
    clock: systemClock,
    configHash: () => getConfigHash("procedure"),
  };
}
