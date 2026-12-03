/**
 * Shared TEST ONLY fixtures for the Language_Reviewer tests (item-pool task 9.4).
 * Scripted Fake_Model, temporary configs, in-memory stores and a fake clock.
 * Nothing here reads or writes a committed file in `app-config/`.
 */
import YAML from "yaml";

import type { LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  type TempDirs,
} from "@/lib/config/__tests__/fixtures";

import { step, type FakeModelOptions, type FakeStep } from "../../__tests__/fake-model";
import {
  ATTEMPTS,
  CONFIG_HASH,
  RUN_ID,
  STAGE_RESULT_ID,
  RecordingFakeModel,
  fakeClock,
  testReport,
} from "../../item-writer/__tests__/helpers";
import type { ItemWriterOutput } from "../../item-writer/schemas";
import type { BuiltModel } from "../../models/targets";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { MemoryPoolStore } from "../../pool/pool-store";
import type { ItemVersion, NewPoolEntry } from "../../pool/schemas";
import { itemVersionSubject } from "../../pool/subjects";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import {
  createLanguageReviewer,
  type LanguageReviewerDeps,
} from "../reviewer";

export { CONFIG_HASH, RUN_ID, STAGE_RESULT_ID, ATTEMPTS };

/** TEST ONLY active set: three item-level keys (`negation` covers two flags, only one is active here). */
export const ITEM_ACTIVE = ["double_barreled", "negation_multiple", "direction"];
/** Decision keys of `ITEM_ACTIVE`, in call order. */
export const ITEM_KEYS = ["double_barreled", "negation", "direction"] as const;
/** TEST ONLY active set with a dimension-level and a scale-level key. */
export const WIDE_ACTIVE = ["double_barreled", "surface_redundancy", "direction_mixed"];

export interface ReviewConfigOptions {
  active?: readonly string[] | null;
  rule?: "keep_flagged" | "drop" | null;
  maxConcurrent?: number | null;
}

/** Temporary config: committed files parsed, then the keys this stage reads overridden with TEST ONLY values. */
export function writeReviewConfig(
  dirs: TempDirs,
  options: ReviewConfigOptions = {},
): LoadOptions {
  const active = options.active === undefined ? ITEM_ACTIVE : options.active;
  const rule = options.rule === undefined ? "keep_flagged" : options.rule;
  const maxConcurrent =
    options.maxConcurrent === undefined ? 1 : options.maxConcurrent;
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as Record<
    string,
    Record<string, unknown>
  >;
  Object.assign(procedure.language_review as Record<string, unknown>, {
    active_flags: active === null ? null : [...active],
    uncertain_defect_rule: rule,
  });
  const runtime = YAML.parse(readCommittedConfigText("runtime")) as Record<
    string,
    Record<string, unknown>
  >;
  (runtime.decisions as Record<string, unknown>).max_concurrent = maxConcurrent;
  const model = YAML.parse(readCommittedConfigText("model")) as Record<
    string,
    unknown
  >;
  model.structured_output_attempts = ATTEMPTS;
  return { configDir: dirs.writeConfigDir({ procedure, runtime, model }) };
}

export interface SeedItem {
  readonly id: string; // "it-1"
  readonly dimensionId: string;
  readonly indicatorId: string;
  readonly text: string;
}

/** TEST ONLY items: d1 has it-1 to it-3, d2 has it-4. */
export const SEED_ITEMS: readonly SeedItem[] = [
  { id: "it-1", dimensionId: "d1", indicatorId: "d1.i1", text: "TEST ONLY item 1" },
  { id: "it-2", dimensionId: "d1", indicatorId: "d1.i1", text: "TEST ONLY item 2" },
  { id: "it-3", dimensionId: "d1", indicatorId: "d1.i2", text: "TEST ONLY item 3" },
  { id: "it-4", dimensionId: "d2", indicatorId: "d2.i1", text: "TEST ONLY item 4" },
];

export function itemVersionEntry(item: SeedItem): NewPoolEntry {
  const payload: ItemVersion = {
    itemId: item.id,
    version: 1,
    text: item.text,
    dimensionId: item.dimensionId,
    indicatorId: item.indicatorId,
    direction: "aligned",
    feature: "behaviour",
    context: "global",
    origin: "ai_initial",
    round: 0,
    basedOnVersion: null,
  };
  return { kind: "item_version", subject: itemVersionSubject(payload), payload };
}

/** The Item_Writer output that feeds the reviewer; `changed` is the Review_Set. */
export function writerOutput(
  changed: readonly string[],
  items: readonly SeedItem[] = SEED_ITEMS,
): ItemWriterOutput {
  return {
    report: testReport(),
    responseFormat: {
      min_option: 1,
      max_option: 3,
      options: [
        { value: 1, label: "TEST ONLY label one" },
        { value: 2, label: "TEST ONLY label two" },
        { value: 3, label: "TEST ONLY label three" },
      ],
    },
    plan: {
      dimensions: [
        {
          dimensionId: "d1",
          poolTarget: 4,
          indicators: [
            { indicatorId: "d1.i1", count: 2 },
            { indicatorId: "d1.i2", count: 2 },
          ],
        },
        {
          dimensionId: "d2",
          poolTarget: 2,
          indicators: [{ indicatorId: "d2.i1", count: 2 }],
        },
      ],
      total: 6,
    },
    round: 0,
    activeItemIds: items.map((i) => i.id),
    changedItemIds: [...changed],
  };
}

/** Script steps. Boolean answers are the strings "true" and "false". */
export const script = {
  answer: (key: string, answer: string): FakeStep =>
    step.tool({ [key]: { answer } }),
  bool: (key: string, value: boolean): FakeStep =>
    step.tool({ [key]: { answer: value ? "true" : "false" } }),
  quote: (quote: string): FakeStep => step.tool({ quote }),
};

export interface ReviewHarness {
  readonly model: RecordingFakeModel;
  readonly sink: MemorySink;
  readonly pool: MemoryPoolStore;
  readonly dropped: MemoryDroppedItemWriter;
  readonly builds: { count: number };
  readonly deps: LanguageReviewerDeps;
  readonly reviewer: ReturnType<typeof createLanguageReviewer>;
}

export async function makeReviewHarness(
  steps: readonly FakeStep[],
  config: LoadOptions,
  options: {
    modelOptions?: FakeModelOptions;
    pool?: MemoryPoolStore;
    dropped?: MemoryDroppedItemWriter;
    items?: readonly SeedItem[];
    seed?: boolean;
    loadPrompt?: LanguageReviewerDeps["loadPrompt"];
  } = {},
): Promise<ReviewHarness> {
  const model = new RecordingFakeModel(steps, options.modelOptions);
  const sink = new MemorySink();
  const pool = options.pool ?? new MemoryPoolStore();
  const dropped = options.dropped ?? new MemoryDroppedItemWriter();
  if (options.seed !== false) {
    await pool.append(
      RUN_ID,
      STAGE_RESULT_ID,
      (options.items ?? SEED_ITEMS).map(itemVersionEntry),
    );
  }
  const builds = { count: 0 };
  const built: BuiltModel = {
    model,
    target: { kind: "stage", stage: "language_reviewer" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  const deps: LanguageReviewerDeps = {
    buildModel: () => {
      builds.count += 1;
      return built;
    },
    loadPrompt:
      options.loadPrompt ??
      ((stage, cfg) =>
        loadPrompt(stage, cfg === undefined ? undefined : { config: cfg })),
    sink,
    pool,
    dropped,
    clock: fakeClock(),
    configHash: () => CONFIG_HASH,
    config,
  };
  return {
    model,
    sink,
    pool,
    dropped,
    builds,
    deps,
    reviewer: createLanguageReviewer(deps),
  };
}

export function runArgs(changed: readonly string[], round = 0) {
  return {
    runId: RUN_ID,
    stageResultId: STAGE_RESULT_ID,
    round,
    input: writerOutput(changed),
  };
}
