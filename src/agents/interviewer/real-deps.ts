/**
 * Real InterviewerDeps (interviewer-agent design, "Stage adapter").
 *
 * Uses the worker-safe service-role client (not `admin.ts`, which imports
 * `server-only`). Nothing runs at import time: the client is created on the
 * first call of `createRealInterviewerDeps()` and memoized.
 */
import type { LoadOptions, PromptStage } from "@/lib/config";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import type { Clock } from "../decision/decide";
import { buildStageModel } from "../models/factory";
import { loadPrompt } from "../prompt-registry/registry";
import { SupabaseSink, type AgentCallsClient } from "../trace/supabase-sink";
import type { InterviewerDeps } from "./interviewer";
import {
  SupabaseConversationSource,
  type InterruptsClient,
} from "./interrupt-source";

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

let memoizedClient: ReturnType<typeof createServiceRoleClient> | null = null;

function serviceClient(): ReturnType<typeof createServiceRoleClient> {
  if (memoizedClient === null) {
    memoizedClient = createServiceRoleClient();
  }
  return memoizedClient;
}

export function createRealInterviewerDeps(): InterviewerDeps {
  const client = serviceClient();
  return {
    buildModel: (config?: LoadOptions) =>
      buildStageModel("interviewer", config),
    loadPrompt: (stage: PromptStage, config?: LoadOptions) =>
      loadPrompt(stage, config === undefined ? undefined : { config }),
    sink: new SupabaseSink(client as unknown as AgentCallsClient),
    conversation: new SupabaseConversationSource(
      client as unknown as InterruptsClient,
    ),
    clock: systemClock,
  };
}

/** Test-only: forget the memoized client. */
export function resetRealInterviewerClientForTests(): void {
  memoizedClient = null;
}
