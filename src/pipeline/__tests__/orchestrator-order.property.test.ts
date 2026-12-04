/**
 * Property test for stage order (pipeline-skeleton, task 6.2).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.asyncProperty, fc.array, fc.constantFrom, fc.oneof, fc.tuple, fc.uuid.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 * Config values (TEST ONLY) are written into a temporary config directory;
 * no committed file in app-config/ is changed. The helper that builds the
 * in-memory StageRunners lives in this file on purpose.
 */
// Feature: pipeline-skeleton, Property 2: Stages run in order within a loop round
import fc from "fast-check";
import YAML from "yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  copyCommittedConfig,
  configFilePath,
  readCommittedConfigText,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";
import { clearConfigCache } from "@/lib/config/loader";

import {
  runClaimedRun,
  type ClaimedRun,
  type StageRunners,
  type WriteResult,
} from "../orchestrator";
import type { LoopReason, StageImplementation } from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState } from "../resume-state";
import { stubOutput } from "../stages/stub-common";
import {
  stubItemWriterVariant,
  stubContentPanelVariant,
  stubLanguageReviewerVariant,
  stubLiteratureVariant,
  stubStructuralScreeningVariant,
  stubSimulationVariant,
  stubReporterVariant,
  TEST_ONLY_REPORTER_OUTPUT,
  TEST_ONLY_SIMULATION_OUTPUT,
  TEST_ONLY_STRUCTURAL_OUTPUT,
  TEST_ONLY_CONTENT_PANEL_OUTPUT,
  TEST_ONLY_INTERVIEW_BRIEF,
  TEST_ONLY_ITEM_WRITER_OUTPUT,
  TEST_ONLY_LANGUAGE_REVIEW_OUTPUT,
  TEST_ONLY_LITERATURE_REPORT,
} from "../stages/test-variants";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const PARAMS = { seed: SEED, numRuns: NUM_RUNS } as const;

const TEST_ONLY_BOUND = 5; // TEST ONLY loop bound, above the longest script
const MAX_LOOPS = 4; // TEST ONLY script length cap (4 < TEST_ONLY_BOUND)

interface ScriptedLoop {
  stage: StageName;
  reason: LoopReason;
}

const ITEM_WRITER_INDEX = STAGE_ORDER.indexOf("item_writer");
const LOOP_SOURCES = STAGE_ORDER.slice(ITEM_WRITER_INDEX + 1);

// Valid loop_back sources: any slot after item_writer for too_few_items,
// content_panel only for panel_revision.
const loopArb: fc.Arbitrary<ScriptedLoop> = fc.oneof(
  fc
    .constantFrom(...LOOP_SOURCES)
    .map((stage): ScriptedLoop => ({ stage, reason: "too_few_items" })),
  fc.constant<ScriptedLoop>({
    stage: "content_panel",
    reason: "panel_revision",
  }),
);
const scriptArb = fc.array(loopArb, { maxLength: MAX_LOOPS });

interface Started {
  stage: StageName;
  attempt: number;
  loopRound: number;
}

function makeFakeRunners(): {
  deps: StageRunners;
  started: Started[];
  looped: LoopReason[];
  finished: { status: string }[];
} {
  const started: Started[] = [];
  const looped: LoopReason[] = [];
  const finished: { status: string }[] = [];
  let next = 0;
  const ok = async (): Promise<WriteResult> => "applied";
  const deps: StageRunners = {
    async startAttempt(p) {
      started.push({
        stage: p.stage,
        attempt: p.attempt,
        loopRound: p.loopRound,
      });
      next += 1;
      return { result: "applied", attemptId: `attempt-${next}` };
    },
    async endAttempt(p) {
      if (p.status === "looped_back" && p.loopReason !== null) {
        looped.push(p.loopReason);
      }
      return "applied";
    },
    openInterrupt: ok,
    abandonRun: ok,
    async finishRun(p) {
      finished.push({ status: p.status });
      return "applied";
    },
    appendConfigSnapshot: ok,
    heartbeat: ok,
    async readCancelRequested() {
      return false;
    },
  };
  return { deps, started, looped, finished };
}

/** Expected attempts, written from Requirement 3.1 and the loop rule. */
function expectedStarts(script: readonly ScriptedLoop[]): Started[] {
  const out: Started[] = [];
  for (let round = 0; round <= script.length; round += 1) {
    const from = round === 0 ? 0 : ITEM_WRITER_INDEX;
    const to =
      round < script.length
        ? STAGE_ORDER.indexOf(script[round].stage)
        : STAGE_ORDER.length - 1;
    for (let i = from; i <= to; i += 1) {
      out.push({ stage: STAGE_ORDER[i], attempt: 1, loopRound: round });
    }
  }
  return out;
}

describe("orchestrator stage order (Property 2)", () => {
  let configDir = "";
  const savedEnv = process.env.APP_CONFIG_DIR;
  const registry = STAGE_REGISTRY as Record<StageName, StageImplementation>;
  const original = { ...registry };

  beforeAll(() => {
    configDir = copyCommittedConfig();
    // TEST ONLY values; the committed files keep their nulls.
    const runtime = YAML.parse(readCommittedConfigText("runtime")) as {
      stages: Record<string, unknown>;
    };
    runtime.stages.max_attempts = 2; // TEST ONLY
    runtime.stages.attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.literature_attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.item_writer_attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.language_reviewer_attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.content_panel_attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.structural_screening_attempt_timeout_seconds = 30; // TEST ONLY
    runtime.stages.simulation_attempt_timeout_seconds = 30; // TEST ONLY
    writeConfigFile(configDir, "runtime", runtime);
    const procedure = YAML.parse(readCommittedConfigText("procedure")) as {
      content_panel: Record<string, unknown>;
      rewrite: Record<string, unknown>;
    };
    procedure.content_panel.max_revision_rounds = TEST_ONLY_BOUND; // TEST ONLY
    procedure.rewrite.max_rounds_scientist = TEST_ONLY_BOUND; // TEST ONLY
    procedure.rewrite.max_rounds_business = TEST_ONLY_BOUND; // TEST ONLY
    writeConfigFile(configDir, "procedure", procedure);
    expect(configFilePath(configDir, "runtime")).toContain(configDir);
    clearConfigCache();
    process.env.APP_CONFIG_DIR = configDir;
  });

  afterAll(() => {
    Object.assign(registry, original);
    if (savedEnv === undefined) delete process.env.APP_CONFIG_DIR;
    else process.env.APP_CONFIG_DIR = savedEnv;
    clearConfigCache();
    removeDir(configDir);
  });

  it("runs the slots in order within every loop round", async () => {
    await fc.assert(
      fc.asyncProperty(
        scriptArb,
        fc.constantFrom<"scientist" | "business">("scientist", "business"),
        async (script, role) => {
          let pointer = 0;
          for (const name of STAGE_ORDER) {
            const base =
              name === "literature"
                ? stubLiteratureVariant()
                : name === "item_writer"
                  ? stubItemWriterVariant()
                  : name === "language_reviewer"
                    ? stubLanguageReviewerVariant()
                    : name === "content_panel"
                      ? stubContentPanelVariant()
                      : name === "structural_screening"
                        ? stubStructuralScreeningVariant()
                        : name === "simulation"
                          ? stubSimulationVariant()
                          : name === "reporter"
                            ? stubReporterVariant()
                            : original[name];
            registry[name] = {
              ...base,
              async run() {
                const next = script[pointer];
                if (next !== undefined && next.stage === name) {
                  pointer += 1;
                  return { kind: "loop_back", reason: next.reason };
                }
                return {
                  kind: "completed",
                  output:
                    name === "interviewer"
                      ? TEST_ONLY_INTERVIEW_BRIEF
                      : name === "literature"
                        ? TEST_ONLY_LITERATURE_REPORT
                        : name === "item_writer"
                          ? TEST_ONLY_ITEM_WRITER_OUTPUT
                          : name === "language_reviewer"
                            ? TEST_ONLY_LANGUAGE_REVIEW_OUTPUT
                            : name === "content_panel"
                              ? TEST_ONLY_CONTENT_PANEL_OUTPUT
                              : name === "structural_screening"
                                ? TEST_ONLY_STRUCTURAL_OUTPUT
                                : name === "simulation"
                                  ? TEST_ONLY_SIMULATION_OUTPUT
                                  : name === "reporter"
                                    ? TEST_ONLY_REPORTER_OUTPUT
                                    : stubOutput(name),
                };
              },
            };
          }

          const { deps, started, looped, finished } = makeFakeRunners();
          const run: ClaimedRun = {
            runId: "00000000-0000-4000-8000-000000000000",
            creatorRole: role,
            resumeState: initialResumeState("TEST ONLY request", role),
            pendingInterrupt: null,
            attemptHistory: [],
            recordedValues: [],
            claimHashes: null,
            configOptions: { configDir },
          };
          await runClaimedRun(run, deps, new AbortController().signal);

          expect(started).toEqual(expectedStarts(script));
          expect(looped).toEqual(script.map((s) => s.reason));
          expect(finished).toEqual([{ status: "succeeded" }]);
        },
      ),
      PARAMS,
    );
  });
});
