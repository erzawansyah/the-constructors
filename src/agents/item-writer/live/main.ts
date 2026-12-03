/**
 * Item_Writer live script logic (item-pool design, "Item_Writer live script").
 *
 * BILLABLE: makes real model calls. Run only by the owner with
 * `npm run items:live -- --confirm-billable`. No test and no hook runs it with
 * the flag. No side effect at import time and no configured value. Every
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
import { activeItems } from "../../pool/record";
import { redactSecrets } from "../../smoke/plan";
import { MemorySink } from "../../trace/sink";
import { createItemWriter } from "../item-writer";
import { createRealItemWriterDeps } from "../real-deps";
import { testLiteratureReport, type LiveRole } from "./fixtures";

export const CONFIRM_FLAG = "--confirm-billable";

export const LIVE_EXIT_CODES = {
  ok: 0,
  failed: 1,
  notConfirmed: 2,
  configError: 3,
} as const;

const ROLES: readonly LiveRole[] = ["scientist", "business"];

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

export async function runLiveItems(deps: LiveDeps): Promise<number> {
  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((entry) => entry.value);
    deps.write(redactSecrets(text, secrets));
  };

  // Before any config read and before any model is built.
  if (!deps.argv.includes(CONFIRM_FLAG)) {
    print(
      [
        "Dry run. Nothing was called.",
        "With the flag this script would, for a Scientist and a Business TEST ONLY Literature_Report:",
        "  - read the real procedure, model and runtime config (a null key stops the run, naming it);",
        "  - build the real item_writer model and generate the item pool into an in-memory store;",
        "  - print the stored items and the Trace_Records.",
        `This run is billable: it calls real models. Run it with ${CONFIRM_FLAG} to continue.`,
      ].join("\n"),
    );
    return LIVE_EXIT_CODES.notConfirmed;
  }

  try {
    for (const role of ROLES) {
      print(`\n=== Item pool as ${role} ===`);
      const runId = randomUUID();
      print(`Run id: ${runId}`);
      const sink = new MemorySink();
      const pool = new MemoryPoolStore();
      const dropped = new MemoryDroppedItemWriter();
      const writer = createItemWriter({
        ...createRealItemWriterDeps({
          sink,
          pool,
          dropped,
          clock: deps.clock,
          ...(deps.config === undefined ? {} : { config: deps.config }),
        }),
        buildModel: deps.buildModel,
      });
      const result = await writer.run({
        runId,
        stageResultId: null,
        round: 1,
        report: testLiteratureReport(role),
        creatorRole: role,
      });
      if (result.kind === "pool_too_large") {
        print(
          `Pool too large: planned ${result.poolSize}, limit ${result.maxPoolSize}.`,
        );
        continue;
      }
      print("\nPool_Plan:");
      print(JSON.stringify(result.output.plan, null, 2));
      print("\nItems:");
      for (const item of activeItems(await pool.load(runId))) {
        print(`${item.itemId} [${item.current.indicatorId}] ${item.current.text}`);
      }
      print("\nTrace_Records:");
      for (const record of sink.records()) {
        print(JSON.stringify(record));
      }
    }
    return LIVE_EXIT_CODES.ok;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live item run stopped: ${error.message}`);
      return LIVE_EXIT_CODES.configError;
    }
    print(`Live item run failed: ${messageOf(error)}`);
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
    buildModel: (config) => buildStageModel("item_writer", config),
  };
}
