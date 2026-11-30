/**
 * Live_Smoke_Test logic (agent-foundation design, "Live_Smoke_Test",
 * `runSmoke` steps 1 to 7; Requirements 4.5, 10.2, 10.3, 10.5 to 10.7, 10.9 to
 * 10.12, 10.19, 10.20, 10.23, 10.24, 10.25).
 *
 * Run by `live-smoke.ts` under `tsx`; tests import `runSmoke` with injected
 * dependencies. This module has no side effect at import time, never prompts,
 * creates no Supabase client and does not import `server-only`. Every printed
 * string goes through `redactSecrets`. It holds no configured value.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { ConfigError, get, loadConfig, type LoadOptions } from "@/lib/config";

import type { Clock } from "../decision/decide";
import { apiKeySecretsForRedaction, buildModel } from "../models/factory";
import type { BuiltModel, ModelTarget } from "../models/targets";
import {
  EXIT_CODES,
  collectSmokePlan,
  formatPairReport,
  pairOutcome,
  redactSecrets,
  selectExitCode,
  type ExitCode,
  type PairOutcome,
  type PairReport,
} from "./plan";
import { runDecisionProbe, runStructuredOutputProbe } from "./probes";

export interface SmokeDeps {
  /** Workspace root: `.env.local` is read from here. */
  readonly cwd: string;
  /** Receives one printed line (or block) per call. */
  readonly write: (text: string) => void;
  /** Builds the model of one target; may throw (build error, Requirement 10.20). */
  readonly buildModel: (target: ModelTarget) => BuiltModel;
  readonly clock: Clock;
  /** Config location override for tests; production leaves it unset. */
  readonly config?: LoadOptions;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runSmoke(deps: SmokeDeps): Promise<ExitCode> {
  const print = (text: string): void => {
    const secrets = apiKeySecretsForRedaction().map((entry) => entry.value);
    deps.write(redactSecrets(text, secrets));
  };
  const configOptions: { config?: LoadOptions } =
    deps.config === undefined ? {} : { config: deps.config };

  // Step 1: .env.local (10.2, 10.3).
  const envPath = path.join(deps.cwd, ".env.local");
  if (!existsSync(envPath)) {
    print(`Missing .env.local at ${envPath}. Create it from .env.example.`);
    return EXIT_CODES.envFileMissing;
  }
  process.loadEnvFile(envPath);

  // Step 2: load the model config (10.25).
  let data: ReturnType<typeof loadConfig<"model">>;
  try {
    data = loadConfig("model", deps.config);
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Smoke test setup failed: ${error.message}`);
      return EXIT_CODES.setupError;
    }
    throw error;
  }

  // Step 3: the global attempt bound, before the plan and any build (10.23, 10.24).
  try {
    get("model", "structured_output_attempts", deps.config);
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Smoke test setup failed: ${error.message}`);
      return EXIT_CODES.setupError;
    }
    throw error;
  }

  // Step 4: plan (10.4 to 10.7).
  const plan = collectSmokePlan(data);

  // Steps 5 and 6: probes and report per called pair.
  const outcomes: PairOutcome[] = [];
  for (const pair of plan.called) {
    let report: PairReport;
    let built: BuiltModel | null = null;
    let buildError = "";
    try {
      built = deps.buildModel(pair.target);
    } catch (error) {
      buildError = messageOf(error);
    }
    if (built === null) {
      // Build failure: both probes failed, no probe runs (10.20).
      report = {
        targetLabel: pair.label,
        vendor: pair.vendor,
        model: pair.model,
        covers: pair.covers,
        decision: {
          outcome: "failed",
          answer: null,
          latencyMs: null,
          error: buildError,
        },
        structured: { outcome: "failed", latencyMs: null, error: buildError },
      };
    } else {
      const decision = await runDecisionProbe({
        built,
        clock: deps.clock,
        ...configOptions,
      });
      // Runs whatever the Decision_Probe outcome was, on the same model (10.19).
      const structured = await runStructuredOutputProbe({
        built,
        clock: deps.clock,
        ...configOptions,
      });
      report = {
        targetLabel: pair.label,
        vendor: pair.vendor,
        model: pair.model,
        covers: pair.covers,
        decision,
        structured,
      };
    }
    outcomes.push(pairOutcome(report.decision.outcome, report.structured.outcome));
    print(formatPairReport(report));
  }

  // Step 7: skipped targets, then the exit code (10.6, 10.12).
  if (plan.called.length === 0) {
    print("Nothing is configured: every model target has an undecided value.");
  }
  for (const skipped of plan.skipped) {
    print(`Skipped ${skipped.label}: undecided ${skipped.nullKeys.join(", ")}`);
  }
  return selectExitCode(outcomes);
}

/** Production dependencies: the real factory, process cwd, console and system clock. */
export function realSmokeDeps(): SmokeDeps {
  return {
    cwd: process.cwd(),
    write: (text) => {
      console.log(text);
    },
    buildModel: (target) =>
      buildModel(target.kind === "stage" ? target.stage : target.id),
    clock: {
      now: () => performance.now(),
      isoNow: () => new Date().toISOString(),
    },
  };
}
