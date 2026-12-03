/**
 * Shared TEST ONLY fixtures for the Item_Writer tests (item-pool task 6.6).
 * Fake_Model scripts, temporary configs, in-memory stores and a fake clock.
 * Nothing here reads or writes a committed file in `app-config/`.
 */
import YAML from "yaml";
import { z } from "zod";

import type { Message, StreamOptions } from "@strands-agents/sdk";

import {
  readCommittedConfigText,
  type TempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { LoadOptions } from "@/lib/config";

import {
  FakeModel,
  step,
  type FakeModelOptions,
  type FakeStep,
} from "../../__tests__/fake-model";
import type { Clock } from "../../decision/decide";
import {
  literatureReportSchema,
  type LiteratureReport,
} from "../../literature/schemas";
import type { BuiltModel } from "../../models/targets";
import { MemoryDroppedItemWriter } from "../../pool/dropped-writer";
import { MemoryPoolStore } from "../../pool/pool-store";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import { createItemWriter, type ItemWriterDeps } from "../item-writer";

export const RUN_ID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY
export const STAGE_RESULT_ID = "00000000-0000-4000-8000-000000000002"; // TEST ONLY
export const CONFIG_HASH = "test-only-config-hash"; // TEST ONLY
export const ATTEMPTS = 2; // TEST ONLY structured_output_attempts

/** TEST ONLY procedure values. */
export interface TestProcedure {
  target: number | null;
  multiplier: number | null;
  rounding: "ceil" | "floor" | "round" | null;
  maxPoolSize: number | null;
  responseFormat: unknown;
}

/** TEST ONLY: target 2, multiplier 2, ceil gives a pool target of 4 per dimension. */
export const DEFAULT_PROCEDURE: TestProcedure = {
  target: 2,
  multiplier: 2,
  rounding: "ceil",
  maxPoolSize: 100,
  responseFormat: {
    min_option: 1,
    max_option: 3,
    options: [
      { value: 1, label: "TEST ONLY label one" },
      { value: 2, label: "TEST ONLY label two" },
      { value: 3, label: "TEST ONLY label three" },
    ],
  },
};

/**
 * Writes a temporary config directory: the committed files parsed, then the
 * keys this stage reads overridden with TEST ONLY values.
 */
export function writeTestConfig(
  dirs: TempDirs,
  procedure: Partial<TestProcedure> = {},
): LoadOptions {
  const p = { ...DEFAULT_PROCEDURE, ...procedure };
  const proc = YAML.parse(readCommittedConfigText("procedure")) as Record<
    string,
    Record<string, unknown>
  >;
  Object.assign(proc.item_generation as Record<string, unknown>, {
    target_items_per_dimension: p.target,
    pool_multiplier: p.multiplier,
    pool_rounding: p.rounding,
    max_pool_size: p.maxPoolSize,
    response_format: p.responseFormat,
  });
  (proc.content_panel as Record<string, unknown>).min_items_per_dimension = 2; // TEST ONLY
  const model = YAML.parse(readCommittedConfigText("model")) as Record<
    string,
    unknown
  >;
  model.structured_output_attempts = ATTEMPTS;
  const dir = dirs.writeConfigDir({ procedure: proc, model });
  return { configDir: dir };
}

/** Obviously fake report: d1 has two indicators, d2 has one. */
export function testReport(): LiteratureReport {
  const statement = (text: string) => ({
    text,
    citations: [],
    modelKnowledge: true,
    emptySearchBasis: [],
  });
  return literatureReportSchema.parse({
    brief: {
      requestText: "TEST ONLY request",
      creatorRole: "scientist",
      constructName: "TEST ONLY construct",
      checklist: {
        construct_definition: "TEST ONLY definition",
        target_population: "TEST ONLY population",
        intended_dimensions: "TEST ONLY dimensions",
        time_frame: "TEST ONLY time frame",
        context_of_use: "TEST ONLY context",
      },
      clinical: {
        classification: "non_clinical",
        gateChoice: null,
        constructSource: "request",
      },
      interviewTurns: 1,
    },
    framework: {
      definition: statement("TEST ONLY framework definition"),
      dimensions: [
        {
          id: "d1",
          name: "TEST ONLY dimension one",
          definition: statement("TEST ONLY dimension one definition"),
          indicators: [
            { id: "d1.i1", description: statement("TEST ONLY indicator 1.1") },
            { id: "d1.i2", description: statement("TEST ONLY indicator 1.2") },
          ],
        },
        {
          id: "d2",
          name: "TEST ONLY dimension two",
          definition: statement("TEST ONLY dimension two definition"),
          indicators: [
            { id: "d2.i1", description: statement("TEST ONLY indicator 2.1") },
          ],
        },
      ],
    },
    existingScales: [],
    existingScaleGate: { asked: false, choice: null, interruptId: null },
    orbitingConstructs: [],
    theoryChoices: [],
    works: [],
  });
}

/** A Fake_Model that also records the messages of every call. */
export class RecordingFakeModel extends FakeModel {
  readonly messages: Message[][] = [];

  constructor(steps: readonly FakeStep[], options: FakeModelOptions = {}) {
    super(steps, options);
  }

  override stream(messages: Message[], options?: StreamOptions) {
    this.messages.push(messages);
    return super.stream(messages, options);
  }

  /** User text of the first message of call `n` (0-based). */
  userText(n: number): string {
    const first = this.messages[n]?.[0];
    if (first === undefined) throw new Error(`no call ${n}`);
    return (first.content as unknown as { text?: string }[])
      .map((b) => b.text ?? "")
      .join("");
  }
}

export function genItems(...texts: string[]): FakeStep {
  return step.tool({
    items: texts.map((text) => ({
      text,
      feature: "behaviour",
      context: "global",
    })),
  });
}

export function reviseStep(text: string): FakeStep {
  return step.tool({ text, feature: "feeling", context: "specific" });
}

export function fakeClock(): Clock {
  let t = 0;
  return {
    now: () => (t += 1),
    isoNow: () => "2026-01-01T00:00:00.000Z", // TEST ONLY
  };
}

export interface Harness {
  readonly model: RecordingFakeModel;
  readonly sink: MemorySink;
  readonly pool: MemoryPoolStore;
  readonly dropped: MemoryDroppedItemWriter;
  readonly deps: ItemWriterDeps;
  readonly builds: { count: number };
  writer: ReturnType<typeof createItemWriter>;
}

export function makeHarness(
  steps: readonly FakeStep[],
  config: LoadOptions,
  options: FakeModelOptions = {},
  shared?: { pool?: MemoryPoolStore; dropped?: MemoryDroppedItemWriter },
): Harness {
  const model = new RecordingFakeModel(steps, options);
  const sink = new MemorySink();
  const pool = shared?.pool ?? new MemoryPoolStore();
  const dropped = shared?.dropped ?? new MemoryDroppedItemWriter();
  const builds = { count: 0 };
  const built: BuiltModel = {
    model,
    target: { kind: "stage", stage: "item_writer" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  const deps: ItemWriterDeps = {
    buildModel: () => {
      builds.count += 1;
      return built;
    },
    loadPrompt: (stage, cfg) =>
      loadPrompt(stage, cfg === undefined ? undefined : { config: cfg }),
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
    deps,
    builds,
    writer: createItemWriter(deps),
  };
}

/** Texts of the adaptive_items block of call `n`. */
export function adaptiveTexts(model: RecordingFakeModel, n: number): string[] {
  const m = /<adaptive_items>\n([\s\S]*?)\n<\/adaptive_items>/.exec(
    model.userText(n),
  );
  if (m?.[1] === undefined) throw new Error(`no adaptive block in call ${n}`);
  const parsed = z
    .array(z.strictObject({ itemId: z.string(), text: z.string() }))
    .parse(JSON.parse(m[1]));
  return parsed.map((i) => i.text);
}

export function args(
  report: LiteratureReport,
  round = 0,
): {
  runId: string;
  stageResultId: string;
  round: number;
  report: LiteratureReport;
  creatorRole: "scientist";
} {
  return {
    runId: RUN_ID,
    stageResultId: STAGE_RESULT_ID,
    round,
    report,
    creatorRole: "scientist",
  };
}
