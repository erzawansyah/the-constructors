/**
 * Real LiteratureDeps (literature-agent design, "Stage adapter").
 *
 * Uses the worker-safe service-role client (not `admin.ts`, which imports
 * `server-only`). Nothing runs at import time: the client is created on the
 * first call of `createRealLiteratureDeps()` and memoized. HTTP clients are
 * built per `buildTools` call over the process-level `limiterFor(api)`
 * limiters, the global `fetch` and `process.env`.
 */
import type { LoadOptions, PromptStage } from "@/lib/config";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { Clock } from "../decision/decide";
import { buildStageModel } from "../models/factory";
import { loadPrompt } from "../prompt-registry/registry";
import { SupabaseSink, type AgentCallsClient } from "../trace/supabase-sink";
import {
  SupabaseCatalogWriter,
  type CatalogWriterClient,
} from "./catalog-writer";
import {
  SupabaseDecisionWriter,
  type DecisionWriterClient,
} from "./decision-writer";
import type { InterruptsClient } from "../interviewer/interrupt-source";
import { SupabaseLiteratureInterruptSource } from "./interrupt-source";
import type { LiteratureDeps } from "./literature";
import {
  SupabaseResearchStore,
  type ResearchStoreClient,
} from "./research-store";
import {
  HttpClient,
  type BaseUrlVariable,
  type FetchFn,
  type HttpEnv,
} from "./tools/http-client";
import {
  limiterFor,
  type LimiterClock,
  type LiteratureApi,
} from "./tools/rate-limiter";
import { buildLiteratureTools } from "./tools/tool-set";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

const limiterClock: LimiterClock = {
  nowMs: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const BASE_URL_VARIABLE: Record<LiteratureApi, BaseUrlVariable> = {
  openalex: "OPENALEX_API_URL",
  crossref: "CROSSREF_API_URL",
  semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
};

let memoizedClient: ReturnType<typeof createServiceRoleClient> | null = null;

function serviceClient(): ReturnType<typeof createServiceRoleClient> {
  if (memoizedClient === null) {
    memoizedClient = createServiceRoleClient();
  }
  return memoizedClient;
}

export function createRealLiteratureDeps(): LiteratureDeps {
  const client = serviceClient();
  const env: HttpEnv = { get: (name) => process.env[name] };
  const fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init);
  return {
    buildModel: (config?: LoadOptions) =>
      buildStageModel("literature", config),
    loadPrompt: (stage: PromptStage, config?: LoadOptions) =>
      loadPrompt(stage, config === undefined ? undefined : { config }),
    buildTools: (recorder, latch, descriptions) => {
      const make = (api: LiteratureApi) =>
        new HttpClient({
          api,
          baseUrlVariable: BASE_URL_VARIABLE[api],
          fetch: fetchFn,
          env,
          limiter: limiterFor(api),
          clock: limiterClock,
        });
      return buildLiteratureTools({
        clients: {
          openalex: make("openalex"),
          crossref: make("crossref"),
          semanticScholar: make("semantic_scholar"),
        },
        env,
        recorder,
        descriptions,
        latch,
        clock: systemClock,
      });
    },
    sink: new SupabaseSink(client as unknown as AgentCallsClient),
    interrupts: new SupabaseLiteratureInterruptSource(
      client as unknown as InterruptsClient,
    ),
    research: new SupabaseResearchStore(
      client as unknown as ResearchStoreClient,
    ),
    catalog: new SupabaseCatalogWriter(client as unknown as CatalogWriterClient),
    decisions: new SupabaseDecisionWriter(
      client as unknown as DecisionWriterClient,
    ),
    clock: systemClock,
  };
}

/** Test-only: forget the memoized client. */
export function resetRealLiteratureClientForTests(): void {
  memoizedClient = null;
}
