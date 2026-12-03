/**
 * Unit tests for the simulation core (src/agents/simulation/rehearsal.ts).
 *
 * Feature: structural-and-rehearsal, task 17.3.
 * **Validates: Requirements FR-SIM-01 to FR-SIM-29**
 *
 * The model is a scripted Fake_Model, the R client and the pool port are in-memory
 * doubles, the Sim store is a MemorySimStore subclass that records its calls. No
 * network call is made. Every config value below is TEST ONLY and is written to a
 * temp directory; no committed `app-config/` file is touched. Fit values in the
 * fixtures are TEST ONLY and never compared with a cut-off.
 */
import fs from "node:fs";

import type {
  Message,
  ModelStreamEvent,
  StreamOptions,
} from "@strands-agents/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { ConfigError, get, type LoadOptions } from "@/lib/config";
import { configFilePath, useTempDirs } from "@/lib/config/__tests__/fixtures";
import type { RClient } from "@/lib/r-service/client";
import { RServiceError } from "@/lib/r-service/errors";
import type { CfaRequest, CfaResponse } from "@/lib/r-service/schemas";

import { FakeModel, step } from "../../__tests__/fake-model";
import { resetRejectedPairsForTests } from "../../decision/rejected-pairs";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import { StructuredCallError } from "../../structured/structured-call";
import { MemorySink } from "../../trace/sink";
import type { SimItem, SimPoolPort } from "../pool-port";
import {
  SimulationFailure,
  createSimulationCore,
  type SimulationDeps,
} from "../rehearsal";
import { simulationOutputSchema } from "../schemas";
import { MemorySimStore } from "../sim-store";

// ---------------------------------------------------------------- fixtures

const RUN_ID = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY
const STAGE_RESULT_ID = "00000000-0000-4000-8000-0000000000b2"; // TEST ONLY
const SEED = 7; // TEST ONLY
const CONFIG_HASH = "TEST ONLY config hash";
const DIM_A = "dim_alpha";
const DIM_B = "dim_beta";

const statement = {
  text: "TEST ONLY definition.",
  citations: ["w-1"],
  modelKnowledge: false,
  emptySearchBasis: [],
};
const dimension = (id: string) => ({
  id,
  name: `TEST ONLY ${id}`,
  definition: statement,
  indicators: [{ id: `${id}.i1`, description: statement }],
});
const report = {
  brief: {
    requestText: "TEST ONLY request",
    creatorRole: "scientist",
    constructName: "TEST ONLY construct",
    checklist: {
      construct_definition: "a",
      target_population: "b",
      intended_dimensions: "c",
      time_frame: "d",
      context_of_use: "e",
    },
    clinical: {
      classification: "non_clinical",
      gateChoice: null,
      constructSource: "request",
    },
    interviewTurns: 1,
  },
  framework: {
    definition: statement,
    dimensions: [dimension(DIM_A), dimension(DIM_B)],
  },
  existingScales: [],
  existingScaleGate: { asked: false, choice: null, interruptId: null },
  orbitingConstructs: [],
  theoryChoices: [],
  works: [],
};

const OPTIONS = [
  { value: 10, label: "TEST ONLY low" },
  { value: 20, label: "TEST ONLY mid" },
  { value: 30, label: "TEST ONLY high" },
];
const LABELS = OPTIONS.map((o) => o.label);
const responseFormat = { min_option: 10, max_option: 30, options: OPTIONS };

const POOL: readonly SimItem[] = [
  { itemId: "it-1", text: "TEST ONLY first statement", dimensionId: DIM_A },
  { itemId: "it-2", text: "TEST ONLY second statement", dimensionId: DIM_A },
  { itemId: "it-3", text: "TEST ONLY third statement", dimensionId: DIM_B },
  { itemId: "it-4", text: "TEST ONLY fourth statement", dimensionId: DIM_B },
  { itemId: "it-5", text: "TEST ONLY reserve statement", dimensionId: DIM_A },
];
const SELECTED = ["it-1", "it-2", "it-3", "it-4"];
const PERSONA_COUNT = 8; // multiplier 2 x 4 selected items

function structuralInput(over: Record<string, unknown> = {}): unknown {
  return {
    report,
    responseFormat,
    round: 0,
    selectedItemIds: SELECTED,
    reserveItemIds: ["it-5"],
    removed: { uva: [], bootega: [] },
    nmi: { initial: 0.5, final: 0.6 },
    nmiDrop: false,
    embedding: { provider: "test-only", model: "test-only", dimensions: 3 },
    copyKeys: {
      label: "labels.structural_screening",
      statement: "statements.structural_screening",
    },
    ...over,
  };
}

// ------------------------------------------------------------------ config

type Doc = Record<string, Record<string, unknown>>;
type FileKey = "procedure" | "copy" | "model" | "runtime";

function rewrite(dir: string, file: FileKey, edit: (doc: Doc) => void): void {
  const path = configFilePath(dir, file);
  const doc = YAML.parse(fs.readFileSync(path, "utf8")) as Doc;
  edit(doc);
  fs.writeFileSync(path, YAML.stringify(doc), "utf8");
}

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
  rehearsal_pass_rule: "converged",
};

// ----------------------------------------------------------------- doubles

/** Flat text of every text block of the request messages. */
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

type AnswerFn = (
  call: number,
  keys: readonly string[],
) => Record<string, string>;

/** Position-based default: key q<k> answers LABELS[(k - 1) % 3]. */
const positionAnswers: AnswerFn = (_call, keys) =>
  Object.fromEntries(
    keys.map((key, i) => [key, LABELS[i % LABELS.length] as string]),
  );

/** Fake_Model that answers one persona request from `answer` and keeps the request text. */
class PersonaModel extends FakeModel {
  readonly inputs: string[] = [];
  constructor(private readonly answer: AnswerFn = positionAnswers) {
    super([step.text("TEST ONLY unused")]);
  }

  override async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const call = this.inputs.length;
    const text = requestText(messages);
    this.inputs.push(text);
    const keys = [...text.matchAll(/"key": "(q\d+)"/g)].map(
      (m) => m[1] as string,
    );
    const answers = this.answer(call, keys);
    yield* new FakeModel([step.tool({ answers })]).stream(messages, options);
  }
}

interface ParsedInput {
  keys: string[];
  /** Item text by position, in the order shown to the model. */
  texts: string[];
}

function parseInput(text: string): ParsedInput {
  const found = [...text.matchAll(/"key": "(q\d+)",\s*"text": "([^"]*)"/g)];
  return {
    keys: found.map((m) => m[1] as string),
    texts: found.map((m) => m[2] as string),
  };
}

/** Records every call and every write. */
class SpyStore extends MemorySimStore {
  readonly calls: string[] = [];
  readonly personaInserts: {
    index: number;
    seed: number;
    latentParams: unknown;
  }[] = [];
  readonly responseInserts: {
    personaId: string;
    answers: Record<string, number>;
    dimensionScores: Record<string, number>;
  }[] = [];
  readonly rehearsalInserts: {
    round: number;
    labelText: string;
    configHash: string;
    results: unknown;
  }[] = [];

  override async listPersonas(runId: string) {
    this.calls.push("listPersonas");
    return super.listPersonas(runId);
  }
  override async insertPersona(
    runId: string,
    p: { index: number; seed: number; latentParams: unknown },
  ) {
    this.calls.push("insertPersona");
    this.personaInserts.push(p);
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
    this.responseInserts.push({ personaId, answers, dimensionScores });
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
    this.rehearsalInserts.push(row);
    return super.insertRehearsal(runId, row);
  }
}

type CfaHandler = (request: CfaRequest, call: number) => CfaResponse | Error;

/** Success response for a request: every loading 0.7, one factor correlation. Fit values are TEST ONLY. */
function cfaSuccess(request: CfaRequest, loading = 0.7): CfaResponse {
  const loadings: Record<string, Record<string, number>> = {};
  for (const factor of request.model_specification.factors) {
    loadings[factor.name] = Object.fromEntries(
      factor.items.map((id) => [id, loading]),
    );
  }
  return {
    status: "success",
    fit_variant: "scaled_robust",
    fit_indices: {
      chisq: 1,
      df: 2,
      pvalue: 0.5,
      cfi: 0.1, // TEST ONLY, deliberately poor: no cut-off may act on it
      tli: 0.1,
      rmsea: 0.9,
      rmsea_ci_lower: 0.8,
      rmsea_ci_upper: 1,
      srmr: 0.9,
    },
    loadings,
    factor_correlations: { [`${DIM_A}_${DIM_B}`]: 0.25 },
    warnings: [],
  };
}

class FakeR {
  readonly requests: CfaRequest[] = [];
  constructor(private readonly handler: CfaHandler = (r) => cfaSuccess(r)) {}
  readonly client = {
    health: async () => {
      throw new Error("TEST ONLY: health must not be called");
    },
    ega: async () => {
      throw new Error("TEST ONLY: ega must not be called");
    },
    cfa: async (request: CfaRequest): Promise<CfaResponse> => {
      this.requests.push(request);
      const out = this.handler(request, this.requests.length - 1);
      if (out instanceof Error) throw out;
      return out;
    },
  } as unknown as RClient;
}

class FakePool {
  readonly reads: (readonly string[])[] = [];
  async read(
    _runId: string,
    ids: readonly string[],
    rep: { framework: { dimensions: readonly { id: string }[] } },
  ) {
    this.reads.push(ids);
    const items = ids
      .map((id) => {
        const found = POOL.find((i) => i.itemId === id);
        if (found === undefined)
          throw new Error(`TEST ONLY: unknown item ${id}`);
        return found;
      })
      .sort((a, b) => a.itemId.localeCompare(b.itemId));
    return {
      items,
      frameworkDimensionIds: rep.framework.dimensions.map((d) => d.id),
    };
  }
}

function builtFor(model: FakeModel): BuiltModel {
  return {
    model,
    target: { kind: "stage", stage: "persona_simulator" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
}

// ------------------------------------------------------------------- tests

describe("Simulation core", () => {
  const temp = useTempDirs();

  beforeEach(() => {
    resetRejectedPairsForTests();
  });

  function makeConfig(
    tweak: Partial<Record<FileKey, (doc: Doc) => void>> = {},
  ): LoadOptions {
    const dir = temp.copyCommittedConfig([
      "procedure",
      "copy",
      "model",
      "runtime",
    ]);
    rewrite(dir, "procedure", (doc) => {
      Object.assign(doc["simulation"] as object, SIM_DEFAULTS);
      tweak.procedure?.(doc);
    });
    rewrite(dir, "copy", (doc) => {
      const sim = doc["simulation"] as Record<string, unknown>;
      sim["band_low"] = "TEST ONLY low band";
      sim["band_mid"] = "TEST ONLY mid band";
      sim["band_high"] = "TEST ONLY high band";
      (doc["labels"] as Record<string, unknown>)["simulation"] =
        "TEST ONLY simulation label";
      tweak.copy?.(doc);
    });
    rewrite(dir, "model", (doc) => {
      (doc as Record<string, unknown>)["structured_output_attempts"] = 2;
      tweak.model?.(doc);
    });
    rewrite(dir, "runtime", (doc) => {
      (doc["r_service"] as Record<string, unknown>)["request_timeout_seconds"] =
        5;
      tweak.runtime?.(doc);
    });
    return { configDir: dir };
  }

  function simOf(doc: Doc): Record<string, unknown> {
    return doc["simulation"] as Record<string, unknown>;
  }

  interface Setup {
    core: ReturnType<typeof createSimulationCore>;
    store: SpyStore;
    model: PersonaModel;
    sink: MemorySink;
    r: FakeR;
    pool: FakePool;
    config: LoadOptions;
    builds: { count: number };
    run(
      input?: unknown,
    ): ReturnType<ReturnType<typeof createSimulationCore>["run"]>;
  }

  function setup(
    opts: {
      config?: LoadOptions;
      store?: SpyStore;
      model?: PersonaModel;
      r?: FakeR;
    } = {},
  ): Setup {
    const config = opts.config ?? makeConfig();
    const store = opts.store ?? new SpyStore();
    const model = opts.model ?? new PersonaModel();
    const r = opts.r ?? new FakeR();
    const sink = new MemorySink();
    const pool = new FakePool();
    const builds = { count: 0 };
    const deps: SimulationDeps = {
      buildModel: () => {
        builds.count += 1;
        return builtFor(model);
      },
      loadPrompt: (stage, cfg) =>
        loadPrompt(stage, cfg === undefined ? {} : { config: cfg }),
      sink,
      store,
      pool: pool as unknown as SimPoolPort,
      rClient: r.client,
      configHash: () => CONFIG_HASH,
      config,
    };
    const core = createSimulationCore(deps);
    return {
      core,
      store,
      model,
      sink,
      r,
      pool,
      config,
      builds,
      run: (input = structuralInput()) =>
        core.run({ runId: RUN_ID, input, stageResultId: STAGE_RESULT_ID }),
    };
  }

  async function runOk(s: Setup) {
    const outcome = await s.run();
    return simulationOutputSchema.parse(outcome.output);
  }

  // ------------------------------------------------------------ skip and config

  it("enabled false returns completed with skipped true", async () => {
    const s = setup({
      config: makeConfig({ procedure: (d) => (simOf(d)["enabled"] = false) }),
    });
    const outcome = await s.run();
    expect(outcome.kind).toBe("completed");
    expect(outcome.output.skipped).toBe(true);
    expect(outcome.output.rehearsal).toBeNull();
    expect(outcome.output.selectedItemIds).toEqual(SELECTED);
  });

  it("enabled false reads no other key and makes no model, r or store call", async () => {
    // Every other simulation key is null: reading one would throw ConfigError.
    const config = makeConfig({
      procedure: (d) => {
        const sim = simOf(d);
        for (const key of Object.keys(SIM_DEFAULTS)) sim[key] = null;
        sim["enabled"] = false;
      },
    });
    const s = setup({ config });
    const outcome = await s.run();
    expect(outcome.output.skipped).toBe(true);
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
    expect(s.r.requests).toHaveLength(0);
    expect(s.pool.reads).toHaveLength(0);
    expect(s.store.calls).toEqual([]);
  });

  it("null enabled throws ConfigError naming the key", async () => {
    const s = setup({
      config: makeConfig({ procedure: (d) => (simOf(d)["enabled"] = null) }),
    });
    await expect(s.run()).rejects.toMatchObject({
      name: "ConfigError",
      key: "simulation.enabled",
      reason: "unset",
    });
    expect(s.builds.count).toBe(0);
  });

  it("reads every config key before the first model call", async () => {
    const cases: {
      file: FileKey;
      key: string;
      path: string[];
      reason?: string;
    }[] = [
      {
        file: "procedure",
        key: "simulation.persona_multiplier",
        path: ["simulation", "persona_multiplier"],
      },
      {
        file: "procedure",
        key: "simulation.persona_rounding",
        path: ["simulation", "persona_rounding"],
      },
      {
        file: "procedure",
        key: "simulation.latent_trait_distribution",
        path: ["simulation", "latent_trait_distribution"],
      },
      {
        file: "procedure",
        key: "simulation.latent_trait_mean",
        path: ["simulation", "latent_trait_mean"],
      },
      {
        file: "procedure",
        key: "simulation.latent_trait_sd",
        path: ["simulation", "latent_trait_sd"],
      },
      {
        file: "procedure",
        key: "simulation.latent_factor_correlation",
        path: ["simulation", "latent_factor_correlation"],
      },
      {
        file: "procedure",
        key: "simulation.sampling_seed",
        path: ["simulation", "sampling_seed"],
      },
      {
        file: "procedure",
        key: "simulation.uncertain_handling",
        path: ["simulation", "uncertain_handling"],
      },
      {
        file: "procedure",
        key: "simulation.band_cut_low",
        path: ["simulation", "band_cut_low"],
      },
      {
        file: "procedure",
        key: "simulation.band_cut_high",
        path: ["simulation", "band_cut_high"],
      },
      {
        file: "procedure",
        key: "simulation.rehearsal_pass_rule",
        path: ["simulation", "rehearsal_pass_rule"],
      },
      {
        file: "copy",
        key: "simulation.band_low",
        path: ["simulation", "band_low"],
      },
      {
        file: "copy",
        key: "simulation.band_mid",
        path: ["simulation", "band_mid"],
      },
      {
        file: "copy",
        key: "simulation.band_high",
        path: ["simulation", "band_high"],
      },
      {
        file: "copy",
        key: "labels.simulation",
        path: ["labels", "simulation"],
        reason: "invalid_type",
      }, // the copy schema rejects null here at load
      {
        file: "runtime",
        key: "r_service.request_timeout_seconds",
        path: ["r_service", "request_timeout_seconds"],
      },
      {
        file: "model",
        key: "structured_output_attempts",
        path: ["structured_output_attempts"],
      },
    ];
    for (const c of cases) {
      const config = makeConfig({
        [c.file]: (doc: Doc) => {
          if (c.path.length === 1) {
            (doc as Record<string, unknown>)[c.path[0] as string] = null;
          } else {
            (doc[c.path[0] as string] as Record<string, unknown>)[
              c.path[1] as string
            ] = null;
          }
        },
      });
      const s = setup({ config });
      await expect(s.run(), c.key).rejects.toMatchObject({
        name: "ConfigError",
        key: c.key,
        reason: c.reason ?? "unset",
      });
      expect(s.builds.count, c.key).toBe(0);
      expect(s.model.inputs, c.key).toHaveLength(0);
      expect(s.r.requests, c.key).toHaveLength(0);
    }
  });

  it("distribution other than normal fails before any model call", async () => {
    const s = setup({
      config: makeConfig({
        procedure: (d) => (simOf(d)["latent_trait_distribution"] = "uniform"),
      }),
    });
    const error = await s.run().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).key).toBe(
      "simulation.latent_trait_distribution",
    );
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
  });

  it("uncertain_handling missing fails before any model call", async () => {
    const s = setup({
      config: makeConfig({
        procedure: (d) => (simOf(d)["uncertain_handling"] = "missing"),
      }),
    });
    await expect(s.run()).rejects.toMatchObject({
      name: "ConfigError",
      key: "simulation.uncertain_handling",
      reason: "contract",
    });
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
  });

  it("inadmissible correlation fails before any model call", async () => {
    // Two dimensions: the planted correlation must lie strictly between -1 and 1.
    const s = setup({
      config: makeConfig({
        procedure: (d) => (simOf(d)["latent_factor_correlation"] = 1),
      }),
    });
    await expect(s.run()).rejects.toMatchObject({
      name: "ConfigError",
      key: "simulation.latent_factor_correlation",
      reason: "contract",
    });
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
  });

  it("persona count below two fails before any model call", async () => {
    // ceil(0.1 x 4) = 1
    const s = setup({
      config: makeConfig({
        procedure: (d) => (simOf(d)["persona_multiplier"] = 0.1),
      }),
    });
    await expect(s.run()).rejects.toMatchObject({
      name: "ConfigError",
      key: "simulation.persona_multiplier",
      reason: "contract",
    });
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
    expect(s.store.personaInserts).toHaveLength(0);
  });

  it("persona count follows multiplier and rounding", async () => {
    // 0.6 x 4 items = 2.4: ceil 3, floor 2, round 2.
    const expected = { ceil: 3, floor: 2, round: 2 } as const;
    for (const [rounding, count] of Object.entries(expected)) {
      const s = setup({
        config: makeConfig({
          procedure: (d) => {
            simOf(d)["persona_multiplier"] = 0.6;
            simOf(d)["persona_rounding"] = rounding;
          },
        }),
      });
      const output = await runOk(s);
      expect(s.model.inputs, rounding).toHaveLength(count);
      expect(s.store.personaInserts, rounding).toHaveLength(count);
      expect(output.rehearsal?.personaCount, rounding).toBe(count);
      expect(s.r.requests[0]?.responses, rounding).toHaveLength(count);
    }
  });

  // ---------------------------------------------------------------- personas

  it("inserts one persona row per index with seed and latent params", async () => {
    const s = setup();
    await runOk(s);
    expect(s.store.personaInserts.map((p) => p.index)).toEqual(
      Array.from({ length: PERSONA_COUNT }, (_, i) => i),
    );
    for (const p of s.store.personaInserts) {
      expect(p.seed).toBe(SEED);
      const params = p.latentParams as { latent: Record<string, number> };
      expect(Object.keys(params.latent).sort()).toEqual([DIM_A, DIM_B]);
      for (const value of Object.values(params.latent)) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });

  it("rehearses only selected items and never a reserve item", async () => {
    const s = setup();
    await runOk(s);
    expect(s.pool.reads).toEqual([SELECTED]);
    for (const input of s.model.inputs) {
      expect(input).not.toContain("reserve statement");
      expect(parseInput(input).texts).toHaveLength(4);
    }
    const request = s.r.requests[0] as CfaRequest;
    expect(request.item_ids).toEqual(["it_1", "it_2", "it_3", "it_4"]);
    expect(JSON.stringify(request)).not.toContain("it_5");
  });

  it("one persona answer call per persona", async () => {
    const s = setup();
    await runOk(s);
    expect(s.model.inputs).toHaveLength(PERSONA_COUNT);
    expect(s.store.responseInserts).toHaveLength(PERSONA_COUNT);
  });

  it("the model input holds no item id, no dimension id and no other persona answer", async () => {
    const s = setup();
    await runOk(s);
    for (const input of s.model.inputs) {
      expect(input).not.toMatch(/\bit[-_]\d/);
      expect(input).not.toContain(DIM_A);
      expect(input).not.toContain(DIM_B);
      expect(input).not.toContain("persona#");
      expect(input).not.toContain('"answers"');
      expect(input.match(/<persona_profile>/g)).toHaveLength(1);
      expect(input.match(/<persona_scale>/g)).toHaveLength(1);
      expect(input.match(/<persona_item>/g)).toHaveLength(4);
    }
  });

  it("items are shuffled per persona and the shuffle is deterministic", async () => {
    const first = setup();
    await runOk(first);
    const second = setup();
    await runOk(second);
    const orders = (s: Setup) =>
      s.model.inputs.map((i) => parseInput(i).texts.join("|"));
    expect(orders(first)).toEqual(orders(second));
    expect(new Set(orders(first)).size).toBeGreaterThan(1);
    for (const input of first.model.inputs) {
      expect(parseInput(input).texts.slice().sort()).toEqual(
        SELECTED.map(
          (id) => (POOL.find((i) => i.itemId === id) as SimItem).text,
        ).sort(),
      );
    }
  });

  it("answers are keyed by position and mapped back to item ids", async () => {
    const s = setup();
    await runOk(s);
    const idOfText = new Map(POOL.map((i) => [i.text, i.itemId]));
    s.model.inputs.forEach((input, persona) => {
      const parsed = parseInput(input);
      const expected: Record<string, number> = {};
      parsed.texts.forEach((text, position) => {
        expected[idOfText.get(text) as string] = (
          OPTIONS[position % OPTIONS.length] as {
            value: number;
          }
        ).value;
      });
      expect(s.store.responseInserts[persona]?.answers).toEqual(expected);
    });
  });

  it("labels map to response format values", async () => {
    const mid = LABELS[1] as string;
    const s = setup({
      model: new PersonaModel((_call, keys) =>
        Object.fromEntries(keys.map((k) => [k, mid])),
      ),
    });
    await runOk(s);
    for (const row of s.store.responseInserts) {
      expect(Object.values(row.answers)).toEqual([20, 20, 20, 20]);
    }
  });

  it("dimension scores are the mean of the dimension's items", async () => {
    const s = setup();
    await runOk(s);
    const dimensionOf = new Map(POOL.map((i) => [i.itemId, i.dimensionId]));
    const distinct = new Set<number>();
    for (const row of s.store.responseInserts) {
      for (const dimensionId of [DIM_A, DIM_B]) {
        const values = Object.entries(row.answers)
          .filter(([id]) => dimensionOf.get(id) === dimensionId)
          .map(([, v]) => v);
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        expect(values).toHaveLength(2);
        expect(
          Math.abs((row.dimensionScores[dimensionId] as number) - mean),
        ).toBeLessThanOrEqual(1e-9);
        distinct.add(mean);
      }
    }
    expect(distinct.size).toBeGreaterThan(1);
  });

  // ---------------------------------------------------------------- retries

  it("a persona with a stored response makes no model call on retry", async () => {
    const store = new SpyStore();
    const first = setup({ store });
    await runOk(first);
    const second = setup({ store, config: first.config });
    await runOk(second);
    expect(second.model.inputs).toHaveLength(0);
    expect(store.responseInserts).toHaveLength(PERSONA_COUNT);
  });

  it("retry after a mid-run failure calls the model only for missing personas", async () => {
    const store = new SpyStore();
    const failing = setup({
      store,
      model: new PersonaModel((call, keys) => {
        if (call === 3) throw new Error("TEST ONLY model failure");
        return positionAnswers(call, keys);
      }),
    });
    await expect(failing.run()).rejects.toThrow();
    expect(store.responseInserts).toHaveLength(3);
    expect(failing.r.requests).toHaveLength(0);

    const retry = setup({ store, config: failing.config });
    await runOk(retry);
    expect(retry.model.inputs).toHaveLength(PERSONA_COUNT - 3);
    expect(store.responseInserts).toHaveLength(PERSONA_COUNT);
    expect(retry.r.requests).toHaveLength(1);
  });

  it("an invalid answer set fails the structured call and stores no response for that persona", async () => {
    const s = setup({
      model: new PersonaModel((_call, keys) =>
        Object.fromEntries(keys.map((k) => [k, "TEST ONLY not a label"])),
      ),
    });
    await expect(s.run()).rejects.toBeInstanceOf(StructuredCallError);
    expect(s.store.responseInserts).toHaveLength(0);
    expect(s.r.requests).toHaveLength(0);
  });

  it("non-integer response value fails non-retryably naming the option", async () => {
    const s = setup();
    const input = structuralInput({
      responseFormat: {
        min_option: 1,
        max_option: 2,
        options: [
          { value: 1, label: "TEST ONLY whole" },
          { value: 1.5, label: "TEST ONLY fractional" },
        ],
      },
    });
    const error = await s.run(input).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SimulationFailure);
    const failure = error as SimulationFailure;
    expect(failure.code).toBe("non_integer_response_value");
    expect(failure.details).toEqual({ option: "TEST ONLY fractional" });
    expect(failure.message).toContain("TEST ONLY fractional");
    expect(s.builds.count).toBe(0);
    expect(s.model.inputs).toHaveLength(0);
  });

  // --------------------------------------------------------------------- cfa

  it("cfa request uses r item ids, dimension-id factor names and ordinal true", async () => {
    const s = setup();
    await runOk(s);
    expect(s.r.requests).toHaveLength(1);
    const request = s.r.requests[0] as CfaRequest;
    expect(request.ordinal).toBe(true);
    expect(request.item_ids).toEqual(["it_1", "it_2", "it_3", "it_4"]);
    expect(request.model_specification.factors).toEqual([
      { name: DIM_A, items: ["it_1", "it_2"] },
      { name: DIM_B, items: ["it_3", "it_4"] },
    ]);
    expect(request.responses).toHaveLength(PERSONA_COUNT);
    // Column order follows item_ids; each row holds that persona's stored answers.
    request.responses.forEach((row, persona) => {
      const stored = s.store.responseInserts[persona] as {
        answers: Record<string, number>;
      };
      expect(row).toEqual(SELECTED.map((id) => stored.answers[id]));
    });
  });

  it("cfa success is stored with recovery and the labels.simulation text", async () => {
    const s = setup();
    const output = await runOk(s);
    expect(s.store.rehearsalInserts).toHaveLength(1);
    const row = s.store
      .rehearsalInserts[0] as (typeof s.store.rehearsalInserts)[number];
    expect(row.round).toBe(0);
    expect(row.labelText).toBe(get("copy", "labels.simulation", s.config));
    expect(row.configHash).toBe(CONFIG_HASH);
    const results = row.results as {
      outcome: string;
      personaCount: number;
      modelId: string;
      itemIdMap: Record<string, string>;
      cfa: { loadings: Record<string, Record<string, number>> };
      recovery: {
        itemCount: number;
        loadingsPositive: number;
        pairs: { planted: number; estimated: number; absDiff: number }[];
        items: { itemId: string; loading: number }[];
      } | null;
    };
    expect(results.outcome).toBe("success");
    expect(results.personaCount).toBe(PERSONA_COUNT);
    expect(results.modelId).toBe("test-only-fake-model");
    expect(results.itemIdMap).toEqual({
      it_1: "it-1",
      it_2: "it-2",
      it_3: "it-3",
      it_4: "it-4",
    });
    // Loadings are stored under Item_Ids.
    expect(results.cfa.loadings[DIM_A]).toEqual({ "it-1": 0.7, "it-2": 0.7 });
    expect(results.recovery).not.toBeNull();
    expect(results.recovery?.itemCount).toBe(4);
    expect(results.recovery?.loadingsPositive).toBe(4);
    expect(results.recovery?.items.map((i) => i.itemId)).toEqual(SELECTED);
    const pair = results.recovery?.pairs[0] as {
      planted: number;
      estimated: number;
      absDiff: number;
    };
    expect(pair.planted).toBe(0.3);
    expect(pair.estimated).toBe(0.25);
    expect(Math.abs(pair.absDiff - 0.05)).toBeLessThanOrEqual(1e-9);
    expect(output.rehearsal?.outcome).toBe("success");
    expect(output.rehearsal?.loadingsPositive).toBe(4);
  });

  it("cfa warning is stored as converged false and the stage completes", async () => {
    const r = new FakeR(() => ({
      status: "warning",
      message: "TEST ONLY did not converge",
      partial_fit_indices: { cfi: 0.5 },
      lavaan_warnings: ["TEST ONLY lavaan warning"],
    }));
    const s = setup({ r });
    const output = await runOk(s);
    expect(output.skipped).toBe(false);
    expect(output.rehearsal).toMatchObject({
      outcome: "warning",
      converged: false,
      loadingsPositive: null,
      rehearsalPassed: false,
    });
    const results = (
      s.store.rehearsalInserts[0] as { results: Record<string, unknown> }
    ).results;
    expect(results["outcome"]).toBe("warning");
    expect(results["recovery"]).toBeNull();
    expect(results["cfa"]).toMatchObject({
      status: "warning",
      lavaan_warnings: ["TEST ONLY lavaan warning"],
      partial_fit_indices: { cfi: 0.5 },
    });
  });

  it("cfa http 500 is stored as cfa_error and the stage completes", async () => {
    const r = new FakeR(
      () =>
        new RServiceError({
          message: "TEST ONLY http 500",
          endpoint: "cfa",
          retryable: true,
          httpStatus: 500,
          requestId: "TEST ONLY request id",
          serviceMessage: "TEST ONLY R error text",
        }),
    );
    const s = setup({ r });
    const output = await runOk(s);
    expect(output.rehearsal).toMatchObject({
      outcome: "cfa_error",
      converged: false,
      rehearsalPassed: false,
    });
    const results = (
      s.store.rehearsalInserts[0] as { results: Record<string, unknown> }
    ).results;
    expect(results["cfa"]).toEqual({
      status: "error",
      message: "TEST ONLY R error text",
      requestId: "TEST ONLY request id",
    });
    expect(results["recovery"]).toBeNull();
  });

  it("cfa http 400 fails non-retryably", async () => {
    const r = new FakeR(
      () =>
        new RServiceError({
          message: "TEST ONLY http 400",
          endpoint: "cfa",
          retryable: false,
          httpStatus: 400,
          serviceMessage: "TEST ONLY bad request",
          fieldPath: "responses",
        }),
    );
    const s = setup({ r });
    const error = await s.run().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(SimulationFailure);
    const failure = error as SimulationFailure;
    expect(failure.code).toBe("r_service_contract");
    expect(failure.details).toEqual({ field_path: "responses" });
    expect(failure.message).toContain("TEST ONLY bad request");
    expect(s.store.rehearsalInserts).toHaveLength(0);
  });

  it("cfa timeout fails the attempt and writes no rehearsal row", async () => {
    const timeout = new RServiceError({
      message: "TEST ONLY timeout",
      endpoint: "cfa",
      retryable: true,
      httpStatus: null,
    });
    const s = setup({ r: new FakeR(() => timeout) });
    await expect(s.run()).rejects.toBe(timeout);
    expect(s.store.rehearsalInserts).toHaveLength(0);
    // The stored responses stay for the retry.
    expect(s.store.responseInserts).toHaveLength(PERSONA_COUNT);
  });

  it("rehearsal row is reused on a repeated attempt and r is not called", async () => {
    const store = new SpyStore();
    const r = new FakeR();
    const first = setup({ store, r });
    const a = await runOk(first);
    const second = setup({ store, r, config: first.config });
    const b = await runOk(second);
    expect(r.requests).toHaveLength(1);
    expect(store.rehearsalInserts).toHaveLength(1);
    expect(b.rehearsal?.rehearsalId).toBe(a.rehearsal?.rehearsalId);
    expect(b.rehearsal).toEqual(a.rehearsal);
  });

  it("no fit cut-off drops an item or fails the stage", async () => {
    // The default success fixture carries deliberately poor fit values (TEST ONLY).
    const s = setup();
    const output = await runOk(s);
    expect(output.selectedItemIds).toEqual(SELECTED);
    expect(output.rehearsal?.itemCount).toBe(4);
    expect(output.rehearsal?.converged).toBe(true);
    expect(output.rehearsal?.rehearsalPassed).toBe(true);
  });

  // ------------------------------------------------------------ rehearsalPassed

  it("rehearsalPassed follows converged", async () => {
    // One negative loading does not matter under the rule `converged`.
    const r = new FakeR((request) => {
      const base = cfaSuccess(request);
      if (base.status !== "success") throw new Error("TEST ONLY unexpected");
      return {
        ...base,
        loadings: { ...base.loadings, [DIM_B]: { it_3: -0.4, it_4: 0.7 } },
      };
    });
    const s = setup({ r });
    const output = await runOk(s);
    expect(output.rehearsal?.converged).toBe(true);
    expect(output.rehearsal?.loadingsPositive).toBe(3);
    expect(output.rehearsal?.rehearsalPassed).toBe(true);
  });

  it("rehearsalPassed follows converged_and_loadings_positive", async () => {
    const withNegative = new FakeR((request) => {
      const base = cfaSuccess(request);
      if (base.status !== "success") throw new Error("TEST ONLY unexpected");
      return {
        ...base,
        loadings: { ...base.loadings, [DIM_B]: { it_3: -0.4, it_4: 0.7 } },
      };
    });
    const config = makeConfig({
      procedure: (d) =>
        (simOf(d)["rehearsal_pass_rule"] = "converged_and_loadings_positive"),
    });
    // Rule `converged` passes with the same non-positive loading.
    const lenient = await runOk(setup({ r: withNegative }));
    expect(lenient.rehearsal?.rehearsalPassed).toBe(true);
    const failed = await runOk(setup({ config, r: withNegative }));
    expect(failed.rehearsal?.converged).toBe(true);
    expect(failed.rehearsal?.loadingsPositive).toBe(3);
    expect(failed.rehearsal?.rehearsalPassed).toBe(false);
    const passed = await runOk(setup({ config }));
    expect(passed.rehearsal?.rehearsalPassed).toBe(true);
  });

  it("rehearsalPassed is false for warning and cfa_error", async () => {
    const warning = new FakeR(() => ({
      status: "warning",
      message: "TEST ONLY did not converge",
      partial_fit_indices: {},
      lavaan_warnings: [],
    }));
    const failing = new FakeR(
      () =>
        new RServiceError({
          message: "TEST ONLY http 500",
          endpoint: "cfa",
          retryable: false,
          httpStatus: 500,
        }),
    );
    for (const r of [warning, failing]) {
      const output = await runOk(setup({ r }));
      expect(output.rehearsal?.converged).toBe(false);
      expect(output.rehearsal?.rehearsalPassed).toBe(false);
    }
  });

  // ------------------------------------------------------------------ output

  it("output validates and carries the copy keys", async () => {
    const s = setup();
    const outcome = await s.run();
    expect(outcome.kind).toBe("completed");
    const output = simulationOutputSchema.parse(outcome.output);
    expect(output.copyKeys).toEqual({
      label: "labels.simulation",
      ladder: "validity_ladder.technical_rehearsal",
    });
    expect(output.skipped).toBe(false);
    expect(output.round).toBe(0);
    expect(output.selectedItemIds).toEqual(SELECTED);
    expect(output.rehearsal?.personaCount).toBe(PERSONA_COUNT);
    expect(output.rehearsal?.rehearsalId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(output.report).toEqual(report);
    expect(output.responseFormat).toEqual(responseFormat);
  });

  it("trace records carry persona id and criterionKey persona_answers", async () => {
    const s = setup();
    await runOk(s);
    const records = s.sink.records();
    expect(records).toHaveLength(PERSONA_COUNT);
    records.forEach((record, i) => {
      expect(record.criterionKey).toBe("persona_answers");
      expect(record.itemId).toBe(`persona#${i}`);
      expect(record.runId).toBe(RUN_ID);
      expect(record.stageResultId).toBe(STAGE_RESULT_ID);
      expect(record.stage).toBe("persona_simulator");
      expect(record.modelId).toBe("test-only-fake-model");
      expect(record.errorMessage).toBeNull();
    });
  });

  // Adapter-level test, so it lives in src/pipeline/stages/__tests__/simulation-stage.test.ts
  // (task 18.2, "simulation stage_results model columns"). The core writes no stage_results row.
  it.todo("stage_results model columns stay null");
});
