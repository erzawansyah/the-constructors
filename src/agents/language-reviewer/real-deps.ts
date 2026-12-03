/**
 * Real LanguageReviewerDeps (item-pool design, "Language_Reviewer core").
 *
 * The caller supplies the stores and the sink (Supabase in the worker,
 * in-memory in the live script). Nothing runs at import time: the model is
 * built only when the core calls `buildModel`.
 */
import { getConfigHash, type LoadOptions, type PromptStage } from "@/lib/config";

import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { Clock } from "../decision/decide";
import { buildStageModel } from "../models/factory";
import {
  SupabaseDroppedItemWriter,
  type DroppedItemWriter,
} from "../pool/dropped-writer";
import { SupabasePoolStore, type PoolStore } from "../pool/pool-store";
import { loadPrompt } from "../prompt-registry/registry";
import type { TraceSink } from "../trace/sink";
import { SupabaseSink, type AgentCallsClient } from "../trace/supabase-sink";
import type { LanguageReviewerDeps } from "./reviewer";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

export interface RealLanguageReviewerParts {
  readonly sink: TraceSink;
  readonly pool: PoolStore;
  readonly dropped: DroppedItemWriter;
  readonly clock?: Clock;
  readonly config?: LoadOptions;
}

export function createRealLanguageReviewerDeps(
  parts: RealLanguageReviewerParts,
): LanguageReviewerDeps {
  return {
    buildModel: (config?: LoadOptions) =>
      buildStageModel("language_reviewer", config),
    loadPrompt: (stage: PromptStage, config?: LoadOptions) =>
      loadPrompt(stage, config === undefined ? undefined : { config }),
    sink: parts.sink,
    pool: parts.pool,
    dropped: parts.dropped,
    clock: parts.clock ?? systemClock,
    configHash: () => getConfigHash("procedure", parts.config),
    ...(parts.config === undefined ? {} : { config: parts.config }),
  };
}

let memoizedClient: ReturnType<typeof createServiceRoleClient> | null = null;

/** Service-role client, created on first call and memoized. */
function serviceClient(): ReturnType<typeof createServiceRoleClient> {
  if (memoizedClient === null) {
    memoizedClient = createServiceRoleClient();
  }
  return memoizedClient;
}

/** The worker's LanguageReviewerDeps: Supabase sink, pool store and dropped-item writer. */
export function createSupabaseLanguageReviewerDeps(): LanguageReviewerDeps {
  const client = serviceClient();
  return createRealLanguageReviewerDeps({
    sink: new SupabaseSink(client as unknown as AgentCallsClient),
    pool: new SupabasePoolStore(client),
    dropped: new SupabaseDroppedItemWriter(client),
  });
}

/** Test-only: forget the memoized client. */
export function resetRealLanguageReviewerClientForTests(): void {
  memoizedClient = null;
}
