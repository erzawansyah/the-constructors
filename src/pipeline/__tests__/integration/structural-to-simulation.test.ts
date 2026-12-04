/**
 * Chain test: structural_screening -> simulation -> reporter stub
 * (structural-and-rehearsal task 19.1; FR-STRUCT-27, FR-STRUCT-28, FR-SIM-04, FR-SIM-21).
 *
 * All fakes. The real orchestrator runs with in-memory `StageRunners` (the harness of
 * orchestrator-loops.property.test.ts and content-panel-loop.test.ts); the two real
 * stage adapters run on fake embeddings, a fake R client, a Fake_Model, the in-memory
 * pool and the in-memory Sim store. The file name has no `.integration.` part: it
 * needs no running stack and runs under the default `npm test`.
 *
 * Every config value is TEST ONLY and lives in a temporary config directory; no
 * committed `app-config/` file is touched. Fit values are TEST ONLY and never
 * compared with a cut-off.
 */
import type {
  Message,
  ModelStreamEvent,
  StreamOptions,
} from "@strands-agents/sdk";
import { z } from "zod";
import YAML from "yaml";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { FakeModel, step } from "@/agents/__tests__/fake-model";
import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import { resetRejectedPairsForTests } from "@/agents/decision/rejected-pairs";
import {
  CONFIG_HASH,
  RUN_ID,
  STAGE_RESULT_ID,
  testReport,
} from "@/agents/item-writer/__tests__/helpers";
import {
  SEED_ITEMS,
  itemVersionEntry,
  type SeedItem,
} from "@/agents/language-reviewer/__tests__/helpers";
import type { BuiltModel } from "@/agents/models/targets";
import { applyCoverageAnswer, planCoverage } from "@/agents/pool/coverage";
import { MemoryDroppedItemWriter } from "@/agents/pool/dropped-writer";
import { loadPrompt } from "@/agents/prompt-registry/registry";
import type { SimPoolPort } from "@/agents/simulation/pool-port";
import type { SimulationDeps } from "@/agents/simulation/rehearsal";
import { simulationOutputSchema } from "@/agents/simulation/schemas";
import { MemorySimStore } from "@/agents/simulation/sim-store";
import { MemoryStructuralPoolPort } from "@/agents/structural/pool-port";
import type { StructuralDeps } from "@/agents/structural/screening";
import { MemorySink } from "@/agents/trace/sink";
import type { LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { EmbeddingClient } from "@/lib/embeddings/client";
import type { RClient } from "@/lib/r-service/client";
import { RServiceError } from "@/lib/r-service/errors";
import type {
  CfaRequest,
  CfaResponse,
  EgaRequest,
  EgaResponse,
} from "@/lib/r-service/schemas";

import {
  runClaimedRun,
  type ClaimedRun,
  type EndAttemptParams,
  type FinishRunParams,
  type StageRunners,
} from "../../orchestrator";
import type {
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../../outcomes";
import { STAGE_REGISTRY, type StageName } from "../../registry";
import { initialResumeState } from "../../resume-state";
import { createSimulationStage } from "../../stages/simulation";
import { stubReporterVariant } from "../../stages/test-variants";
import { createStructuralScreeningStage } from "../../stages/structural_screening";

// ----------------------------------------------------------------- registry

const originals = { ...STAGE_REGISTRY };
const registry = STAGE_REGISTRY as unknown as Record<
  StageName,
  StageImplementation
>;
afterAll(() => {
  Object.assign(registry, originals);
});

// ------------------------------------------------------------------- config

type Doc = Record<string, Record<string, unknown>>;

const SEED = 7; // TEST ONLY
const WTO = 0.31; // TEST ONLY
const STABILITY = 0.62; // TEST ONLY

const SIM_DEFAULTS: Record<string, unknown> = {
  enabled: true,
  persona_multiplier: 2,
  persona_rounding: "ceil",
  latent_trait_distribution: "normal",
  latent_trait_mean: 0,
  latent_trait_sd: 1,
  latent_factor_correlation: 0.3,
  sampling_seed: SEED,
  uncertain_handling: "disabled",
  band_cut_low: -0.5,
  band_cut_high: 0.5,
  rehearsal_pass_rule: "converged", // the only value the schema accepts today
};

const temp = useTempDirs();

function makeConfig(o: { simEnabled: boolean; minItems: number }): LoadOptions {
  const read = (f: "procedure" | "model" | "copy" | "runtime") =>
    YAML.parse(readCommittedConfigText(f)) as Doc;
  const procedure = read("procedure");
  const model = read("model");
  const copy = read("copy");
  const runtime = read("runtime");

  Object.assign(procedure.structural_screening as object, {
    wto_threshold: WTO,
    stability_threshold: STABILITY,
  });
  (procedure.item_generation as Record<string, unknown>)[
    "target_items_per_dimension"
  ] = 2; // TEST ONLY
  (procedure.content_panel as Record<string, unknown>)[
    "min_items_per_dimension"
  ] = o.minItems; // TEST ONLY
  (procedure.content_panel as Record<string, unknown>)["max_revision_rounds"] =
    1; // TEST ONLY
  Object.assign(procedure.rewrite as object, {
    max_rounds_scientist: 2, // TEST ONLY
    max_rounds_business: 2, // TEST ONLY
  });
  Object.assign(procedure.simulation as object, SIM_DEFAULTS, {
    enabled: o.simEnabled,
  });

  Object.assign(copy.simulation as object, {
    band_low: "TEST ONLY low band",
    band_mid: "TEST ONLY mid band",
    band_high: "TEST ONLY high band",
  });
  (copy.labels as Record<string, unknown>)["simulation"] =
    "TEST ONLY simulation label";

  (model as unknown as Record<string, unknown>)["structured_output_attempts"] =
    2; // TEST ONLY

  Object.assign(runtime.stages as object, {
    max_attempts: 3,
    attempt_timeout_seconds: 60,
    literature_attempt_timeout_seconds: 60,
    item_writer_attempt_timeout_seconds: 60,
    language_reviewer_attempt_timeout_seconds: 60,
    content_panel_attempt_timeout_seconds: 60,
    structural_screening_attempt_timeout_seconds: 60,
    simulation_attempt_timeout_seconds: 60,
  }); // TEST ONLY
  (runtime.r_service as Record<string, unknown>)["request_timeout_seconds"] = 5; // TEST ONLY

  return {
    configDir: temp.writeConfigDir({ procedure, model, copy, runtime }),
  };
}

// ------------------------------------------------------------------- fakes

const OPTIONS = [
  { value: 1, label: "TEST ONLY one" },
  { value: 2, label: "TEST ONLY two" },
];
const LABELS = OPTIONS.map((o) => o.label);

class FakeEmbeddings implements EmbeddingClient {
  readonly calls: string[][] = [];
  async embedTexts(texts: readonly string[]) {
    this.calls.push([...texts]);
    return {
      vectors: texts.map((_, i) => [7.5 + i, i]),
      provider: "test-only-provider",
      model: "test-only-embedding-model",
      dimensions: 2,
      batchCount: 1,
      latencyMs: 1,
      tokenUsage: { inputTokens: texts.length },
    };
  }
}

function okEga(
  ids: readonly string[],
  removed: readonly string[] = [],
): EgaResponse {
  const kept = ids.filter((id) => !removed.includes(id));
  return {
    status: "success",
    uva: {
      removed_items: [...removed],
      removed_wto_scores: Object.fromEntries(
        removed.map((id) => [
          id,
          { redundant_with: kept[0] as string, wto: 0.5 },
        ]),
      ),
      reason: "TEST ONLY",
      last_pass_discarded: false,
    },
    bootega: {
      removed_items: [],
      removed_stability_scores: {},
      reason: "TEST ONLY",
      stability_per_item: Object.fromEntries(
        kept.map((id, i) => [id, 0.9 - i * 0.01]),
      ),
    },
    retained_items: kept,
    nmi: { initial: 0.5, final: 0.7 },
  };
}

function cfaOk(request: CfaRequest): CfaResponse {
  const loadings: Record<string, Record<string, number>> = {};
  for (const factor of request.model_specification.factors) {
    loadings[factor.name] = Object.fromEntries(
      factor.items.map((id) => [id, 0.7]),
    );
  }
  return {
    status: "success",
    fit_variant: "scaled_robust",
    fit_indices: {
      chisq: 1,
      df: 2,
      pvalue: 0.5,
      cfi: 0.1, // TEST ONLY, deliberately poor: nothing may act on it
      tli: 0.1,
      rmsea: 0.9,
      rmsea_ci_lower: 0.8,
      rmsea_ci_upper: 1,
      srmr: 0.9,
    },
    loadings,
    factor_correlations: { d1_d2: 0.25 },
    warnings: [],
  };
}

class FakeR {
  readonly egaCalls: EgaRequest[] = [];
  readonly cfaCalls: CfaRequest[] = [];
  constructor(
    private readonly egaHandler: (r: EgaRequest) => EgaResponse = (r) =>
      okEga(r.item_ids),
    private readonly cfaHandler: (r: CfaRequest) => CfaResponse | Error = cfaOk,
  ) {}
  readonly client = {
    health: async () => {
      throw new Error("TEST ONLY: health must not be called");
    },
    ega: async (r: EgaRequest) => {
      this.egaCalls.push(r);
      return this.egaHandler(r);
    },
    cfa: async (r: CfaRequest) => {
      this.cfaCalls.push(r);
      const out = this.cfaHandler(r);
      if (out instanceof Error) throw out;
      return out;
    },
  } as unknown as RClient;
}

function requestText(messages: Message[]): string {
  const parts: string[] = [];
  for (const message of messages) {
    for (const block of message.content as readonly unknown[]) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string") parts.push(text);
    }
  }
  return parts.join("\n");
}

/** Answers every persona request by position, from the labels. */
class PersonaModel extends FakeModel {
  calls = 0;
  constructor() {
    super([step.text("TEST ONLY unused")]);
  }
  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    this.calls += 1;
    const keys = [...requestText(messages).matchAll(/"key": "(q\d+)"/g)].map(
      (m) => m[1] as string,
    );
    const answers = Object.fromEntries(
      keys.map((k, i) => [k, LABELS[i % LABELS.length] as string]),
    );
    yield* new FakeModel([step.tool({ answers })]).stream(messages, options);
  }
}

class SpyStore extends MemorySimStore {
  /** Every store call, by method name. */
  readonly calls: string[] = [];
  readonly rehearsalInserts: { round: number; results: unknown }[] = [];
  override async listPersonas(runId: string) {
    this.calls.push("listPersonas");
    return super.listPersonas(runId);
  }
  override async insertPersona(
    runId: string,
    p: { index: number; seed: number; latentParams: unknown },
  ) {
    this.calls.push("insertPersona");
    return super.insertPersona(runId, p);
  }
  override async listResponses(runId: string) {
    this.calls.push("listResponses");
    return super.listResponses(runId);
  }
  override async insertResponse(
    runId: string,
    personaId: string,
    answers: Record<string, number>,
    dimensionScores: Record<string, number>,
  ) {
    this.calls.push("insertResponse");
    return super.insertResponse(runId, personaId, answers, dimensionScores);
  }
  override async findRehearsal(runId: string, round: number) {
    this.calls.push("findRehearsal");
    return super.findRehearsal(runId, round);
  }
  override async insertRehearsal(
    runId: string,
    row: {
      round: number;
      labelText: string;
      configHash: string;
      results: unknown;
    },
  ) {
    this.calls.push("insertRehearsal");
    this.rehearsalInserts.push({ round: row.round, results: row.results });
    return super.insertRehearsal(runId, row);
  }
}

// ------------------------------------------------------------------ harness

interface Recorded {
  ends: EndAttemptParams[];
  finish: FinishRunParams[];
}

/** The in-memory StageRunners of the other orchestrator tests. */
function makeRunners(rec: Recorded): StageRunners {
  let n = 0;
  return {
    async startAttempt() {
      // A UUID: the stage passes it on as stageResultId, which Trace_Records validate.
      n += 1;
      return {
        result: "applied",
        attemptId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      };
    },
    async endAttempt(p) {
      rec.ends.push(p);
      return "applied";
    },
    async openInterrupt() {
      return "applied";
    },
    async abandonRun() {
      return "applied";
    },
    async finishRun(p) {
      rec.finish.push(p);
      return "applied";
    },
    async appendConfigSnapshot() {
      return "applied";
    },
    async heartbeat() {
      return "applied";
    },
    async readCancelRequested() {
      return false;
    },
  };
}

interface Options {
  simEnabled: boolean;
  minItems?: number;
  role?: "scientist" | "business";
  items?: readonly SeedItem[];
  r?: FakeR;
  /** Appended to the pool when item_writer runs for the second time. */
  secondRoundItems?: readonly SeedItem[];
}

const D1_EXTRA: SeedItem = {
  id: "it-5",
  dimensionId: "d1",
  indicatorId: "d1.i2",
  text: "TEST ONLY item 5",
};
const D2_EXTRA: SeedItem = {
  id: "it-5",
  dimensionId: "d2",
  indicatorId: "d2.i1",
  text: "TEST ONLY item 5",
};

async function chain(o: Options) {
  resetRejectedPairsForTests();
  const config = makeConfig({
    simEnabled: o.simEnabled,
    minItems: o.minItems ?? 1,
  });
  const items = o.items ?? SEED_ITEMS;
  const report = testReport();

  const pool = new MemoryStructuralPoolPort();
  await pool.memoryStore.append(
    RUN_ID,
    STAGE_RESULT_ID,
    items.map(itemVersionEntry),
  );
  const r = o.r ?? new FakeR();
  const embeddings = new FakeEmbeddings();
  const model = new PersonaModel();
  const store = new SpyStore();
  const sink = new MemorySink();

  const structuralDeps: StructuralDeps = {
    pool,
    dropped: new MemoryDroppedItemWriter(),
    decisions: { async writeCommitteeOnce() {} },
    interrupts: { latestAnswered: async () => null },
    embeddings,
    rClient: r.client,
    planCoverage,
    applyCoverageAnswer,
    configHash: () => CONFIG_HASH,
    config,
  };

  // Read-only pool port for the simulation, over the same in-memory pool.
  const simPool: SimPoolPort = {
    async read(runId, selectedIds, rep) {
      const view = await pool.read(runId);
      const chosen = selectedIds.map((id) => {
        const found = view.items.find((i) => i.itemId === id);
        if (found === undefined)
          throw new Error(`TEST ONLY: unknown item ${id}`);
        return {
          itemId: found.itemId,
          text: found.text,
          dimensionId: found.dimensionId,
        };
      });
      return {
        items: chosen,
        frameworkDimensionIds: rep.framework.dimensions.map((d) => d.id),
      };
    },
  };
  const built: BuiltModel = {
    model,
    target: { kind: "stage", stage: "persona_simulator" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  const simDeps: SimulationDeps = {
    buildModel: () => built,
    loadPrompt: (stage, cfg) =>
      loadPrompt(stage, cfg === undefined ? {} : { config: cfg }),
    sink,
    store,
    pool: simPool,
    rClient: r.client,
    configHash: () => CONFIG_HASH,
    config,
  };

  const panelOutput = contentPanelOutputSchema.parse({
    report,
    responseFormat: { min_option: 1, max_option: 2, options: OPTIONS },
    round: 0,
    activeItemIds: items.map((i) => i.id),
    droppedItemIds: [],
    panel: [{ judgeId: "judge_1", vendor: "test-only", modelId: "test-only" }],
    uncertainRule: "count_as_not_relevant",
    attainableICviValues: [],
    revisionRoundsUsed: 0,
    sCviAve: null,
    sCviMeetsThreshold: null,
    items: [],
    copyKeys: {
      label: "labels.llm_content_screening",
      statement: "statements.llm_judges",
    },
  });

  const seen = {
    writerRuns: 0,
    ega0AfterRound0: null as unknown,
    structural: [] as StageOutcome[],
    simulation: [] as StageOutcome[],
    reporterInputs: [] as unknown[],
  };

  const scripted = (
    name: StageName,
    run: (ctx: StageContext) => Promise<StageOutcome>,
  ): StageImplementation => ({
    name,
    inputSchema: z.unknown(),
    outputSchema: z.unknown(),
    modelKey: null,
    isStub: true,
    run,
  });
  const record = (
    impl: StageImplementation,
    into: StageOutcome[],
  ): StageImplementation => ({
    ...impl,
    async run(ctx) {
      const outcome = await impl.run(ctx);
      into.push(outcome);
      return outcome;
    },
  });

  registry.item_writer = scripted("item_writer", async () => {
    seen.writerRuns += 1;
    if (seen.writerRuns === 2) {
      // The scripted rewrite: snapshot ega#r0, then add the items the gate wanted.
      const entries = (await pool.memoryStore.load(RUN_ID)).entries;
      seen.ega0AfterRound0 = structuredClone(
        entries.find(
          (e) => e.kind === "structural_result" && e.subject === "ega#r0",
        )?.payload,
      );
      await pool.memoryStore.append(
        RUN_ID,
        STAGE_RESULT_ID,
        (o.secondRoundItems ?? []).map(itemVersionEntry),
      );
    }
    return { kind: "completed", output: {} };
  });
  registry.language_reviewer = scripted("language_reviewer", async () => ({
    kind: "completed",
    output: {},
  }));
  registry.content_panel = scripted("content_panel", async () => ({
    kind: "completed",
    output: panelOutput,
  }));
  registry.structural_screening = record(
    createStructuralScreeningStage(() => structuralDeps),
    seen.structural,
  );
  registry.simulation = record(
    createSimulationStage(() => simDeps),
    seen.simulation,
  );
  // The reporter is real since report-and-review 7.3; the chain runs its test variant.
  const realReporter = stubReporterVariant();
  registry.reporter = {
    ...realReporter,
    async run(ctx) {
      seen.reporterInputs.push(ctx.input);
      return realReporter.run(ctx);
    },
  };

  const rec: Recorded = { ends: [], finish: [] };
  const start = {
    ...initialResumeState("TEST ONLY", o.role ?? "scientist"),
    nextStage: "item_writer" as const,
    stageInput: {},
    itemWriterInput: {}, // non-null so a loop_back can return here
  };
  const run: ClaimedRun = {
    runId: RUN_ID,
    creatorRole: o.role ?? "scientist",
    resumeState: start,
    pendingInterrupt: null,
    attemptHistory: [],
    recordedValues: [],
    claimHashes: null,
    configOptions: config,
  };
  await runClaimedRun(run, makeRunners(rec), new AbortController().signal);

  const entriesOf = async (kind: string) =>
    (await pool.memoryStore.load(RUN_ID)).entries.filter(
      (e) => e.kind === kind,
    );

  return { rec, seen, r, embeddings, model, store, sink, entriesOf };
}

function completedOutput(outcome: StageOutcome | undefined): unknown {
  if (outcome === undefined || outcome.kind !== "completed") {
    throw new Error(`expected a completed outcome, got ${outcome?.kind}`);
  }
  return outcome.output;
}

// -------------------------------------------------------------------- tests

describe("structural_screening -> simulation -> reporter chain (all fakes)", () => {
  beforeEach(() => {
    resetRejectedPairsForTests();
  });

  it("scenario 1: screening removes one item, the rehearsal runs on the selection and the reporter gets a valid input", async () => {
    const h = await chain({
      simEnabled: true,
      items: [...SEED_ITEMS, D1_EXTRA],
      r: new FakeR((req) => okEga(req.item_ids, ["it_2"])),
    });

    expect(h.rec.finish).toHaveLength(1);
    expect(h.rec.finish[0]?.status).toBe("succeeded");

    // structural_screening: one removal, the selection picks the target per dimension.
    const structural = completedOutput(h.seen.structural[0]) as {
      selectedItemIds: string[];
      reserveItemIds: string[];
      removed: { uva: string[]; bootega: string[] };
    };
    expect(structural.removed).toEqual({ uva: ["it-2"], bootega: [] });
    expect(structural.selectedItemIds).toHaveLength(3); // 2 of d1 (target 2) + it-4
    expect(structural.selectedItemIds).toContain("it-4");
    expect(structural.selectedItemIds).not.toContain("it-2");
    expect(structural.reserveItemIds).toHaveLength(1);

    // simulation ran on that output: 2 x 3 selected items = 6 Personas, one rehearsal.
    const personaCount = 6;
    expect(h.model.calls).toBe(personaCount);
    expect(h.store.calls.filter((c) => c === "insertPersona")).toHaveLength(
      personaCount,
    );
    expect(h.store.calls.filter((c) => c === "insertResponse")).toHaveLength(
      personaCount,
    );
    expect(h.store.rehearsalInserts).toHaveLength(1);
    expect(h.r.cfaCalls).toHaveLength(1);
    const cfaRequest = h.r.cfaCalls[0] as CfaRequest;
    expect(cfaRequest.responses).toHaveLength(personaCount);
    expect(cfaRequest.item_ids).toHaveLength(3);
    expect(cfaRequest.ordinal).toBe(true);
    const stored = h.store.rehearsalInserts[0]?.results as { outcome: string };
    expect(stored.outcome).toBe("success");

    // reporter stub input validates against simulationOutputSchema.
    expect(h.seen.reporterInputs).toHaveLength(1);
    const input = simulationOutputSchema.parse(h.seen.reporterInputs[0]);
    expect(input.skipped).toBe(false);
    expect(input.selectedItemIds).toEqual(structural.selectedItemIds);
    expect(input.rehearsal).toMatchObject({
      outcome: "success",
      personaCount,
      converged: true,
      rehearsalPassed: true,
    });
  });

  it("scenario 2: enabled false reaches the reporter with skipped true and no sim_* row", async () => {
    const h = await chain({ simEnabled: false });

    expect(h.rec.finish[0]?.status).toBe("succeeded");
    expect(h.store.calls).toEqual([]);
    expect(h.model.calls).toBe(0);
    expect(h.r.cfaCalls).toHaveLength(0);
    expect(h.r.egaCalls).toHaveLength(1); // screening still ran

    expect(h.seen.reporterInputs).toHaveLength(1);
    const input = simulationOutputSchema.parse(h.seen.reporterInputs[0]);
    expect(input.skipped).toBe(true);
    expect(input.rehearsal).toBeNull();
    const structural = completedOutput(h.seen.structural[0]) as {
      selectedItemIds: string[];
    };
    expect(input.selectedItemIds).toEqual(structural.selectedItemIds);
  });

  it("scenario 3: a coverage loop_back returns to item_writer and round 1 writes ega#r1 without touching ega#r0", async () => {
    const h = await chain({
      simEnabled: false,
      minItems: 2, // d2 holds one item in round 0, so the gate asks for more
      role: "business", // business: the gate decides "rewrite" itself and loops back
      secondRoundItems: [D2_EXTRA],
    });

    expect(h.rec.finish).toHaveLength(1);
    expect(h.rec.finish[0]?.status).toBe("succeeded");

    const looped = h.rec.ends.filter((e) => e.status === "looped_back");
    expect(looped).toHaveLength(1);
    expect(looped[0]?.loopReason).toBe("too_few_items");
    expect(h.seen.writerRuns).toBe(2);

    // structural_screening: loop_back once, then completed in round 1.
    expect(h.seen.structural.map((o) => o.kind)).toEqual([
      "loop_back",
      "completed",
    ]);
    const output = completedOutput(h.seen.structural[1]) as { round: number };
    expect(output.round).toBe(1);

    const results = await h.entriesOf("structural_result");
    expect(results.map((e) => e.subject)).toEqual(["ega#r0", "ega#r1"]);
    // ega#r0 is byte-for-byte what round 0 wrote.
    expect(results[0]?.payload).toEqual(h.seen.ega0AfterRound0);
    expect(h.r.egaCalls).toHaveLength(2);
    expect(h.r.egaCalls[0]?.item_ids).toEqual(["it_1", "it_2", "it_3", "it_4"]);
    expect(h.r.egaCalls[1]?.item_ids).toEqual([
      "it_1",
      "it_2",
      "it_3",
      "it_4",
      "it_5",
    ]);

    simulationOutputSchema.parse(h.seen.reporterInputs[0]);
  });

  it("scenario 4: a /cfa 500 is recorded as cfa_error and the run still completes", async () => {
    const r = new FakeR(
      (req) => okEga(req.item_ids),
      () =>
        new RServiceError({
          message: "TEST ONLY cfa failure",
          endpoint: "cfa",
          retryable: true,
          httpStatus: 500,
        }),
    );
    const h = await chain({ simEnabled: true, r });

    expect(h.rec.finish).toHaveLength(1);
    expect(h.rec.finish[0]?.status).toBe("succeeded");
    expect(h.r.cfaCalls).toHaveLength(1); // no retry of a 500 (OD-SIM-7)
    expect(h.rec.ends.filter((e) => e.status === "failed")).toHaveLength(0);

    expect(h.store.rehearsalInserts).toHaveLength(1);
    expect(
      (h.store.rehearsalInserts[0]?.results as { outcome: string }).outcome,
    ).toBe("cfa_error");

    const input = simulationOutputSchema.parse(h.seen.reporterInputs[0]);
    expect(input.skipped).toBe(false);
    expect(input.rehearsal).toMatchObject({
      outcome: "cfa_error",
      converged: false,
      rehearsalPassed: false,
    });
  });
});
