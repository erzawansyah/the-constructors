/**
 * Shared TEST ONLY fixtures for the Content_Panel core tests (content-panel
 * tasks 6.3, 6.4 and 6.4a import this file; keep its exports stable).
 *
 * Exports
 * - Constants: `RUN_ID`, `STAGE_RESULT_ID`, `CONFIG_HASH`, option lists
 *   (`RELEVANCE_OPTIONS`, `RELEVANT_OPTIONS`, `DISTINCTIVENESS_OPTIONS`) and the
 *   answer words `NOT_RELEVANT`, `SOMEWHAT`, `QUITE`, `HIGHLY`, `UNCERTAIN`.
 * - `SEED_ITEMS`, `itemVersionEntry(item)`: four fake items. d1 has it-1 to
 *   it-3, d2 has it-4. Report: d1 (two indicators), d2 (one), no orbiting constructs.
 * - Script steps: `relevanceStep(answer)`, `distinctivenessStep(targetId, answer)`,
 *   `relevanceSteps(...answers)`.
 * - `writePanelConfig(dirs, options)`: temporary config directory. Starts from
 *   the committed files, then overrides the keys the panel reads with TEST ONLY
 *   values (two judges of two vendors by default, a `null` can be passed for any
 *   `content_panel` key). Never writes into `app-config/`.
 * - `PASS_COVERAGE`: a `planCoverage` stub that always returns `{ kind: "pass" }`.
 * - `makePanelHarness(scripts, options)`: builds `ContentPanelDeps` from fakes
 *   (per-judge `RecordingFakeModel`, `MemorySink`, `MemoryPanelPoolPort`,
 *   `MemoryDroppedItemWriter`, `FakeDecisionWriter`, `FakeInterruptSource`) and
 *   returns `{ core, deps, models, builds, sink, pool, dropped, decisions,
 *   interrupts, planCalls, config, ctx(overrides), seed(items?) }`.
 *   `scripts` maps a judge id (`judge_1`, `judge_2`, `judge_3`) to its scripted
 *   steps, in call order: per item (pool order), per judge, relevance first and
 *   then one step per comparison target when the mode is `record`.
 *   Pass `options.pool`, `options.dropped` and `options.decisions` to share the
 *   stores between two harnesses (a retry or a resume).
 *
 * Every config and copy value written here is TEST ONLY.
 */
import YAML from "yaml";

import type { LoadOptions } from "@/lib/config";
import { getJudges } from "@/lib/config";
import {
  readCommittedConfigText,
  type TempDirs,
} from "@/lib/config/__tests__/fixtures";

import {
  step,
  type FakeModelOptions,
  type FakeStep,
} from "../../__tests__/fake-model";
import {
  CONFIG_HASH,
  RUN_ID,
  STAGE_RESULT_ID,
  RecordingFakeModel,
  fakeClock,
} from "../../item-writer/__tests__/helpers";
import {
  SEED_ITEMS,
  itemVersionEntry,
  writerOutput,
  type SeedItem,
} from "../../language-reviewer/__tests__/helpers";
import type { BuiltModel } from "../../models/targets";
import {
  applyCoverageAnswer,
  planCoverage,
  type CoveragePlan,
  type PlanCoverageArgs,
} from "../../pool/coverage";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import {
  createContentPanelCore,
  type ContentPanelDeps,
  type PanelCommitteeRecord,
  type PanelDecisionWriter,
  type PanelInterruptRow,
  type PanelInterruptSource,
  type PanelStageContext,
} from "../panel";
import { MemoryPanelPoolPort } from "../pool-port";

export { CONFIG_HASH, RUN_ID, STAGE_RESULT_ID, SEED_ITEMS, itemVersionEntry };
export type { SeedItem };

// ---------------------------------------------------------------------------
// TEST ONLY option lists and answers
// ---------------------------------------------------------------------------

export const NOT_RELEVANT = "TEST ONLY not relevant";
export const SOMEWHAT = "TEST ONLY somewhat relevant";
export const QUITE = "TEST ONLY quite relevant";
export const HIGHLY = "TEST ONLY highly relevant";
export const UNCERTAIN = "uncertain";

export const RELEVANCE_OPTIONS: readonly string[] = [
  NOT_RELEVANT,
  SOMEWHAT,
  QUITE,
  HIGHLY,
];
export const RELEVANT_OPTIONS: readonly string[] = [QUITE, HIGHLY];
export const DISTINCTIVENESS_OPTIONS: readonly string[] = [
  "TEST ONLY same",
  "TEST ONLY different",
];

/** TEST ONLY `content_panel` values. A key set to `null` stays undecided. */
export interface PanelProcedureValues {
  relevance_options: readonly string[] | null;
  relevant_options: readonly string[] | null;
  uncertain_rule: "count_as_not_relevant" | "exclude_from_denominator" | null;
  distinctiveness_mode: "off" | "record" | null;
  distinctiveness_options: readonly string[] | null;
  i_cvi_threshold: number | null;
  i_cvi_comparison: "gte" | "gt" | null;
  kappa_star_threshold: number | null;
  kappa_star_comparison: "gte" | "gt" | null;
  s_cvi_ave_threshold: number | null;
  max_revision_rounds: number | null;
  min_items_per_dimension: number | null;
}

/**
 * TEST ONLY. Two judges: I-CVI is 1, 0.5 or 0; a single relevant rating fails.
 * The minimum of 1 keeps every dimension covered while one item of d1 drops.
 */
export const DEFAULT_PANEL_PROCEDURE: PanelProcedureValues = {
  relevance_options: RELEVANCE_OPTIONS,
  relevant_options: RELEVANT_OPTIONS,
  uncertain_rule: "count_as_not_relevant",
  distinctiveness_mode: "off",
  distinctiveness_options: null,
  i_cvi_threshold: 0.7,
  i_cvi_comparison: "gte",
  kappa_star_threshold: 0.5,
  kappa_star_comparison: "gt",
  s_cvi_ave_threshold: 0.9,
  max_revision_rounds: 2,
  min_items_per_dimension: 1,
};

/** Vendor keys cycle through these, so the default panel has two distinct vendors. */
const TEST_VENDORS = ["anthropic", "openai"] as const;

export interface PanelConfigOptions {
  procedure?: Partial<PanelProcedureValues>;
  /** Number of judges, default 2. */
  judgeCount?: number;
  /** Vendor of each judge by position; default cycles two vendors. */
  judgeVendors?: readonly string[];
  /** Overrides `copy.content_panel.relevance_question`; `null` leaves it undecided. */
  relevanceQuestion?: string | null;
  distinctivenessQuestion?: string | null;
}

/** Judge ids of a panel of `count` judges: `judge_1`, `judge_2`, ... */
export function judgeIds(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `judge_${i + 1}`);
}

/** Writes the temporary config directory and returns its `LoadOptions`. */
export function writePanelConfig(
  dirs: TempDirs,
  options: PanelConfigOptions = {},
): LoadOptions {
  const values = { ...DEFAULT_PANEL_PROCEDURE, ...options.procedure };
  if (
    values.distinctiveness_mode === "record" &&
    options.procedure?.distinctiveness_options === undefined
  ) {
    values.distinctiveness_options = DISTINCTIVENESS_OPTIONS;
  }
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as Record<
    string,
    Record<string, unknown>
  >;
  const section: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    section[key] =
      value === null ? null : Array.isArray(value) ? [...value] : value;
  }
  Object.assign(procedure.content_panel as Record<string, unknown>, section);

  const model = YAML.parse(readCommittedConfigText("model")) as {
    stages: { content_panel: { judges: unknown[] } };
    structured_output_attempts: unknown;
  };
  const count = options.judgeCount ?? 2;
  model.stages.content_panel.judges = judgeIds(count).map((id, i) => ({
    id,
    vendor: options.judgeVendors?.[i] ?? TEST_VENDORS[i % TEST_VENDORS.length],
    model: `test-only-model-${i + 1}`,
    temperature: 0.5, // TEST ONLY
    max_tokens: 100, // TEST ONLY
    timeout_seconds: 10, // TEST ONLY
  }));
  model.structured_output_attempts = 2; // TEST ONLY

  const copy = YAML.parse(readCommittedConfigText("copy")) as Record<
    string,
    Record<string, unknown>
  >;
  Object.assign(copy.content_panel as Record<string, unknown>, {
    relevance_question:
      options.relevanceQuestion === undefined
        ? "TEST ONLY: how relevant is the item to the indicator?"
        : options.relevanceQuestion,
    distinctiveness_question:
      options.distinctivenessQuestion === undefined
        ? "TEST ONLY: is the item the same as the target?"
        : options.distinctivenessQuestion,
  });
  return { configDir: dirs.writeConfigDir({ procedure, model, copy }) };
}

// ---------------------------------------------------------------------------
// Script steps
// ---------------------------------------------------------------------------

/** One scripted relevance answer (criterion key `relevance`). */
export const relevanceStep = (answer: string): FakeStep =>
  step.tool({ relevance: { answer } });

/** One scripted distinctiveness answer (criterion key `distinctiveness:<targetId>`). */
export const distinctivenessStep = (
  targetId: string,
  answer: string,
): FakeStep => step.tool({ [`distinctiveness:${targetId}`]: { answer } });

export const relevanceSteps = (...answers: string[]): FakeStep[] =>
  answers.map(relevanceStep);

// ---------------------------------------------------------------------------
// Fake ports
// ---------------------------------------------------------------------------

/** Idempotent on (runId, stage, dimensionId, round), like the real writer. */
export class FakeDecisionWriter implements PanelDecisionWriter {
  readonly rows: PanelCommitteeRecord[] = [];
  async writeCommitteeOnce(row: PanelCommitteeRecord): Promise<void> {
    const same = this.rows.some(
      (r) =>
        r.runId === row.runId &&
        r.stage === row.stage &&
        r.dimensionId === row.dimensionId &&
        r.round === row.round,
    );
    if (!same) this.rows.push(row);
  }
}

/** Returns the row set in `answered`, or null. */
export class FakeInterruptSource implements PanelInterruptSource {
  answered: PanelInterruptRow | null = null;
  async latestAnswered(): Promise<PanelInterruptRow | null> {
    return this.answered;
  }
}

/** `planCoverage` stub for property tests: no dimension is ever deficient. */
export const PASS_COVERAGE = (): CoveragePlan => ({ kind: "pass" });

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

export interface PanelHarnessOptions {
  /** Config from `writePanelConfig`. Required. */
  config: LoadOptions;
  modelOptions?: FakeModelOptions;
  pool?: MemoryPanelPoolPort;
  dropped?: MemoryDroppedItemWriter;
  decisions?: FakeDecisionWriter;
  /** Default: item-pool's real `planCoverage`. Every call is recorded in `planCalls`. */
  planCoverage?: (args: PlanCoverageArgs) => CoveragePlan;
  /** Seed `SEED_ITEMS` into the pool (default true). */
  seed?: boolean;
  items?: readonly SeedItem[];
}

export interface PanelHarness {
  readonly core: ReturnType<typeof createContentPanelCore>;
  readonly deps: ContentPanelDeps;
  /** One recording model per judge id. */
  readonly models: Readonly<Record<string, RecordingFakeModel>>;
  /** `buildModel` calls per judge id. */
  readonly builds: Record<string, number>;
  readonly sink: MemorySink;
  readonly pool: MemoryPanelPoolPort;
  readonly dropped: MemoryDroppedItemWriter;
  readonly decisions: FakeDecisionWriter;
  readonly interrupts: FakeInterruptSource;
  /** Arguments of every `planCoverage` call. */
  readonly planCalls: PlanCoverageArgs[];
  readonly config: LoadOptions;
  /** Total `stream` calls over all judge models. */
  totalCalls(): number;
  /** A stage context for the seeded pool; override any field. */
  ctx(overrides?: Partial<PanelStageContext>): PanelStageContext;
  /** Appends the item_version entries of `items` (default `SEED_ITEMS`). */
  seed(items?: readonly SeedItem[]): Promise<void>;
}

export async function makePanelHarness(
  scripts: Readonly<Record<string, readonly FakeStep[]>>,
  options: PanelHarnessOptions,
): Promise<PanelHarness> {
  const config = options.config;
  const models: Record<string, RecordingFakeModel> = {};
  for (const [id, steps] of Object.entries(scripts)) {
    models[id] = new RecordingFakeModel(steps, options.modelOptions);
  }
  const builds: Record<string, number> = {};
  const sink = new MemorySink();
  const pool = options.pool ?? new MemoryPanelPoolPort();
  const dropped = options.dropped ?? new MemoryDroppedItemWriter();
  const decisions = options.decisions ?? new FakeDecisionWriter();
  const interrupts = new FakeInterruptSource();
  const planCalls: PlanCoverageArgs[] = [];
  const plan = options.planCoverage ?? planCoverage;
  const items = options.items ?? SEED_ITEMS;

  const seed = async (list: readonly SeedItem[] = items): Promise<void> => {
    await pool.memoryStore.append(
      RUN_ID,
      STAGE_RESULT_ID,
      list.map(itemVersionEntry),
    );
  };
  if (options.seed !== false) await seed();

  const deps: ContentPanelDeps = {
    getJudges: (c) => getJudges(c),
    buildModel: (judgeId) => {
      const model = models[judgeId];
      if (model === undefined) {
        throw new Error(`panel-fixtures: no script for judge ${judgeId}`);
      }
      builds[judgeId] = (builds[judgeId] ?? 0) + 1;
      const index = Number(judgeId.replace("judge_", "")) - 1;
      const built: BuiltModel = {
        model,
        target: { kind: "judge", id: judgeId, index },
        vendor: index % 2 === 0 ? "anthropic" : "openai",
        modelId: `test-only-model-${index + 1}`,
        settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
      };
      return built;
    },
    loadPrompt: (stage, cfg) =>
      loadPrompt(stage, cfg === undefined ? undefined : { config: cfg }),
    sink,
    pool,
    dropped,
    decisions,
    interrupts,
    planCoverage: (args) => {
      planCalls.push(args);
      return plan(args);
    },
    applyCoverageAnswer,
    clock: fakeClock(),
    configHash: () => CONFIG_HASH,
    config,
  };

  const ctx = (
    overrides: Partial<PanelStageContext> = {},
  ): PanelStageContext => {
    const { changedItemIds: _changed, ...writer } = writerOutput([], items);
    return {
      runId: RUN_ID,
      stageResultId: STAGE_RESULT_ID,
      creatorRole: "scientist",
      input: {
        ...writer,
        reviewedItemIds: [],
        droppedItemIds: [],
        metrics: {
          decisions: 0,
          reused: 0,
          uncertain: 0,
          quotes: 0,
          skippedAfterDrop: 0,
        },
      },
      resumeState: { loopRound: 0 },
      ...overrides,
    };
  };

  return {
    core: createContentPanelCore(deps),
    deps,
    models,
    builds,
    sink,
    pool,
    dropped,
    decisions,
    interrupts,
    planCalls,
    config,
    totalCalls: () =>
      Object.values(models).reduce((sum, m) => sum + m.streamCount, 0),
    ctx,
    seed,
  };
}
