/**
 * Literature_Live_Script logic (literature-agent design, "Literature_Live_Script").
 *
 * BILLABLE: makes real model calls and real literature API calls. Run only by
 * the owner with `npm run literature:live -- --confirm-billable`. No test and
 * no hook imports or starts this module (Requirement 15.12). It has no side
 * effect at import time and holds no configured value. It writes nothing to
 * Supabase: every store is in memory.
 */
import { createInterface } from "node:readline/promises";

import { ConfigError, type LoadOptions } from "@/lib/config";

import type { Clock } from "../../decision/decide";
import type { InterviewBrief } from "../../interviewer/brief-schema";
import {
  apiKeySecretsForRedaction,
  buildStageModel,
} from "../../models/factory";
import { loadPrompt } from "../../prompt-registry/registry";
import { redactSecrets } from "../../smoke/plan";
import { MemorySink } from "../../trace/sink";
import { MemoryCatalogWriter } from "../catalog-writer";
import { MemoryDecisionWriter } from "../decision-writer";
import { MemoryLiteratureInterruptSource } from "../interrupt-source";
import {
  createLiteratureCore,
  LiteratureBoundFailure,
  type AttemptResult,
  type LiteratureDeps,
} from "../literature";
import { MemoryResearchStore } from "../research-store";
import {
  HttpClient,
  type BaseUrlVariable,
  type FetchFn,
  type HttpEnv,
} from "../tools/http-client";
import {
  limiterFor,
  type LimiterClock,
  type LiteratureApi,
} from "../tools/rate-limiter";
import { buildLiteratureTools } from "../tools/tool-set";

export const CONFIRM_FLAG = "--confirm-billable";

export const LIVE_EXIT_CODES = {
  ok: 0,
  failed: 1,
  notConfirmed: 2,
  configError: 3,
} as const;

const REQUIRED_VARIABLES = [
  "OPENALEX_API_URL",
  "CROSSREF_API_URL",
  "SEMANTIC_SCHOLAR_API_URL",
] as const;

const OPTIONAL_VARIABLES = [
  "OPENALEX_API_KEY",
  "SEMANTIC_SCHOLAR_API_KEY",
  "LITERATURE_CONTACT_EMAIL",
] as const;

/** Values that must never be printed. */
const SECRET_VARIABLES = [
  "OPENALEX_API_KEY",
  "SEMANTIC_SCHOLAR_API_KEY",
  "LITERATURE_CONTACT_EMAIL",
] as const;

const BASE_URL_VARIABLE: Record<LiteratureApi, BaseUrlVariable> = {
  openalex: "OPENALEX_API_URL",
  crossref: "CROSSREF_API_URL",
  semantic_scholar: "SEMANTIC_SCHOLAR_API_URL",
};

const ROLES = ["scientist", "business"] as const;

const REQUEST_TEXT =
  "TEST ONLY: Sunday scaries (everyday anticipatory dread about the coming work week, not an anxiety disorder)";

/** Interview_Brief fixture. TEST ONLY: it is not an interview result. */
function briefFor(role: (typeof ROLES)[number]): InterviewBrief {
  return {
    requestText: REQUEST_TEXT,
    creatorRole: role,
    constructName: "Sunday scaries (TEST ONLY)",
    checklist: {
      construct_definition:
        "TEST ONLY: everyday anticipatory dread about the coming work week, not an anxiety disorder.",
      target_population: "TEST ONLY: adults in paid work.",
      intended_dimensions: "TEST ONLY: one dimension.",
      time_frame: "TEST ONLY: the last month.",
      context_of_use: "TEST ONLY: self-insight and research.",
    },
    clinical: {
      classification: "non_clinical",
      gateChoice: null,
      constructSource: "request",
    },
    interviewTurns: 1,
  };
}

export interface LiveDeps {
  readonly argv: readonly string[];
  readonly env: (name: string) => string | undefined;
  readonly write: (text: string) => void;
  readonly readLine: (prompt: string) => Promise<string>;
  readonly clock: Clock;
  readonly fetchFn: FetchFn;
  readonly config?: LoadOptions;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runLiveLiterature(deps: LiveDeps): Promise<number> {
  const print = (text: string): void => {
    const secrets = [
      ...apiKeySecretsForRedaction().map((entry) => entry.value),
      ...SECRET_VARIABLES.map((name) => deps.env(name) ?? ""),
    ];
    deps.write(redactSecrets(text, secrets));
  };

  // Before any config read (Requirement 15.9).
  if (!deps.argv.includes(CONFIRM_FLAG)) {
    print(
      `This run is billable: it calls real models and real literature APIs. Run it with ${CONFIRM_FLAG} to continue.`,
    );
    return LIVE_EXIT_CODES.notConfirmed;
  }

  // Environment check: names and set/unset only, never values.
  print("Environment:");
  const missing: string[] = [];
  for (const name of [...REQUIRED_VARIABLES, ...OPTIONAL_VARIABLES]) {
    const value = deps.env(name);
    const isSet = value !== undefined && value !== "";
    print(`  ${name}: ${isSet ? "set" : "not set"}`);
    if (!isSet && (REQUIRED_VARIABLES as readonly string[]).includes(name)) {
      missing.push(name);
    }
  }
  if (missing.length > 0) {
    print(
      `Live literature run stopped: ${missing.join(", ")} must be set. No model call was made.`,
    );
    return LIVE_EXIT_CODES.configError;
  }
  const openAlexKey = deps.env("OPENALEX_API_KEY");
  if (openAlexKey === undefined || openAlexKey === "") {
    print(
      "Note: OPENALEX_API_KEY is not set; OpenAlex may limit or refuse calls without a key.",
    );
  }

  const env: HttpEnv = { get: (name) => deps.env(name) };
  const limiterClock: LimiterClock = {
    nowMs: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };

  try {
    for (const role of ROLES) {
      print(`\n=== Literature research as ${role} ===`);
      const runId = crypto.randomUUID();
      print(`Run id: ${runId}`);
      const sink = new MemorySink();
      const interrupts = new MemoryLiteratureInterruptSource();
      const research = new MemoryResearchStore();
      const catalog = new MemoryCatalogWriter();
      const decisions = new MemoryDecisionWriter();
      const literatureDeps: LiteratureDeps = {
        buildModel: (config) => buildStageModel("literature", config),
        loadPrompt: (stage, config) =>
          loadPrompt(stage, config === undefined ? undefined : { config }),
        buildTools: (recorder, latch, descriptions) => {
          const make = (api: LiteratureApi) =>
            new HttpClient({
              api,
              baseUrlVariable: BASE_URL_VARIABLE[api],
              fetch: deps.fetchFn,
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
            clock: deps.clock,
          });
        },
        sink,
        interrupts,
        research,
        catalog,
        decisions,
        clock: deps.clock,
        ...(deps.config === undefined ? {} : { config: deps.config }),
      };
      const core = createLiteratureCore(literatureDeps);
      const brief = briefFor(role);

      let answer: string | undefined;
      let result: AttemptResult | null = null;
      let boundFailure: string | null = null;
      try {
        for (;;) {
          result = await core.runAttempt({
            runId,
            creatorRole: role,
            brief,
            ...(answer === undefined ? {} : { answer }),
            stageResultId: null,
          });
          if (result.kind !== "ask") break;

          const options = result.options;
          const row = interrupts.open(
            runId,
            result.question,
            options,
            result.purpose,
          );
          print(`\n${result.question}`);
          options.forEach((o, i) => print(`  ${i + 1}. ${o}`));
          let chosen: string | undefined;
          while (chosen === undefined) {
            const typed = (await deps.readLine("> ")).trim();
            const n = Number(typed);
            chosen = typed !== "" && Number.isInteger(n) ? options[n - 1] : undefined;
            if (chosen === undefined) {
              print(`Type a number from 1 to ${options.length}.`);
            }
          }
          interrupts.answer(row.id, chosen);
          answer = chosen;
        }
      } catch (error) {
        if (error instanceof LiteratureBoundFailure) {
          boundFailure = error.message;
        } else {
          throw error;
        }
      }

      if (boundFailure !== null) {
        print(`\nLiterature_Bound_Failure: ${boundFailure}`);
      } else if (result?.kind === "completed") {
        print("\nLiterature_Report:");
        print(JSON.stringify(result.report, null, 2));
      } else if (result?.kind === "end_early") {
        print("\nEnded early (use an existing scale). Basis:");
        print(JSON.stringify(result.basis, null, 2));
      }

      print("\nCatalog rows it would write:");
      for (const row of catalog.rows()) print(JSON.stringify(row));
      print("\nCommittee_Decisions:");
      for (const row of decisions.rows()) print(JSON.stringify(row));
      print("\nTrace_Records:");
      for (const record of sink.records()) print(JSON.stringify(record));
      print("\nTool_Call_Records:");
      const record = await research.load(runId);
      for (const call of record.toolCalls.values()) {
        print(JSON.stringify(call));
      }
    }
    return LIVE_EXIT_CODES.ok;
  } catch (error) {
    if (error instanceof ConfigError) {
      print(`Live literature run stopped: ${error.message}`);
      return LIVE_EXIT_CODES.configError;
    }
    print(`Live literature run failed: ${messageOf(error)}`);
    return LIVE_EXIT_CODES.failed;
  }
}

/** Production dependencies: process argv and env, console, terminal input, system clock, global fetch. */
export function realLiveDeps(): LiveDeps {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const globalFetch = globalThis.fetch.bind(globalThis);
  return {
    argv: process.argv.slice(2),
    env: (name) => process.env[name],
    write: (text) => {
      console.log(text);
    },
    readLine: (prompt) => rl.question(prompt),
    clock: {
      now: () => performance.now(),
      isoNow: () => new Date().toISOString(),
    },
    fetchFn: globalFetch,
  };
}
