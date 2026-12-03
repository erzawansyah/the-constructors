/**
 * Simulation core (structural-and-rehearsal design "Simulation, Attempt rules";
 * FR-SIM-01 to FR-SIM-29).
 *
 * This is a technical rehearsal (smoke test) of the analysis code path on
 * simulated Personas. It says nothing about how real people would answer, its
 * data never counts as responses, and no fit value drops an item or fails the
 * stage.
 *
 * One Stage_Attempt:
 *  1. read `simulation.enabled` alone; `false` returns the skip output;
 *  2. read every other config key, then the contract checks (all before any model call);
 *  3. parse the input and read the selected items through the pool port;
 *  4. insert the Personas that are not stored yet (idempotent on the index);
 *  5. one traced structured call per Persona without a stored response, one at a time;
 *  6. one `/cfa` call unless a rehearsal row for the round exists;
 *  7. build the output.
 *
 * Imports nothing from `src/pipeline/` (failures are thrown as
 * `SimulationFailure`; the stage adapter maps it to a NonRetryableStageFailure
 * with the same code, copy key and details). Pool access goes through
 * `pool-port.ts`; writes go only through the Sim store.
 */
import type { LoadOptions, PromptStage } from "@/lib/config";
import { contractError } from "@/lib/config";
import { get } from "@/lib/config/get";
import { getConfigHash } from "@/lib/config/hash";
import type { RClient } from "@/lib/r-service/client";
import { RServiceError } from "@/lib/r-service/errors";
import { fromRItemId, toRItemId } from "@/lib/r-service/ids";
import type {
  CfaRequest,
  CfaResponse,
  CfaSuccess,
} from "@/lib/r-service/schemas";

import type { CallContext, Clock } from "../decision/decide";
import type { BuiltModel } from "../models/targets";
import {
  renderPrompt,
  type PromptTemplate,
  type RenderedPrompt,
} from "../prompt-registry/registry";
import { STRUCTURED_OUTPUT_ATTEMPTS_KEY } from "../structured/structured-call";
import { runTracedStructuredCall } from "../structured/traced-structured-call";
import type { TraceSink } from "../trace/sink";
import { structuralOutputSchema } from "../structural/schemas";
import {
  buildAnswersSchema,
  mapAnswersToValues,
  positionKeys,
} from "./answers-schema";
import { assertCorrelationAdmissible, sampleLatent } from "./latent";
import { describePersona } from "./persona-text";
import type { SimPoolPort } from "./pool-port";
import { deriveSeed, mulberry32, shuffle } from "./prng";
import { PERSONA_PROMPT_STAGE, buildPersonaInput } from "./prompts";
import { recoveryCheck, type RecoveryCheck } from "./recovery";
import {
  rehearsalResultsSchema,
  simulationOutputSchema,
  type RehearsalResults,
  type SimulationOutput,
} from "./schemas";
import type { SimStore } from "./sim-store";

// Salt separating the answer-order stream from the latent-trait stream of the same seed.
const SHUFFLE_SALT = 0x53485546;

/** The one HTTP status of the R contract that `/cfa` uses for "R failed on this data". */
const HTTP_R_ERROR = 500;

const FAILURE_COPY_KEY = "pipeline_run.failed_generic";

// ---------------------------------------------------------------------------
// Stage types (no import of the pipeline's stage types)
// ---------------------------------------------------------------------------

export interface SimulationStageContext {
  readonly runId: string;
  /** Parsed here with `structuralOutputSchema`. */
  readonly input: unknown;
  readonly stageResultId?: string;
}

export type SimulationOutcome = {
  kind: "completed";
  output: SimulationOutput;
};

// ---------------------------------------------------------------------------
// Dependencies and failure
// ---------------------------------------------------------------------------

export interface SimulationDeps {
  /** Real: `buildStageModel("persona_simulator", config)`. Called once per attempt, before the first call. */
  buildModel(config?: LoadOptions): BuiltModel;
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  readonly sink: TraceSink;
  readonly store: SimStore;
  readonly pool: SimPoolPort;
  readonly rClient: RClient;
  readonly clock?: Clock;
  /** Hash of the Procedure_Config file. Defaults to `getConfigHash("procedure")`. */
  configHash?(): string;
  readonly config?: LoadOptions;
}

/**
 * A failure no retry can fix. The core does not import `src/pipeline/`; the
 * stage adapter maps this error to a NonRetryableStageFailure with the same
 * code, copy key and details.
 */
export class SimulationFailure extends Error {
  override readonly name = "SimulationFailure";
  readonly code: string;
  readonly copyKey: string;
  readonly details: Readonly<Record<string, string>>;
  constructor(input: {
    code: string;
    copyKey: string;
    details?: Readonly<Record<string, string>>;
    message: string;
  }) {
    super(input.message);
    this.code = input.code;
    this.copyKey = input.copyKey;
    this.details = Object.freeze({ ...(input.details ?? {}) });
  }
}

function failure(
  code: string,
  message: string,
  details?: Readonly<Record<string, string>>,
): SimulationFailure {
  return new SimulationFailure({
    code,
    copyKey: FAILURE_COPY_KEY,
    message,
    ...(details === undefined ? {} : { details }),
  });
}

const COPY_KEYS = {
  label: "labels.simulation",
  ladder: "validity_ladder.technical_rehearsal",
} as const;

/** R item ids back to Item_Ids in the loadings of a `/cfa` success; other fields are unchanged. */
function mapCfaIds(cfa: CfaSuccess): CfaSuccess {
  const loadings: CfaSuccess["loadings"] = {};
  for (const [dimensionId, row] of Object.entries(cfa.loadings)) {
    const mapped: Record<string, number | null> = {};
    for (const [rId, value] of Object.entries(row)) {
      mapped[fromRItemId(rId)] = value;
    }
    loadings[dimensionId] = mapped;
  }
  return { ...cfa, loadings };
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

export function createSimulationCore(deps: SimulationDeps): {
  run(ctx: SimulationStageContext): Promise<SimulationOutcome>;
} {
  const config = deps.config;
  const withConfig = config === undefined ? {} : { config };

  async function run(ctx: SimulationStageContext): Promise<SimulationOutcome> {
    const { runId } = ctx;
    const stageResultId =
      ctx.stageResultId === undefined ? null : ctx.stageResultId;

    // 1. Enabled: the only key read before the skip return.
    const enabled = get("procedure", "simulation.enabled", config);
    const input = structuralOutputSchema.parse(ctx.input);
    if (!enabled) {
      return {
        kind: "completed",
        output: simulationOutputSchema.parse({
          report: input.report,
          responseFormat: input.responseFormat,
          round: input.round,
          selectedItemIds: input.selectedItemIds,
          skipped: true,
          rehearsal: null,
          copyKeys: COPY_KEYS,
        }),
      };
    }

    // 2. Config, before any model call; a null throws ConfigError naming the key.
    const multiplier = get(
      "procedure",
      "simulation.persona_multiplier",
      config,
    );
    const rounding = get("procedure", "simulation.persona_rounding", config);
    const distribution = get(
      "procedure",
      "simulation.latent_trait_distribution",
      config,
    );
    const latentMean = get("procedure", "simulation.latent_trait_mean", config);
    const latentSd = get("procedure", "simulation.latent_trait_sd", config);
    const correlation = get(
      "procedure",
      "simulation.latent_factor_correlation",
      config,
    );
    const seed = get("procedure", "simulation.sampling_seed", config);
    const uncertain = get("procedure", "simulation.uncertain_handling", config);
    const cutLow = get("procedure", "simulation.band_cut_low", config);
    const cutHigh = get("procedure", "simulation.band_cut_high", config);
    const passRule = get("procedure", "simulation.rehearsal_pass_rule", config);
    const bandText = {
      low: get("copy", "simulation.band_low", config),
      mid: get("copy", "simulation.band_mid", config),
      high: get("copy", "simulation.band_high", config),
    };
    const labelText = get("copy", "labels.simulation", config);
    get("runtime", "r_service.request_timeout_seconds", config);
    get("model", STRUCTURED_OUTPUT_ATTEMPTS_KEY, config);
    const configHash =
      deps.configHash === undefined
        ? getConfigHash("procedure", config)
        : deps.configHash();

    // Contract checks.
    if (distribution !== "normal") {
      throw contractError(
        "simulation.latent_trait_distribution",
        `only "normal" is supported, got ${JSON.stringify(distribution)}`,
      );
    }
    if (uncertain !== "disabled") {
      throw contractError(
        "simulation.uncertain_handling",
        `only "disabled" is supported, because the R service accepts integer answers only, got ${JSON.stringify(uncertain)}`,
      );
    }

    // 3. Input and pool.
    const report = input.report;
    const responseFormat = input.responseFormat;
    const view = await deps.pool.read(runId, input.selectedItemIds, report);
    const items = view.items;
    const framework = report.framework.dimensions;
    for (const item of items) {
      if (!framework.some((d) => d.id === item.dimensionId)) {
        throw new Error(
          `Item ${item.itemId} belongs to dimension ${item.dimensionId}, which the Literature_Report does not contain.`,
        );
      }
    }
    const dimensionIds = view.frameworkDimensionIds.filter((id) =>
      items.some((item) => item.dimensionId === id),
    );
    try {
      assertCorrelationAdmissible(dimensionIds.length, correlation);
    } catch (e) {
      throw contractError(
        "simulation.latent_factor_correlation",
        e instanceof Error ? e.message : String(e),
      );
    }
    const personaCount = Math[rounding](multiplier * items.length);
    if (!(personaCount >= 2)) {
      throw contractError(
        "simulation.persona_multiplier",
        `the Persona count is ${personaCount} for ${items.length} selected items; the R service needs at least two rows`,
      );
    }
    for (const option of responseFormat.options) {
      if (!Number.isInteger(option.value)) {
        throw failure(
          "non_integer_response_value",
          `Response_Format option ${JSON.stringify(option.label)} has the value ${option.value}, which is not an integer; the R service accepts integers only.`,
          { option: option.label },
        );
      }
    }
    const labels = responseFormat.options.map((o) => o.label);
    const firstLabel = labels[0];
    if (firstLabel === undefined) {
      throw new Error("The Response_Format holds no option.");
    }
    const labelTuple: [string, ...string[]] = [firstLabel, ...labels.slice(1)];

    // Model and prompt, built once; both read config. Still before the first model call.
    const built = deps.buildModel(config);
    const prompt: RenderedPrompt = renderPrompt(
      deps.loadPrompt(PERSONA_PROMPT_STAGE, config),
      {},
    );

    // 4. Personas (code, not model).
    const sampled = sampleLatent({
      seed,
      count: personaCount,
      dimensionIds,
      mean: latentMean,
      sd: latentSd,
      correlation,
    });
    const storedPersonas = new Map(
      (await deps.store.listPersonas(runId)).map((p) => [p.index, p]),
    );
    for (const sample of sampled) {
      if (storedPersonas.has(sample.index)) continue;
      await deps.store.insertPersona(runId, {
        index: sample.index,
        seed,
        latentParams: {
          index: sample.index,
          latent: sample.latent,
          distribution,
          mean: latentMean,
          sd: latentSd,
          correlation,
        },
      });
    }
    const personas = (await deps.store.listPersonas(runId))
      .filter((p) => p.index < personaCount)
      .sort((a, b) => a.index - b.index);
    if (personas.length !== personaCount) {
      throw new Error(
        `Run ${runId} holds ${personas.length} Personas for indexes below ${personaCount}; expected ${personaCount}.`,
      );
    }

    // 5. Answers, one Persona at a time.
    // shortcut: sequential calls; 100 to 150 calls fit the owner's attempt timeout; add bounded concurrency if the key proves too tight.
    const answered = new Set(
      (await deps.store.listResponses(runId)).map((r) => r.personaId),
    );
    const dimensionTraits = dimensionIds.map((id) => {
      const dimension = framework.find((d) => d.id === id);
      if (dimension === undefined) {
        throw new Error(`Dimension ${id} is not in the Literature_Report.`);
      }
      return { id, definition: dimension.definition.text };
    });
    const keys = positionKeys(items.length);
    const answersSchema = buildAnswersSchema(keys, labelTuple);
    for (const persona of personas) {
      if (answered.has(persona.id)) continue;
      const order = shuffle(
        items,
        mulberry32(deriveSeed(seed, persona.index, SHUFFLE_SALT)),
      );
      const keyToItemId: Record<string, string> = {};
      const keyed = order.map((item, position) => {
        const key = keys[position];
        if (key === undefined) {
          throw new Error(`No position key for position ${position}.`);
        }
        keyToItemId[key] = item.itemId;
        return { key, text: item.text };
      });
      const profileLines = describePersona({
        latent: persona.latent,
        dimensions: dimensionTraits,
        mean: latentMean,
        sd: latentSd,
        cutLow,
        cutHigh,
        bandText,
      });
      const context: CallContext = {
        runId,
        stageResultId,
        itemId: `persona#${persona.index}`,
        indicator: null,
      };
      const result = await runTracedStructuredCall({
        built,
        prompt,
        input: buildPersonaInput(profileLines, labels, keyed),
        schema: answersSchema,
        callKind: "persona_answers",
        context,
        sink: deps.sink,
        ...(deps.clock === undefined ? {} : { clock: deps.clock }),
        ...withConfig,
      });
      const values = mapAnswersToValues({
        answers: result.value.answers,
        keyToItemId,
        options: responseFormat.options,
      });
      const dimensionScores: Record<string, number> = {};
      for (const id of dimensionIds) {
        dimensionScores[id] = mean(
          items
            .filter((i) => i.dimensionId === id)
            .map((i) => {
              const value = values[i.itemId];
              if (value === undefined) {
                throw new Error(`No value for item ${i.itemId}.`);
              }
              return value;
            }),
        );
      }
      await deps.store.insertResponse(
        runId,
        persona.id,
        values,
        dimensionScores,
      );
    }

    // 6. CFA rehearsal.
    const round = input.round;
    const itemDimension: Record<string, string> = {};
    const itemIdMap: Record<string, string> = {};
    for (const item of items) {
      itemDimension[item.itemId] = item.dimensionId;
      itemIdMap[toRItemId(item.itemId)] = item.itemId;
    }
    let rehearsalId: string;
    let results: RehearsalResults;
    const existing = await deps.store.findRehearsal(runId, round);
    if (existing !== null) {
      rehearsalId = existing.id;
      results = rehearsalResultsSchema.parse(existing.results);
    } else {
      const byPersona = new Map(
        (await deps.store.listResponses(runId)).map((r) => [r.personaId, r]),
      );
      const responses = personas.map((persona) => {
        const row = byPersona.get(persona.id);
        if (row === undefined) {
          throw new Error(`Persona ${persona.index} has no stored response.`);
        }
        return items.map((item) => {
          const value = row.answers[item.itemId];
          if (value === undefined) {
            throw new Error(
              `Persona ${persona.index} has no stored answer for item ${item.itemId}.`,
            );
          }
          return value;
        });
      });
      const request: CfaRequest = {
        responses,
        item_ids: items.map((i) => toRItemId(i.itemId)),
        model_specification: {
          factors: dimensionIds.map((id) => ({
            name: id,
            items: items
              .filter((i) => i.dimensionId === id)
              .map((i) => toRItemId(i.itemId)),
          })),
        },
        ordinal: true,
      };
      let outcome: RehearsalResults["outcome"];
      let cfa: RehearsalResults["cfa"];
      let recovery: RecoveryCheck | null = null;
      try {
        const response: CfaResponse = await deps.rClient.cfa(request);
        if (response.status === "success") {
          outcome = "success";
          const mapped = mapCfaIds(response);
          cfa = mapped;
          recovery = recoveryCheck({
            cfa: mapped,
            itemDimension,
            dimensionIds,
            plantedCorrelation: correlation,
          });
        } else {
          outcome = "warning";
          cfa = response;
        }
      } catch (e) {
        if (!(e instanceof RServiceError)) throw e;
        if (e.httpStatus === HTTP_R_ERROR) {
          // R reported an error on this data; retrying repeats it (OD-SIM-7).
          outcome = "cfa_error";
          cfa = {
            status: "error",
            message: e.serviceMessage === null ? e.message : e.serviceMessage,
            requestId: e.requestId,
          };
        } else if (!e.retryable) {
          throw new SimulationFailure({
            code: "r_service_contract",
            copyKey: FAILURE_COPY_KEY,
            details: e.fieldPath === null ? {} : { field_path: e.fieldPath },
            message: `The R service rejected the /cfa request or returned a body outside its contract${
              e.fieldPath === null ? "" : ` (field ${e.fieldPath})`
            }: ${e.serviceMessage === null ? e.message : e.serviceMessage}`,
          });
        } else {
          throw e;
        }
      }
      results = rehearsalResultsSchema.parse({
        outcome,
        cfa,
        recovery,
        planted: {
          itemDimension,
          correlation,
          mean: latentMean,
          sd: latentSd,
          distribution: "normal",
          sampling_seed: seed,
        },
        personaCount,
        modelId: built.modelId,
        itemIdMap,
      });
      rehearsalId = await deps.store.insertRehearsal(runId, {
        round,
        labelText,
        configHash,
        results,
      });
    }

    // 7. Output. No fit value is compared with a cut-off here.
    const converged = results.outcome === "success";
    const recorded = results.recovery;
    const loadingsPositive =
      recorded === null ? null : recorded.loadingsPositive;
    const allPositive =
      recorded !== null &&
      recorded.itemCount > 0 &&
      recorded.loadingsPositive === recorded.itemCount;
    // FR-SIM-26: `converged` needs only convergence; the second rule also
    // needs every loading above zero. Warning and cfa_error never converge.
    const rehearsalPassed =
      converged &&
      (passRule === "converged_and_loadings_positive" ? allPositive : true);
    return {
      kind: "completed",
      output: simulationOutputSchema.parse({
        report,
        responseFormat,
        round,
        selectedItemIds: items.map((i) => i.itemId),
        skipped: false,
        rehearsal: {
          rehearsalId,
          outcome: results.outcome,
          personaCount: results.personaCount,
          converged,
          loadingsPositive,
          itemCount: items.length,
          rehearsalPassed,
        },
        copyKeys: COPY_KEYS,
      }),
    };
  }

  return { run };
}
