/**
 * Language_Reviewer live script logic (item-pool design, "Language_Reviewer
 * live script").
 *
 * BILLABLE: makes real model calls. Run only by the owner with
 * `npm run language:live -- --confirm-billable`. No test and no hook runs it
 * with the flag. No side effect at import time and no configured value. Every
 * store is in memory; nothing is written to Supabase.
 */
import { randomUUID } from "node:crypto";

import { ConfigError, type LoadOptions } from "@/lib/config";

import type { Clock } from "../../decision/decide";
import {
  apiKeySecretsForRedaction,
  buildStageModel,
} from "../../models/factory";
import type { BuiltModel } from "../../models/targets";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { MemoryPoolStore } from "../../pool/pool-store";
import { redactSecrets } from "../../smoke/plan";
import { MemorySink } from "../../trace/sink";
import { createRealLanguageReviewerDeps } from "../real-deps";
import { createLanguageReviewer } from "../reviewer";
import { testItemWriterOutput, testPoolEntries } from "./fixtures";

export const CONFIRM_FLAG = "--confirm-billable";

export const LIVE_EXIT_CODES = {
  ok: 0,
  failed: 1,
  notConfirmed: 2,
  configError: 3,
} as const;

export interface LiveDeps {
  readonly argv: readonly string[];
  readonly write: (text: string) => void;
  readonly clock: Clock;
  /** Called only after the flag is confirmed. */
  readonly buildModel: (config?: LoadOptions) => BuiltModel;
  readonly config?: LoadOptions;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runLiveLanguage(deps: LiveDeps): Promise<number> {
  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((entry) => entry.value);
    deps.write(redactSecrets(text, secrets));
  };

  // Before any config read and before any model is built.
  if (!deps.argv.includes(CONFIRM_FLAG)) {
    print(
      [
        "Dry run. Nothing was called.",
        "With the flag this script would, for a TEST ONLY pool of six items:",
        "  - read the real procedure, model and runtime config (a null key stops the run, naming it);",
        "  - build the real language_reviewer model and review the pool in an in-memory store;",
        "  - print each decision, each quote, the dropped items and the Trace_Records.",
        `This run is billable: it calls real models. Run it with ${CONFIRM_FLAG} to continue.`,
      ].join("\n"),
    );
    return LIVE_EXIT_CODES.notConfirmed;
  }

  try {
    const runId = randomUUID();
    print(`Run id: ${runId}`);
    const sink = new MemorySink();
    const pool = new MemoryPoolStore();
    const dropped = new MemoryDroppedItemWriter();
    await pool.append(runId, null, testPoolEntries());
    const reviewer = createLanguageReviewer({
      ...createRealLanguageReviewerDeps({
        sink,
        pool,
        dropped,
        clock: deps.clock,
        ...(deps.config === undefined ? {} : { config: deps.config }),
      }),
      buildModel: deps.buildModel,
    });
    const result = await reviewer.run({
      runId,
      stageResultId: null,
      round: 1,
      input: testItemWriterOutput(),
    });
    if (result.kind === "flag_config_invalid") {
      print(
        `Active flag configuration invalid: flag ${result.flag}, reason ${result.reason}.`,
      );
      return LIVE_EXIT_CODES.failed;
    }
    print("\nDecisions and quotes:");
    for (const entry of (await pool.load(runId)).entries) {
      if (entry.kind === "language_flag") {
        print(`${entry.subject} ${JSON.stringify(entry.payload)}`);
      }
    }
    print("\nOutput:");
    print(
      JSON.stringify(
        {
          reviewedItemIds: result.output.reviewedItemIds,
          droppedItemIds: result.output.droppedItemIds,
          activeItemIds: result.output.activeItemIds,
          metrics: result.output.metrics,
        },
        null,
        2,
      ),
    );
    print("\nTrace_Records:");
    for (const record of sink.records()) {
      print(JSON.stringify(record));
    }
    return LIVE_EXIT_CODES.ok;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live language run stopped: ${error.message}`);
      return LIVE_EXIT_CODES.configError;
    }
    print(`Live language run failed: ${messageOf(error)}`);
    return LIVE_EXIT_CODES.failed;
  }
}

/** Production dependencies: process argv, console, system clock, real model factory. */
export function realLiveDeps(): LiveDeps {
  return {
    argv: process.argv.slice(2),
    write: (text) => {
      console.log(text);
    },
    clock: {
      now: () => performance.now(),
      isoNow: () => new Date().toISOString(),
    },
    buildModel: (config) => buildStageModel("language_reviewer", config),
  };
}
