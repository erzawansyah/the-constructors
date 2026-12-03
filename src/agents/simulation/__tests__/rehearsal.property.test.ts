/**
 * Properties 14 and 15 (simulation half) of structural-and-rehearsal, over
 * `createSimulationCore` with fakes: a Fake_Model that answers with labels, a
 * fake R_Client for `/cfa`, an in-memory pool port and a counting wrapper around
 * `MemorySimStore`.
 *
 * Property 14: with `simulation.enabled` false the model, pool, store, R_Client
 * and trace sink record zero calls and zero rows.
 * Property 15: a second attempt over a complete store makes zero model and R
 * calls, writes zero rows and returns the same output.
 *
 * fast-check names used: fc.assert, fc.asyncProperty, fc.integer,
 * fc.uniqueArray, fc.array, fc.record (`.chain` on arbitraries). Seed is a fixed
 * TEST ONLY constant. Config overrides are TEST ONLY and go through a temp
 * config dir; `app-config/` is never written.
 *
 * **Validates: Requirements FR-SIM-04, FR-SIM-11, FR-SIM-18, FR-SIM-22**
 */
import fc from "fast-check";
import YAML from "yaml";
import { describe, expect, it } from "vitest";

import type { LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  type TempDirs,
} from "@/lib/config/__tests__/fixtures";
import type { RClient } from "@/lib/r-service/client";
import type { CfaRequest, CfaResponse } from "@/lib/r-service/schemas";

import { FakeModel, step, type FakeStep } from "../../__tests__/fake-model";
import { fakeClock, testReport } from "../../item-writer/__tests__/helpers";
import { writerOutput } from "../../language-reviewer/__tests__/helpers";
import { literatureReportSchema } from "../../literature/schemas";
import type { BuiltModel } from "../../models/targets";
import { loadPrompt } from "../../prompt-registry/registry";
import { MemorySink } from "../../trace/sink";
import type { SimPoolPort, SimPoolView } from "../pool-port";
import { createSimulationCore, type SimulationOutcome } from "../rehearsal";
import {
  MemorySimStore,
  type SimPersonaRow,
  type SimResponseRow,
  type SimStore,
} from "../sim-store";

const SEED = 20260203; // TEST ONLY
const NUM_RUNS = 25; // TEST ONLY
const RUN_ID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY
const STAGE_RESULT_ID = "00000000-0000-4000-8000-000000000002"; // TEST ONLY
const CONFIG_HASH = "test-only-config-hash"; // TEST ONLY

interface Scenario {
  /** Numeric parts of the selected Item_Ids. */
  readonly ids: readonly number[];
  readonly dimCount: number;
  readonly dimOf: readonly number[];
  readonly personaCount: number;
  /** answers[persona][position] = label index. */
  readonly answers: readonly (readonly number[])[];
}

const LABEL_COUNT = 3; // matches writerOutput's response format

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({
    ids: fc.uniqueArray(fc.integer({ min: 1, max: 40 }), {
      minLength: 2,
      maxLength: 8,
    }),
    dimCount: fc.integer({ min: 1, max: 3 }),
    personaCount: fc.integer({ min: 2, max: 6 }),
  })
  .chain(({ ids, dimCount, personaCount }) =>
    fc.record({
      ids: fc.constant(ids),
      dimCount: fc.constant(dimCount),
      personaCount: fc.constant(personaCount),
      dimOf: fc.array(fc.integer({ min: 0, max: dimCount - 1 }), {
        minLength: ids.length,
        maxLength: ids.length,
      }),
      answers: fc.array(
        fc.array(fc.integer({ min: 0, max: LABEL_COUNT - 1 }), {
          minLength: ids.length,
          maxLength: ids.length,
        }),
        { minLength: personaCount, maxLength: personaCount },
      ),
    }),
  );

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

function writeConfig(dirs: TempDirs, s: Scenario, enabled: boolean): LoadOptions {
  const procedure = YAML.parse(readCommittedConfigText("procedure")) as Record<
    string,
    Record<string, unknown>
  >;
  Object.assign(procedure.simulation as Record<string, unknown>, {
    enabled, // TEST ONLY
    persona_multiplier: s.personaCount / s.ids.length, // TEST ONLY
    persona_rounding: "round", // TEST ONLY
    rehearsal_pass_rule: "converged", // TEST ONLY
  });
  const parse = (id: "model" | "copy" | "runtime") =>
    YAML.parse(readCommittedConfigText(id)) as unknown;
  return {
    configDir: dirs.writeConfigDir({
      procedure,
      model: parse("model"),
      copy: parse("copy"),
      runtime: parse("runtime"),
    }),
  };
}

function buildReport(dimCount: number) {
  const base = testReport();
  const template = base.framework.dimensions[0];
  const indicator = template?.indicators[0];
  if (template === undefined || indicator === undefined) {
    throw new Error("testReport has no dimension or indicator");
  }
  const dimensions = Array.from({ length: dimCount }, (_, j) => ({
    ...template,
    id: `d${j + 1}`,
    name: `TEST ONLY dimension ${j + 1}`,
    indicators: [{ ...indicator, id: `d${j + 1}.i1` }],
  }));
  return literatureReportSchema.parse({
    ...base,
    framework: { ...base.framework, dimensions },
  });
}

/** Counts every call; delegates to a MemorySimStore. */
class CountingStore implements SimStore {
  readonly inner = new MemorySimStore();
  calls = 0;
  inserts = 0;
  listPersonas(runId: string): Promise<SimPersonaRow[]> {
    this.calls += 1;
    return this.inner.listPersonas(runId);
  }
  insertPersona(
    runId: string,
    p: Parameters<SimStore["insertPersona"]>[1],
  ): Promise<string> {
    this.calls += 1;
    this.inserts += 1;
    return this.inner.insertPersona(runId, p);
  }
  listResponses(runId: string): Promise<SimResponseRow[]> {
    this.calls += 1;
    return this.inner.listResponses(runId);
  }
  insertResponse(
    runId: string,
    personaId: string,
    answers: Record<string, number>,
    dimensionScores: Record<string, number>,
  ): Promise<void> {
    this.calls += 1;
    this.inserts += 1;
    return this.inner.insertResponse(runId, personaId, answers, dimensionScores);
  }
  findRehearsal(runId: string, round: number) {
    this.calls += 1;
    return this.inner.findRehearsal(runId, round);
  }
  insertRehearsal(
    runId: string,
    row: Parameters<SimStore["insertRehearsal"]>[1],
  ): Promise<string> {
    this.calls += 1;
    this.inserts += 1;
    return this.inner.insertRehearsal(runId, row);
  }
  /** Rows now stored for the run. */
  async rowCounts() {
    return {
      personas: (await this.inner.listPersonas(RUN_ID)).length,
      responses: (await this.inner.listResponses(RUN_ID)).length,
      rehearsals: (await this.inner.findRehearsal(RUN_ID, 0)) === null ? 0 : 1,
    };
  }
}

interface Attempt {
  readonly outcome: SimulationOutcome;
  readonly modelStreams: number;
  readonly modelBuilds: number;
  readonly poolReads: number;
  readonly rCalls: number;
  readonly traceRecords: number;
}

async function attempt(
  s: Scenario,
  store: CountingStore,
  config: LoadOptions,
  steps: readonly FakeStep[],
): Promise<Attempt> {
  const model = new FakeModel(steps);
  const sink = new MemorySink();
  let builds = 0;
  let poolReads = 0;
  let rCalls = 0;
  const built: BuiltModel = {
    model,
    target: { kind: "stage", stage: "persona_simulator" },
    vendor: "anthropic",
    modelId: "test-only-fake-model",
    settings: { temperature: 0.5, maxTokens: 100, timeoutSeconds: 10 }, // TEST ONLY
  };
  const order = [...s.ids].sort((a, b) => a - b);
  const view: SimPoolView = {
    items: order.map((n) => ({
      itemId: `it-${n}`,
      text: `TEST ONLY text it-${n}`,
      dimensionId: `d${(s.dimOf[s.ids.indexOf(n)] ?? 0) + 1}`,
    })),
    frameworkDimensionIds: Array.from({ length: s.dimCount }, (_, j) => `d${j + 1}`),
  };
  const pool: SimPoolPort = {
    async read() {
      poolReads += 1;
      return view;
    },
  };
  const rClient: RClient = {
    async health() {
      throw new Error("health not expected");
    },
    async ega() {
      throw new Error("ega not expected");
    },
    async cfa(req: CfaRequest): Promise<CfaResponse> {
      rCalls += 1;
      return {
        status: "success",
        fit_variant: "scaled_robust",
        fit_indices: {
          chisq: null,
          df: null,
          pvalue: null,
          cfi: null,
          tli: null,
          rmsea: null,
          rmsea_ci_lower: null,
          rmsea_ci_upper: null,
          srmr: null,
        },
        loadings: Object.fromEntries(
          req.model_specification.factors.map((f) => [
            f.name,
            Object.fromEntries(f.items.map((id) => [id, 0.5])), // TEST ONLY
          ]),
        ),
        factor_correlations: {},
        warnings: [],
      };
    },
  };
  const core = createSimulationCore({
    buildModel: () => {
      builds += 1;
      return built;
    },
    loadPrompt: (stage, cfg) =>
      loadPrompt(stage, cfg === undefined ? undefined : { config: cfg }),
    sink,
    store,
    pool,
    rClient,
    clock: fakeClock(),
    configHash: () => CONFIG_HASH,
    config,
  });
  const writer = writerOutput([]);
  const input = {
    report: buildReport(s.dimCount),
    responseFormat: writer.responseFormat,
    round: 0,
    selectedItemIds: order.map((n) => `it-${n}`),
    reserveItemIds: [],
    removed: { uva: [], bootega: [] },
    nmi: { initial: null, final: null },
    nmiDrop: false,
    embedding: { provider: "test-only-provider", model: "test-only-model", dimensions: 3 },
    copyKeys: {
      label: "labels.structural_screening",
      statement: "statements.structural_screening",
    },
  };
  const outcome = await core.run({
    runId: RUN_ID,
    stageResultId: STAGE_RESULT_ID,
    input,
  });
  return {
    outcome,
    modelStreams: model.streamCount,
    modelBuilds: builds,
    poolReads,
    rCalls,
    traceRecords: sink.records().length,
  };
}

/** One tool step per Persona (index order); each answers every position key with a label. */
function scriptFor(s: Scenario): FakeStep[] {
  const labels = writerOutput([]).responseFormat.options.map((o) => o.label);
  return s.answers.map((row) =>
    step.tool({
      answers: Object.fromEntries(
        row.map((li, pos) => [`q${pos + 1}`, labels[li] ?? labels[0]]),
      ),
    }),
  );
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe("simulation core properties", () => {
  const dirs = useTempDirs();

  it("Property 14: with enabled false the model, pool, store, R_Client and sink record zero calls and zero rows", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const config = writeConfig(dirs, s, false);
        const store = new CountingStore();
        const a = await attempt(s, store, config, scriptFor(s));
        expect(a.outcome.output.skipped).toBe(true);
        expect(a.outcome.output.rehearsal).toBeNull();
        expect(a.modelStreams).toBe(0);
        expect(a.modelBuilds).toBe(0);
        expect(a.poolReads).toBe(0);
        expect(a.rCalls).toBe(0);
        expect(a.traceRecords).toBe(0);
        expect(store.calls).toBe(0);
        expect(store.inserts).toBe(0);
        expect(await store.rowCounts()).toEqual({
          personas: 0,
          responses: 0,
          rehearsals: 0,
        });
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("Property 15 (simulation half): a second attempt over a complete store makes no model or R call, writes nothing and returns the same output", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (s) => {
        const config = writeConfig(dirs, s, true);
        const store = new CountingStore();
        const first = await attempt(s, store, config, scriptFor(s));
        expect(first.outcome.output.skipped).toBe(false);
        expect(first.outcome.output.rehearsal?.personaCount).toBe(s.personaCount);
        expect(first.modelStreams).toBe(s.personaCount);
        expect(first.rCalls).toBe(1);
        const before = await store.rowCounts();
        expect(before).toEqual({
          personas: s.personaCount,
          responses: s.personaCount,
          rehearsals: 1,
        });

        const insertsBefore = store.inserts;
        // An empty script: any model call would throw.
        const second = await attempt(s, store, config, []);
        expect(second.modelStreams).toBe(0);
        expect(second.rCalls).toBe(0);
        expect(second.traceRecords).toBe(0);
        expect(store.inserts).toBe(insertsBefore);
        expect(await store.rowCounts()).toEqual(before);
        expect(second.outcome).toEqual(first.outcome);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
