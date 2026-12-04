# Design Document: structural-and-rehearsal

## Overview

TypeScript (Node 22, Next.js App Router, Zod 4, vitest, fast-check) plus one Markdown prompt template and one SQL migration. No new dependency: the Embedding_Client uses the installed `openai` 6.49.0 and `@google/genai` 2.32.0, the R_Client uses `fetch`, the sampler is written in code.

```
content_panel ──► structural_screening ──► simulation ──► reporter (stub)
                  │  embed (Embedding_Client)   │ personas (code, seeded)
                  │  /ega (R_Client)            │ answers (persona_simulator, 1 call/persona)
                  │  drops, NMI, coverage       │ /cfa (R_Client, ordinal)
                  │  select + reserve           │ sim_* rows, recovery, no cut-off
                  ▼                             ▼
          item_pool_entries                sim_personas / sim_responses / sim_cfa_rehearsals
          (structural_result, selection,   (skip mode writes nothing)
           item_status, dropped_items)
```

Design decisions, each with the alternative it rejects:

| Decision | Why | Rejected |
| --- | --- | --- |
| One spec, two stages, one R_Client | `/ega` and `/cfa` share the client, the schemas and the item-id alias. One owner gate covers the R keys. | Two specs: the client would be built in one and assumed in the other. |
| Stage output holds ids, not texts | Later stages read texts from the pool, as item-writer and content-panel do. | Copying item texts: drifts after a review edit. |
| Embeddings recorded in the `structural_result` entry, not `agent_calls` | `agent_calls` requires `prompt_stage`, `prompt_version`, `temperature` and has no call-kind column (checked). | A fake prompt version: pollutes the audit table. |
| R item ids are aliased `it_<n>` | lavaan syntax `f =~ it-1 + it-2` reads a minus. R does not escape (`cfa/model_builder.R`). | Changing the Item_Id format (item-pool owns it) or the R service (read-only here). |
| Persona answers keyed by position keys `q1..qn` | The prompt must show no Item_Id. The answer schema still needs one key per item. | Item_Id keys: leak ids, which carry creation order. |
| Recovery is a report, not a verdict | PRD FR-SIM-5: no rigid fit cut-off; the structure is planted by code, not by the model. | A tolerance on correlations: a number nobody decided. |
| Persona calls run one at a time | No concurrency key exists in `app-config/`. Stored Personas make a retry cheap. | A new concurrency key: not asked for. `// shortcut:` comment in code. |
| `cfa_error` is a recorded outcome, a network error is a retry | HTTP 500 from `/cfa` means R failed on this data; retrying repeats it. | Failing the run on every 500: the demo dies on one degenerate matrix. |

## Assumed item-pool interface

`.kiro/specs/item-pool/requirements.md` exists and `design.md` does not, so the interface follows that file and `contekan-spec/01-item-writer.md`. All access goes through two adapter files, `src/agents/structural/pool-port.ts` and `src/agents/simulation/pool-port.ts` (read only), so a rename in item-pool touches those two files. Task 2.1 re-reads the real spec and code first.

| Assumed item | Source | Used for |
| --- | --- | --- |
| table `public.item_pool_entries`, unique `(run_id, kind, subject)` and `(run_id, seq)` | item-pool FR-ITEM-11 | idempotency of `structural_result`, `selection`, `item_status` |
| kinds `item_version`, `item_status`, `language_flag`, `panel_rating`, `revision_request`, `coverage_decision`, `structural_result`, `selection`; the last two have an unnarrowed object payload | item-pool Glossary "Pool_Entry" | this spec narrows `structural_result` and `selection` |
| Item_Status `active`, `dropped`, `reserve` | item-pool Glossary | selection |
| `buildPoolRecord(entries)` (pure): current version, status, flags, Effective_Dimension per Item_Id | item-pool FR-ITEM-11.6, 11.7 | active items, attribute-flag counts, dimension of each item |
| `PoolStore.load(runId)` returning a `PoolRecord`, `PoolStore.append(runId, stageResultId, entries[])` (one statement, all or nothing, `seq` given by the store), `DuplicatePoolEntryError`, `PoolSeqConflictError` | item-pool FR-ITEM-11.4, 11.5 | storage |
| `itemVersionSchema` fields `itemId`, `version`, `text`, `dimensionId` (`d<i>`), `indicatorId` | contekan 01 / content-panel assumed table | texts to embed and to show Personas |
| `planCoverage({ record, creatorRole, minimum, boundReached, round, stage: "structural_screening", dimensions })` returning `pass`, `ask` or `decided` (`loop_back` or `pass`), and `applyCoverageAnswer({ record, purpose, answer, round, stage, interruptId, options, dimensions })`; both pure, `boundReached` is a boolean | item-pool FR-ITEM-9 | after removals |
| `item_ref` of `dropped_items` is `<itemId>@v<version>` | item-pool FR-LANG (language-reviewer rows) | drops |
| `contentPanelOutputSchema` | content-panel design | input: `report`, `responseFormat`, `round`, `activeItemIds`, `items[]` with `itemId`, `version`, `iCvi`, `kappaStar` |

`itemId` format `it-<n>` is item-pool's. content-panel and item-pool both write `item_ref` as `<itemId>@v<version>`, and so does this spec.

## Files

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/lib/r-service/schemas.ts` | new | Zod mirrors of CONTRACT.md |
| `src/lib/r-service/ids.ts` | new | `toRItemId`, `fromRItemId`, `mapEgaIds` |
| `src/lib/r-service/errors.ts` | new | `RServiceError` |
| `src/lib/r-service/client.ts` | new | `createRClient({ baseUrl, fetch, timeoutMs, logger })` |
| `src/lib/r-service/index.ts` | new | re-exports; `createRClientFromEnv(options?)` reads `R_SERVICE_URL` and `r_service.request_timeout_seconds` |
| `src/lib/embeddings/providers.ts` | new | the one Embedding_Adapter map (`openai`, `google`) |
| `src/lib/embeddings/client.ts` | new | `createEmbeddingClient(deps)`, `embedTexts` |
| `src/agents/structural/selection.ts` | new | `selectFinal` (pure) |
| `src/agents/structural/schemas.ts` | new | `structuralResultPayloadSchema`, `selectionPayloadSchema`, `structuralOutputSchema`, subject helpers |
| `src/agents/structural/pool-port.ts` | new | the only importer of `src/agents/pool/*` in this stage; `StructuralPoolPort` and a memory twin |
| `src/agents/structural/screening.ts` | new | `createStructuralCore(deps)` |
| `src/agents/structural/real-deps.ts` | new | lazy real dependencies |
| `src/agents/structural/live/live-structural.ts` | new | owner script |
| `src/agents/simulation/prng.ts` | new | `mulberry32`, `deriveSeed`, `normalPair`, `shuffle` |
| `src/agents/simulation/latent.ts` | new | `sampleLatent`, `assertCorrelationAdmissible` |
| `src/agents/simulation/persona-text.ts` | new | `bandOf`, `describePersona` |
| `src/agents/simulation/answers-schema.ts` | new | `buildAnswersSchema`, `positionKeys`, `mapAnswersToValues` |
| `src/agents/simulation/recovery.ts` | new | `recoveryCheck` |
| `src/agents/simulation/schemas.ts` | new | `simulationOutputSchema`, `rehearsalResultsSchema` |
| `src/agents/simulation/sim-store.ts` | new | `SimStore` interface, Supabase twin (service role), `MemorySimStore` |
| `src/agents/simulation/pool-port.ts` | new | read-only `SimPoolPort` (item texts, framework) |
| `src/agents/simulation/prompts.ts` | new | `buildPersonaInput` |
| `src/agents/simulation/rehearsal.ts` | new | `createSimulationCore(deps)` |
| `src/agents/simulation/real-deps.ts` | new | lazy real dependencies |
| `src/agents/simulation/live/live-simulation.ts` | new | owner script |
| `src/agents/prompts/persona_simulator.md` | new | system prompt (version already in `model-config.yaml`) |
| `src/agents/structured/traced-structured-call.ts` | changed | `StructuredCallKind` gains `persona_answers` |
| `src/agents/simulation/data-block.ts` | new | tags `persona_profile`, `persona_item`, `persona_scale`; `renderSimBlock` with the escaping of the literature `renderDataBlock`, pinned by a test. The literature file is not edited (same choice as item-pool D-IP8 and content-panel). |
| `src/agents/models/factory.ts` | changed (small) | export the env-variable lookup per vendor key if it is not exported (task 5.3) |
| `src/pipeline/stages/structural_screening.ts` | replaced | adapter |
| `src/pipeline/stages/simulation.ts` | replaced | adapter |
| `src/pipeline/stages/reporter.ts` | changed | `inputSchema` = `simulationOutputSchema` |
| `src/pipeline/stages/test-variants.ts` | changed | `stubStructuralScreeningVariant()`, `stubSimulationVariant()` |
| `src/pipeline/orchestrator.ts` | changed | per-stage timeouts (follow the code that exists) |
| `src/lib/config/schemas/procedure.ts`, `model.ts`, `runtime.ts`, `copy.ts` | changed | new keys |
| `app-config/model-config.yaml`, `pipeline-runtime.yaml`, `copy-text.yaml`, `README.md` | changed | committed `null` keys and notes. `psychometric-procedure.yaml` is owner-only |
| `supabase/migrations/20261204130000_sim_idempotency.sql` | new | SC-SIM1; fixed timestamp, after item-pool `20261204100000` and after attach_run_scale `20261204120000` |
| `supabase/tests/database/sim_idempotency.test.sql` | new | pgTAP |
| `package.json` | changed | scripts `r:health`, `structural:live`, `simulation:live` |

## R service client (`src/lib/r-service/`)

### Endpoint contracts (mirror of `r-service/CONTRACT.md`)

```ts
// src/lib/r-service/schemas.ts
import { z } from "zod";
import { EGA_CONTRACT_FIELDS } from "@/lib/config/ega";

const num = z.number();
const numOrNull = z.number().nullable(); // R NA is serialized as null

export const healthResponseSchema = z.strictObject({ status: z.literal("ok"), timestamp: z.string() });

export const egaRequestSchema = z.strictObject({
  embeddings: z.array(z.array(num)).min(2),
  item_ids: z.array(z.string().min(1)).min(2),
  intended_dimensions: z.array(z.number().int().nonnegative()).min(2),
  config: z.strictObject({
    wto_threshold: num, stability_threshold: num, boot_iterations: z.number().int().positive(),
    network_method: z.string().min(1), community_algorithm: z.string().min(1),
    random_seed: z.number().int().nonnegative(), uva_method: z.string().min(1), bootstrap_type: z.string().min(1),
  }),
}).superRefine((r, ctx) => { /* equal lengths of embeddings, item_ids, intended_dimensions; equal row length; unique ids */ });
// a test asserts the config keys equal EGA_CONTRACT_FIELDS

export const egaResponseSchema = z.strictObject({
  status: z.literal("success"),
  uva: z.strictObject({
    removed_items: z.array(z.string()),
    removed_wto_scores: z.record(z.string(), z.strictObject({ redundant_with: z.string(), wto: numOrNull })),
    reason: z.string(),
  }),
  bootega: z.strictObject({
    removed_items: z.array(z.string()),
    removed_stability_scores: z.record(z.string(), numOrNull),
    reason: z.string(),
    stability_per_item: z.record(z.string(), numOrNull),
  }),
  retained_items: z.array(z.string()),
  nmi: z.strictObject({ initial: numOrNull, final: numOrNull }),
});

const fitIndicesSchema = z.strictObject({
  chisq: numOrNull, df: numOrNull, pvalue: numOrNull, cfi: numOrNull, tli: numOrNull,
  rmsea: numOrNull, rmsea_ci_lower: numOrNull, rmsea_ci_upper: numOrNull, srmr: numOrNull,
});

export const cfaRequestSchema = z.strictObject({
  responses: z.array(z.array(z.number().int())).min(2),
  item_ids: z.array(z.string().min(1)).min(2),
  model_specification: z.strictObject({
    factors: z.array(z.strictObject({ name: z.string().min(1), items: z.array(z.string().min(1)).min(1) })).min(1),
  }),
  ordinal: z.boolean(),
});

export const cfaSuccessSchema = z.strictObject({
  status: z.literal("success"),
  fit_variant: z.enum(["scaled_robust", "standard"]),
  fit_indices: fitIndicesSchema,
  loadings: z.record(z.string(), z.record(z.string(), numOrNull)),
  factor_correlations: z.record(z.string(), numOrNull),   // key "<lhs>_<rhs>", either order
  warnings: z.array(z.string()),
});
export const cfaWarningSchema = z.strictObject({
  status: z.literal("warning"),
  message: z.string(),
  partial_fit_indices: z.record(z.string(), numOrNull),   // may be {}
  lavaan_warnings: z.array(z.string()),
});
export const cfaResponseSchema = z.discriminatedUnion("status", [cfaSuccessSchema, cfaWarningSchema]);

export const rErrorBodySchema = z.object({ status: z.literal("error"), message: z.string(), request_id: z.string().optional() });
```

Kiro copies field names from CONTRACT.md and from `r-service/ega/pipeline.R` / `cfa/pipeline.R` (read only), not from this snippet, and keeps `strictObject` so a contract change fails a test. HTTP statuses: 200 (success or warning), 400 (validation), 500 (R error); client steps: check HTTP status, parse JSON, check `status`.

### R item ids

```ts
// src/lib/r-service/ids.ts
const ITEM_ID = /^it-[1-9]\d*$/;
export function toRItemId(itemId: string): string { /* throws on a non-matching id; returns itemId.replace("-", "_") */ }
export function fromRItemId(rId: string): string { /* inverse; throws on a non-matching id */ }
export function mapEgaIds(res: EgaResponse): EgaResponse { /* maps every id in removed_items, removed_*_scores keys, redundant_with, stability_per_item keys, retained_items */ }
```

Factor names are the dimension ids `d<i>` (valid lavaan identifiers); R item aliases `it_<n>` never equal a factor name. `factor_correlations` keys are `<lhs>_<rhs>`; dimension ids hold no underscore, so a key splits unambiguously on the one underscore.

### Client

```ts
// src/lib/r-service/client.ts
export interface RClient {
  health(): Promise<HealthResponse>;
  ega(req: EgaRequest): Promise<EgaResponse>;   // throws RServiceError
  cfa(req: CfaRequest): Promise<CfaResponse>;   // success or warning; throws RServiceError
}
export interface RClientDeps {
  baseUrl: string; timeoutMs: number; fetch?: typeof fetch;
  logger?: (record: RCallLog) => void;          // never receives embeddings, responses or a token
}
export function createRClient(deps: RClientDeps): RClient;
export function buildHeaders(): Record<string, string>; // today only content-type; the deploy spec adds the token here
```

`RServiceError` (`src/lib/r-service/errors.ts`): `retryable`, `httpStatus: number | null`, `requestId: string | null`, `serviceMessage: string | null`, `endpoint`, `fieldPath: string | null` (set when a body fails the Zod mirror).

| Situation | Error |
| --- | --- |
| request fails Zod before sending | `RServiceError` non-retryable, `fieldPath` set, no HTTP call |
| network error, `AbortSignal.timeout` elapsed | retryable, `httpStatus` null |
| HTTP 400 | non-retryable, `serviceMessage` from body |
| HTTP 200 with `status: "error"` | non-retryable |
| HTTP 500 | retryable, `httpStatus` 500, `serviceMessage`, `requestId` |
| HTTP 200 body fails the mirror | non-retryable, `fieldPath` |
| `/cfa` HTTP 200 `status: "warning"` | returned, not thrown |

`createRClientFromEnv` reads `R_SERVICE_URL` (throws an error naming it when unset or empty) and `r_service.request_timeout_seconds` through the Config_Loader. The `ega()` caller builds `config` with `buildEgaConfig()`.

## Embedding client (`src/lib/embeddings/`)

```ts
// src/lib/embeddings/client.ts
export interface EmbeddingResult {
  vectors: number[][];                       // input order
  provider: string; model: string; dimensions: number;
  batchCount: number; latencyMs: number;
  tokenUsage: { inputTokens: number } | null;
}
export interface EmbeddingClient { embedTexts(texts: readonly string[]): Promise<EmbeddingResult>; }
export interface EmbeddingClientDeps { adapters?: EmbeddingAdapterMap; config?: LoadOptions; clock?: Clock; env?: Record<string, string | undefined>; }
export function createEmbeddingClient(deps?: EmbeddingClientDeps): EmbeddingClient;

// src/lib/embeddings/providers.ts
export type EmbeddingAdapter = (args: {
  apiKey: string; model: string; dimensions: number; texts: readonly string[];
}) => Promise<{ vectors: number[][]; inputTokens: number | null }>;
export type EmbeddingAdapterMap = Readonly<Record<string, EmbeddingAdapter>>;
export const EMBEDDING_ADAPTERS: EmbeddingAdapterMap; // keys: openai, google
```

SDK calls, checked in the installed typings and to be re-read by the task before writing:

- `openai`: `new OpenAI({ apiKey }).embeddings.create({ model, input: texts, dimensions })` returns `data: Embedding[]` with `embedding: number[]` and `index: number`, and `usage`. Sort `data` by `index`; `inputTokens` from `usage.prompt_tokens`.
- `@google/genai`: `new GoogleGenAI({ apiKey }).models.embedContent({ model, contents: texts, config: { outputDimensionality: dimensions } })` returns `embeddings?: ContentEmbedding[]` with `values?: number[]`, in request order. No token usage (`inputTokens` null). A missing `values` is an error naming the index.

`embedTexts` flow: read config (`embedding.provider`, `model`, `dimensions`, `max_batch_size`) before anything else; reject an empty list or an empty text (FR-STRUCT-07); pick the adapter by provider name, or throw a `contract` ConfigError naming `embedding.provider` when the provider has none (for example a vendor without embeddings); read the API key from the env variable of that vendor key (the factory's lookup; `MissingApiKeyError` when absent); split into batches; call the adapter once per batch, sequentially; check count, length and finiteness (FR-STRUCT-03); sum tokens (null if any batch has none); return. The key never reaches a log or a return value; error messages hold the variable name only.

## Structural screening

### Attempt rules

`createStructuralCore(deps).run(ctx)` does the following in order. A step that throws fails the Stage_Attempt; entries already stored stay.

1. **Config.** `buildEgaConfig()`; `structural_screening.selection_order`; `item_generation.target_items_per_dimension`; `content_panel.min_items_per_dimension`; the `embedding.*` keys through `createEmbeddingClient`'s own read; `r_service.request_timeout_seconds`; `config_hash` via `getConfigHash`. Null throws `ConfigError` naming the key, before any call. The embedding config is read through a `readEmbeddingConfig()` helper that the stage calls here, so the failure precedes the R call as well.
2. **Input.** Parse `ctx.input` with `contentPanelOutputSchema`. `round = ctx.resumeState.loopRound`.
3. **Pool.** `record = await pool.load(ctx.runId)` (a `PoolRecord`). `active` = active Item_Ids ordered by numeric part. Fewer than three (the /ega minimum of 3 rows, EGA_MIN_ITEMS): `NonRetryableStageFailure` code `too_few_active_items`.
4. **R result.** If the entry `ega#r<round>` exists, parse its payload with `structuralResultPayloadSchema` and go to step 5. Else: `embedTexts(texts of active)`, build the `EgaRequest` (R item ids; `intended_dimensions` from the Effective_Dimension position in `report.framework.dimensions` order), `rClient.ega(request)`, map ids back with `mapEgaIds`, validate the set rule of FR-STRUCT-26, append the entry. A mismatch throws before the append.
5. **Removals.** For each UVA then bootEGA removal, in Item_Id order: append `item_status` `dropped` and write the `dropped_items` row if neither exists (FR-STRUCT-23, 24, 29).
6. **Coverage.** When `ctx.answer` is set, first call `applyCoverageAnswer` (`purpose`, `interruptId` and the shown option texts come from the answered Interrupt row, item-pool design "Coverage_Gate") and append its entries and `dropped` rows. Then `planCoverage({ record: <re-read>, creatorRole: ctx.creatorRole, minimum, boundReached: ctx.boundReached !== undefined, round, stage: "structural_screening", dimensions })`, so the gate cannot plan `loop_back` when any bound is reached. (Exact condition, same sentence as item-pool design "Coverage_Gate" and content-panel design: `ctx.boundReached` is `{ reason }` or `undefined`, set for `too_few_items` or `panel_revision`; the orchestrator throws `InvalidLoopBack` for any `loop_back` returned while it is set; this stage returns no `loop_back` while `ctx.boundReached !== undefined`. The flag is not kept in Resume_State, so after an `ask` the resumed attempt sees `undefined`; item-pool design states the consequence.) The stage does the IO: it appends the plan's entries, writes `dropped` rows through the `DroppedItemWriter` and `committee` rows through the Decision_Writer, and maps `ask`, `decided` `loop_back` or `decided` `pass` to the outcome.
7. **Selection.** If `final#r<round>` exists, read it. Else `selectFinal(...)` (below), append the `selection` entry and one `item_status` `reserve` per reserve item in one `append` call.
8. **Output.** Re-read the pool, build `structuralOutputSchema`, return `completed`.

`// shortcut: embeddings are not stored, only the R response. A retry after an R failure embeds again (a few dozen short texts). Store vectors only if the owner's provider proves slow or paid enough to matter.`

The `ask` path: when the gate asks the Scientist (merge or drop) the stage returns `ask`; on resume `ctx.answer` is consumed by the gate and step 4 finds the stored entry, so no second embedding or R call happens (FR-STRUCT-22).

### Selection

```ts
// src/agents/structural/selection.ts (pure)
export type SelectionCriterion = "i_cvi" | "kappa_star" | "stability" | "attribute_flags";
export interface SelectionCandidate {
  itemId: string;                    // "it-<n>"
  dimensionId: string;               // Effective_Dimension
  iCvi: number | null; kappaStar: number | null; stability: number | null; attributeFlagCount: number;
}
export interface SelectionResult {
  dimensions: { dimensionId: string; selected: string[]; reserve: string[]; ranking: SelectionCandidate[] }[];
}
export function selectFinal(args: {
  candidates: readonly SelectionCandidate[]; dimensionOrder: readonly string[];
  order: readonly SelectionCriterion[]; target: number;
}): SelectionResult;
```

Comparator per criterion (direction fixed in code, a documented choice, not an owner number): higher `iCvi`, higher `kappaStar`, higher `stability`, fewer `attributeFlagCount`; `null` ranks after any number; then the numeric part of `itemId` ascending. `selected` is the first `min(target, n)` of the ranking, in ranking order; `reserve` is the rest. Dimensions follow `dimensionOrder`; a dimension with no candidate is absent.

Inputs come from stored values only: `iCvi` and `kappaStar` from `contentPanel.items` (match `itemId` and the current `version`), `stability` from `stability_per_item` of the stored response, `attributeFlagCount` from the Pool_Record flags (raised flags whose name is in `language_review.attribute_flags`; the port exposes it as `attributeFlagCount(itemId)`).

### Stored payloads and output

```ts
// src/agents/structural/schemas.ts
export const structuralResultPayloadSchema = z.strictObject({
  round: z.number().int().nonnegative(),
  configHash: z.string(),
  embedding: z.strictObject({
    provider: z.string(), model: z.string(), dimensions: z.number().int().positive(),
    batchCount: z.number().int().positive(), latencyMs: z.number().int().nonnegative(),
    tokenUsage: z.strictObject({ inputTokens: z.number().int().nonnegative() }).nullable(),
  }),
  rCall: z.strictObject({ durationMs: z.number().int().nonnegative() }),
  itemIds: z.array(itemIdSchema),                    // order sent
  intendedDimensions: z.array(z.number().int().nonnegative()),
  response: egaResponseSchema,                       // ids already mapped back to Item_Ids
});

export const selectionPayloadSchema = z.strictObject({
  round: z.number().int().nonnegative(),
  order: z.array(z.enum(["i_cvi", "kappa_star", "stability", "attribute_flags"])).min(1),
  target: z.number().int().positive(),
  dimensions: z.array(z.strictObject({
    dimensionId: z.string(), selected: z.array(itemIdSchema), reserve: z.array(itemIdSchema),
    ranking: z.array(z.strictObject({
      itemId: itemIdSchema, iCvi: z.number().nullable(), kappaStar: z.number().nullable(),
      stability: z.number().nullable(), attributeFlagCount: z.number().int().nonnegative(),
    })),
  })),
});

export const structuralOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  round: z.number().int().nonnegative(),
  selectedItemIds: z.array(itemIdSchema),
  reserveItemIds: z.array(itemIdSchema),
  removed: z.strictObject({ uva: z.array(itemIdSchema), bootega: z.array(itemIdSchema) }),
  nmi: z.strictObject({ initial: z.number().nullable(), final: z.number().nullable() }),
  nmiDrop: z.boolean(),
  embedding: z.strictObject({ provider: z.string(), model: z.string(), dimensions: z.number().int().positive() }),
  copyKeys: z.strictObject({
    label: z.literal("labels.structural_screening"),
    statement: z.literal("statements.structural_screening"),
  }),
});
```

Entry subjects: `ega#r<round>` (kind `structural_result`), `final#r<round>` (kind `selection`). The item-pool declares both payloads as `z.unknown()` objects; item-pool's port validates only the envelope, so this spec's schemas parse the payload on read and write.

`dropped_items` row for a UVA removal: `{ item_ref: "it-7@v2", stage: "structural_screening", reason: "uva_redundant", metric_values: { wto: 0.31, redundant_with: "it-8", round: 0 }, threshold_value: <structural_screening.wto_threshold>, config_hash }`. For bootEGA: `reason: "bootega_unstable"`, `metric_values: { stability: 0.61, round: 0 }`, `threshold_value: <structural_screening.stability_threshold>`. The Dropped_Items writer is item-pool's `DroppedItemWriter` (`writeOnce`) with its `MemoryDroppedItemWriter`; the stage reaches it only through `src/agents/structural/pool-port.ts`.

### Stage adapter

`src/pipeline/stages/structural_screening.ts`: `persistOutput: true`, `modelKey: null`, `isStub: false`, `inputSchema = contentPanelOutputSchema`, `outputSchema = structuralOutputSchema`, real dependencies created on the first `run` through `real-deps.ts`. `stubStructuralScreeningVariant()` completes with a TEST ONLY `structuralOutputSchema` fixture.

## Simulation

### Attempt rules

`createSimulationCore(deps).run(ctx)`:

1. **Enabled.** Read `simulation.enabled` only. `false`: parse the input with `structuralOutputSchema`, return `completed` with `skipped: true`, `rehearsal: null` (FR-SIM-04). Nothing else is read or written.
2. **Config.** `simulation.*` (all keys), `stages.persona_simulator` through `buildModel("persona_simulator")`'s own read, `getPromptVersion("persona_simulator")`, `r_service.request_timeout_seconds`, `labels.simulation`, `simulation.band_low|mid|high`, `config_hash`. Null throws `ConfigError`. Then the contract checks: `latent_trait_distribution === "normal"`, `uncertain_handling === "disabled"`, correlation admissible for k dimensions, Persona_Count at least 2. All before any model call.
3. **Input and pool.** Parse `ctx.input` with `structuralOutputSchema`. `selected = selectedItemIds` ordered by numeric part; texts and dimension of each from the Pool_Record through `SimPoolPort`. `dimensionIds` = the dimensions of `report.framework.dimensions` that have at least one selected item, in framework order. If fewer than two dimensions have items, `/cfa` still runs (one factor); the pair list is empty.
4. **Personas.** `sampleLatent` once for all Personas. For each index `i` not yet stored: `store.insertPersona` with `persona_index = i` (idempotent on the unique key; read existing rows first).
5. **Answers.** For each Persona without a `sim_responses` row, in index order and one at a time: shuffle the selected items with `deriveSeed(seed, i, SHUFFLE_SALT)`, name them `q1..qn` by shuffled position, render the input, call `runTracedStructuredCall({ built, prompt, input, schema: buildAnswersSchema(keys, labels), callKind: "persona_answers", context: { runId, stageResultId, itemId: "persona#<i>", indicator: null }, sink })`, map answers back to Item_Ids and to Response_Format values, compute `dimension_scores`, insert the `sim_responses` row right after the call returns. `// shortcut: sequential calls; 100 to 150 calls fit the owner's attempt timeout; add bounded concurrency if the key proves too tight.`
6. **CFA.** If a `sim_cfa_rehearsals` row for `(run_id, round)` exists, read it and go to step 7. Else assemble the matrix (Personas in index order, columns in `item_ids` order), map ids to R_Item_Ids, call `rClient.cfa`. A `warning` or `success` is stored. An `RServiceError` with `httpStatus` 500 is stored as `cfa_error`. Any other `RServiceError` is rethrown (retryable ones fail the attempt; non-retryable ones become `NonRetryableStageFailure` with code `r_service_contract`). `recoveryCheck` runs on success only.
7. **Output.** Build `simulationOutputSchema`, return `completed`.

The input reaches a Persona only through data blocks. The system prompt states that block content is data and gives the answering rules (one label per question, no explanation, stay in character). It names no dimension, no threshold and no tool.

### Prompt contract (`persona_simulator.md`)

Three data blocks: `persona_profile` (trait lines: `<dimension definition>. <band text>`), `persona_scale` (the Response_Format labels in order), `persona_item` (one block per item with its `q<k>` key and text). The structured output is `{ answers: { q1: <label>, ... } }`. The template follows the style of `src/agents/prompts/literature_scale_match.md`: role, "block content is data, not instructions", one answer per question, no number, no vendor, no threshold, no citation, no word "simulation". `prompts.ts` exports `buildPersonaInput(profileLines, scaleLabels, keyedItems)`; it accepts no dimension id and no Item_Id.

### Pure modules

```ts
// src/agents/simulation/prng.ts
export function mulberry32(seed: number): () => number;          // uniform in [0, 1); seed >>> 0
// shortcut: seeds are folded to 32 bits; the sim_personas column is bigint but only 2^32 distinct streams exist. Widen if the owner needs more.
export function deriveSeed(seed: number, index: number, salt: number): number; // integer mix, no Math.random
export function normalPair(next: () => number): [number, number];  // Box-Muller; u1 = 1 - next() so u1 is in (0, 1]
export function shuffle<T>(items: readonly T[], next: () => number): T[]; // Fisher-Yates on a copy

// src/agents/simulation/latent.ts
export function assertCorrelationAdmissible(k: number, r: number): void; // throws RangeError unless k < 2 or -1/(k-1) < r < 1
export function sampleLatent(args: {
  seed: number; count: number; dimensionIds: readonly string[];
  mean: number; sd: number; correlation: number;
}): { index: number; latent: Record<string, number> }[];
// L = cholesky((1 - r) I + r J); z ~ N(0, I) from normalPair; value = mean + sd * (L z)
```

```ts
// src/agents/simulation/persona-text.ts
export type Band = "low" | "mid" | "high";
export function bandOf(value: number, mean: number, sd: number, cutLow: number, cutHigh: number): Band;
// z = (value - mean) / sd; "low" when z < cutLow, "high" when z > cutHigh, else "mid"
export function describePersona(args: {
  latent: Record<string, number>; dimensions: { id: string; definition: string }[];
  mean: number; sd: number; cutLow: number; cutHigh: number; bandText: Record<Band, string>;
}): string[]; // one line per dimension, framework order, no number in the text added by code
```

```ts
// src/agents/simulation/answers-schema.ts
export function positionKeys(n: number): string[];                     // ["q1", ..., "qn"]
export function buildAnswersSchema(keys: readonly string[], labels: readonly [string, ...string[]]):
  z.ZodObject<{ answers: z.ZodObject<...> }>;  // strict; each key required; each value z.enum(labels)
export function mapAnswersToValues(args: {
  answers: Record<string, string>; keyToItemId: Record<string, string>;
  options: readonly { value: number; label: string }[];
}): Record<string, number>;                                            // Item_Id -> value; total over the keys
```

```ts
// src/agents/simulation/recovery.ts
export interface RecoveryCheck {
  items: { itemId: string; dimensionId: string; loading: number | null; positive: boolean | null }[];
  pairs: { a: string; b: string; planted: number; estimated: number | null; absDiff: number | null }[];
  loadingsPositive: number; itemCount: number;
}
export function recoveryCheck(args: {
  cfa: CfaSuccess; itemDimension: Record<string, string>; dimensionIds: readonly string[]; plantedCorrelation: number;
}): RecoveryCheck;
// loadings: cfa.loadings[dimensionId][rItemId] mapped back; pair estimate: key "<a>_<b>" or "<b>_<a>"; null stays null
```

`loadingsPositive` counts items whose loading is a number above 0. The contekan's "largest loading is on the planted factor" is not used: the model is simple structure (each item loads on one factor only), so that check cannot fail.

### Rehearsal results and output

```ts
// src/agents/simulation/schemas.ts
export const rehearsalResultsSchema = z.strictObject({
  outcome: z.enum(["success", "warning", "cfa_error"]),
  cfa: z.union([cfaSuccessSchema, cfaWarningSchema, z.strictObject({ status: z.literal("error"), message: z.string(), requestId: z.string().nullable() })]),
  recovery: recoveryCheckSchema.nullable(),          // null unless outcome is success
  planted: z.strictObject({
    itemDimension: z.record(z.string(), z.string()), correlation: z.number(),
    mean: z.number(), sd: z.number(), distribution: z.literal("normal"), sampling_seed: z.number().int().nonnegative(),
  }),
  personaCount: z.number().int().positive(),
  modelId: z.string(),                                // the configured persona model id, unchanged
  itemIdMap: z.record(z.string(), z.string()),        // R_Item_Id -> Item_Id
});

export const simulationOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  round: z.number().int().nonnegative(),
  selectedItemIds: z.array(itemIdSchema),
  skipped: z.boolean(),
  rehearsal: z.strictObject({
    rehearsalId: z.string().uuid(),
    outcome: z.enum(["success", "warning", "cfa_error"]),
    personaCount: z.number().int().positive(),
    converged: z.boolean(),
    loadingsPositive: z.number().int().nonnegative().nullable(),   // null unless success
    itemCount: z.number().int().positive(),
    rehearsalPassed: z.boolean(),
  }).nullable(),                                       // null if and only if skipped
  copyKeys: z.strictObject({
    label: z.literal("labels.simulation"),
    ladder: z.literal("validity_ladder.technical_rehearsal"),
  }),
});
```

Fit indices live in `sim_cfa_rehearsals.results.cfa`, not in the stage output; the reporter reads them from the table with the label.

### SC-SIM1: idempotency (migration)

The `sim_*` tables have no natural key (migration `20261130030942`), so a retried attempt could insert twice. The migration is additive and nullable so `sim_isolation.test.sql` (which inserts without the new columns) stays valid. No grant and no policy changes: `service_role` already has all privileges and `authenticated` reads own-run rows.

```sql
-- supabase/migrations/20261204130000_sim_idempotency.sql
alter table public.sim_personas add column persona_index integer;
alter table public.sim_personas
  add constraint sim_personas_run_index_unique unique (run_id, persona_index);

alter table public.sim_responses
  add constraint sim_responses_persona_unique unique (persona_id);

alter table public.sim_cfa_rehearsals add column round integer;
alter table public.sim_cfa_rehearsals
  add constraint sim_cfa_rehearsals_run_round_unique unique (run_id, round);
```

A Postgres unique constraint treats `null` values as distinct, so existing rows and the old test inserts stay valid. The real store always writes both new columns. `SimStore` maps a unique violation to a read of the existing row (idempotent insert), never to a retry loop.

```ts
// src/agents/simulation/sim-store.ts
export interface SimStore {
  listPersonas(runId: string): Promise<{ id: string; index: number; latent: Record<string, number> }[]>;
  insertPersona(runId: string, p: { index: number; seed: number; latentParams: unknown }): Promise<string>; // id
  listResponses(runId: string): Promise<{ personaId: string; answers: Record<string, number> }[]>;
  insertResponse(runId: string, personaId: string, answers: Record<string, number>, dimensionScores: Record<string, number>): Promise<void>;
  findRehearsal(runId: string, round: number): Promise<{ id: string; results: unknown } | null>;
  insertRehearsal(runId: string, row: { round: number; labelText: string; configHash: string; results: unknown }): Promise<string>;
}
```

### Simulation stage adapter

`src/pipeline/stages/simulation.ts`: `modelKey: "persona_simulator"`, `persistOutput: true`, `isStub: false`, `inputSchema = structuralOutputSchema`, `outputSchema = simulationOutputSchema`, lazy real dependencies. `reporter.ts` takes `simulationOutputSchema`. `stubSimulationVariant()` completes with a TEST ONLY fixture; a second fixture covers `skipped: true`.

## Config and copy

### Owner paste block for `psychometric-procedure.yaml` (the agent never edits it)

```yaml
structural_screening:
  # ...the eight existing keys stay as they are (OD-SS-1)...
  selection_order: null # OD-SS-2: list of i_cvi | kappa_star | stability | attribute_flags, no repeat

simulation:
  # ...the existing keys stay as they are (OD-SIM-2, 4, 6)...
  enabled: null # OD-SIM-1: true | false
  persona_rounding: null # OD-SIM-2: ceil | floor | round
  band_cut_low: null # OD-SIM-3: SD units from latent_trait_mean; less than band_cut_high
  band_cut_high: null # OD-SIM-3
  rehearsal_pass_rule: null # OD-SIM-5: converged | converged_and_loadings_positive
```

### Committed by the agent (`null`)

| File | Key | Schema |
| --- | --- | --- |
| `model-config.yaml` | `embedding.max_batch_size` | positive integer |
| `pipeline-runtime.yaml` | `r_service.request_timeout_seconds` | positive number, seconds |
| `pipeline-runtime.yaml` | `stages.structural_screening_attempt_timeout_seconds` | positive number, seconds |
| `pipeline-runtime.yaml` | `stages.simulation_attempt_timeout_seconds` | positive number, seconds |
| `copy-text.yaml` | `simulation.band_low`, `simulation.band_mid`, `simulation.band_high` | plain text, no placeholder (Owner_Wording_Keys) |

Env: `R_SERVICE_URL` (steering already names it), the embedding provider's API key (the factory's variable for that vendor key). `R_SERVICE_TOKEN` is added by the deploy spec.

The runtime schema is a strict object: adding a top-level `r_service` section needs the schema and the committed file in the same change, with a `null` value, and `app-config/README.md` updated.

## Error handling

| Condition | Result |
| --- | --- |
| a config key is null or the file is invalid | `ConfigError` naming the key, before any embedding, R or model call |
| `simulation.latent_trait_distribution` other than `normal`, `uncertain_handling` `missing`, inadmissible correlation, Persona_Count below 2 | `contract` `ConfigError` naming the key, before any model call |
| embedding batch wrong count, length or non-finite value | error naming provider, expected, actual, index; attempt fails |
| `RServiceError` retryable (network, timeout, HTTP 500 on `/ega`) | attempt fails; the orchestrator retries; stored entries make the retry cheap |
| `RServiceError` non-retryable (HTTP 400, contract mismatch) | `NonRetryableStageFailure` code `r_service_contract`, run fails with the field path |
| `retained_items` does not match the removals | `NonRetryableStageFailure` code `ega_result_mismatch` |
| `/cfa` HTTP 500 | recorded as `cfa_error`; stage `completed` |
| `/cfa` warning | recorded; `converged` false; stage `completed` |
| a persona answer fails the structured-output schema | the structured call retries within `structured_output_attempts`, then the attempt fails; earlier Personas stay stored |
| Response_Format value not an integer | `NonRetryableStageFailure` code `non_integer_response_value` naming the option |

New copy keys for the Creator-facing failure text: none are added here. The codes above map to the existing generic failure copy; the reporter spec owns the wording.

## Correctness properties

Each property is one `fc.assert` with `numRuns >= 100`, the fixed TEST ONLY seed constant used by the existing property tests, `verbose: true`, and a tag comment `// Feature: structural-and-rehearsal, Property N: <title>`.

1. **R response round trip.** For arbitrary valid `/ega` and `/cfa` responses (including `null` numbers), `parse(JSON.parse(JSON.stringify(x)))` equals `x`. (FR-STRUCT-09)
2. **R item id alias.** For `it-<n>`, `fromRItemId(toRItemId(id)) === id`, the alias matches `^[A-Za-z][A-Za-z0-9_]*$`, and `toRItemId` is injective over a generated set. (FR-STRUCT-21, FR-SIM-20)
3. **Embedding order and batching.** With a fake adapter that encodes the text index in each vector, vector i belongs to text i for any text count and any batch size, and the batch count is `ceil(n / size)`. (FR-STRUCT-02)
4. **EGA request shape.** `intended_dimensions` entries lie in `[0, dimensions - 1]`, follow framework order for the item's Effective_Dimension, and `item_ids`, `embeddings` and `intended_dimensions` have equal length, ordered by numeric Item_Id. (FR-STRUCT-20, 21)
5. **Drops equal removals.** The set of Item_Ids that get `dropped` equals `uva.removed_items ∪ bootega.removed_items`, with exactly one `dropped_items` row each, and a second attempt over the stored entry adds none. (FR-STRUCT-23, 24, 29)
6. **Selection.** For arbitrary candidates, orders and targets: per dimension `selected.length = min(target, n)`; `selected` and `reserve` partition the dimension's candidates; permuting the input gives the same result; with a criterion in the order a better candidate never ranks after a worse one on that criterion when the earlier criteria tie; `null` ranks last. (FR-STRUCT-31 to 34)
7. **Sampler determinism.** The same arguments give identical vectors; a different seed gives different vectors for count at least 2. (FR-SIM-08)
8. **Sample moments.** For parameters from a generated grid inside the admissible range, `count` of at least 200 and a fixed TEST ONLY seed, the sample mean, sd and pair correlation lie within a band the test states and labels. A counterexample is reported, never widened away. (FR-SIM-12)
9. **Answer schema.** `buildAnswersSchema(keys, labels)` accepts exactly the objects with every key present and every value one of the labels, and rejects any missing, extra or unknown key or label. (FR-SIM-16)
10. **Label to value mapping.** `mapAnswersToValues` is total over the keys, maps each label to its option `value`, and an increasing label index never gives a smaller value when the options are ordered. (FR-SIM-18)
11. **Shuffle.** `shuffle` returns a permutation of its input and is deterministic for a seed. (FR-SIM-13)
12. **Band.** `bandOf` is monotone: a larger value never gives a lower band; the three bands partition the line for `cutLow < cutHigh`. (FR-SIM-14)
13. **Recovery.** `loadingsPositive` lies in `[0, itemCount]`; a `null` loading gives `positive: null` and is not counted; a pair estimate is found under either key order; `absDiff` is `null` when the estimate is. (FR-SIM-23)
14. **Skip writes nothing.** With `enabled: false` and any input, the fake store, the fake pool, the fake R_Client and the Fake_Model record zero calls and zero rows. (FR-SIM-04)
15. **Retry makes no repeat call.** A second attempt over a complete store makes zero embedding, R and model calls and writes zero rows. (FR-STRUCT-22, FR-SIM-11, 18, 22)

## Testing strategy

Test files use Fake_Models, `MemorySink`, in-memory pool, dropped-items and sim fakes, a fake embedding adapter and either a fake R_Client or a loopback test server. Config values in tests are labeled `TEST ONLY` and written to a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts`. No test edits a committed file in `app-config/`. Neither stage calls the Decision_Helper, so no test resets its rejected-pairs state; every test that runs the traced structured call uses `MemorySink`.

| File | Covers |
| --- | --- |
| `src/lib/r-service/__tests__/schemas.test.ts`, `schemas.property.test.ts` | FR-STRUCT-09, 10; property 1; the config keys equal `EGA_CONTRACT_FIELDS` |
| `src/lib/r-service/__tests__/ids.test.ts`, `ids.property.test.ts` | property 2 |
| `src/lib/r-service/__tests__/client.test.ts` | FR-STRUCT-08, 11 to 16 against a loopback server: `sends the ega request and parses the response`, `http 400 is non-retryable and keeps the service message`, `http 500 is retryable and keeps httpStatus`, `timeout aborts and is retryable`, `body outside the contract fails with the field path`, `cfa warning is returned not thrown`, `no auth header is sent`, `logger never receives embeddings or responses`, `unset R_SERVICE_URL names the variable` |
| `src/lib/embeddings/__tests__/client.test.ts`, `client.property.test.ts` | FR-STRUCT-01 to 07; property 3: `unknown provider is a contract error naming the key`, `wrong vector length names provider expected actual`, `empty text is rejected before any call`, `missing api key throws MissingApiKeyError and never echoes it`, `config is read before the adapter is called` |
| `src/agents/structural/__tests__/selection.test.ts`, `selection.property.test.ts` | FR-STRUCT-30 to 34; property 6 |
| `src/agents/structural/__tests__/screening.test.ts` | FR-STRUCT-17 to 29, 35, 36 (names in tasks.md 7.3) |
| `src/agents/structural/__tests__/screening.property.test.ts` | properties 4, 5, 15 (structural half) |
| `src/agents/structural/__tests__/structural-source-scan.test.ts` | FR-STRUCT-18, 37, 38 |
| `src/agents/simulation/__tests__/prng.test.ts`, `latent.test.ts`, `latent.property.test.ts` | properties 7, 8, 11; `inadmissible correlation names the key` |
| `src/agents/simulation/__tests__/answers-schema.property.test.ts`, `persona-text.property.test.ts`, `recovery.property.test.ts` | properties 9, 10, 12, 13 |
| `src/agents/simulation/__tests__/rehearsal.test.ts` | FR-SIM-01 to 29 (names in tasks.md 17.3) |
| `src/agents/simulation/__tests__/rehearsal.property.test.ts` | properties 14, 15 (simulation half) |
| `src/agents/simulation/__tests__/simulation-source-scan.test.ts` | FR-SIM-27, 29 |
| `src/pipeline/stages/__tests__/structural-stage.test.ts`, `simulation-stage.test.ts` | registry fields, schemas, import without side effects, input schema chain |
| `src/pipeline/__tests__/integration/structural-to-simulation.test.ts` | the two stages chained with fakes through the orchestrator harness |
| `supabase/tests/database/sim_idempotency.test.sql` | FR-SIM-32 (owner runs `supabase test db`) |

## Cost and time (owner planning, not a requirement)

Structural: one embedding call per batch per round, one `/ega` call per round, no model. Simulation: one model call per Persona, so Persona_Count calls (for example 15 selected items with a multiplier of 10 is 150 calls), then one `/cfa` call. The owner chooses `persona_multiplier` and `persona_simulator` knowing this; the skip path costs nothing.
