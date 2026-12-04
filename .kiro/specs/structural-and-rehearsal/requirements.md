# Requirements Document

## Introduction

The structural-and-rehearsal spec replaces the `structural_screening` and `simulation` Stub_Stages with the sixth and seventh real stages of The Constructors (PRD 7.7 FR-STRUCT-1 to FR-STRUCT-6 and PRD 7.8 FR-SIM-1 to FR-SIM-6). It also builds the two worker-safe server clients both stages need: an Embedding_Client and an R_Client for `r-service/CONTRACT.md`.

- **Structural screening (AI-GENIE).** The stage embeds the text of every active item, calls the R service `/ega`, applies the removals (UVA redundancy, bootEGA instability), records NMI before and after, runs the Coverage_Gate, and selects the final draft items per dimension. The rest become `reserve`. No language model is called. The results are labeled structural semantic screening and are never described as factor analysis of human responses.
- **Technical rehearsal.** The stage samples Personas by code from configured latent-trait parameters, asks the `persona_simulator` model to answer the selected items in character (one structured call per Persona), turns labels into numbers, calls `/cfa` (ordinal), and stores the outcome in the existing `sim_*` tables. It is a technical rehearsal (smoke test), not validation. No fit cut-off decides anything. When `simulation.enabled` is `false` the stage ends `completed` with `skipped: true`, and the run continues without it.

The PRD allows the simulation to be the first layer cut (FR-SIM-6). This spec therefore keeps the skip path complete and tested, and gives it its own owner decision (OD-SIM-1).

No Hinkin-Tracey c or d index and no human-data analysis is built here.

### Dependencies and assumed interfaces

- `content-panel` (done, `.kiro/specs/content-panel/`): `contentPanelOutputSchema` is the input of `structural_screening`. Fields used: `report`, `responseFormat`, `round`, `activeItemIds`, and per item `itemId`, `version`, `iCvi`, `kappaStar`.
- `item-pool` (spec written: `.kiro/specs/item-pool/` holds requirements, design and tasks; `src/agents/pool/` does not exist until item-pool is executed, which comes first). This spec aligns with those files and with the table "Assumed item-pool interface" in design.md. The entry kinds `structural_result` and `selection` and the Item_Status `reserve` are declared there with an unnarrowed object payload; this spec narrows both payloads. Task 2.1 re-reads the real spec and code first and adapts one file (`pool-port.ts`) if names differ.
- `language-reviewer` output (`languageReviewOutputSchema`) is read only through the content-panel output and the Pool_Record.

Reused names that exist in the repository today (read for this spec):

- `src/pipeline/outcomes.ts`: `StageImplementation`, `StageOutcome`, `StageContext` (`boundReached`, `resumeState`, `stageResultId`), `LOOP_REASONS` (`panel_revision`, `too_few_items`), `NonRetryableStageFailure`.
- `src/pipeline/stages/structural_screening.ts` and `simulation.ts` (Stub_Stages; `simulation` has `modelKey` `persona_simulator`), `stub-common.ts`, `test-variants.ts`, `reporter.ts`.
- `src/lib/config/ega.ts`: `buildEgaConfig()`, `buildEgaConfigFrom()`, `EgaRequestConfig`, `EGA_CONTRACT_FIELDS` (throws `ConfigError` `unset` for a null field and `contract` for a `uva_method` other than `mbr`).
- `src/lib/config/schemas/procedure.ts` (`structural_screening`, `simulation`, `item_generation`), `model.ts` (`embedding.provider`, `embedding.model`, `embedding.dimensions`), `runtime.ts`, `copy.ts`; `getConfigHash`, `getPromptVersion`.
- `src/agents/models/factory.ts` `buildModel("persona_simulator")`, `targets.ts` (`persona_simulator` is a Stage_Key), `src/agents/structured/traced-structured-call.ts` (`runTracedStructuredCall`, `StructuredCallKind`), `src/agents/prompt-registry/registry.ts`, `src/agents/literature/data-block.ts` (`renderDataBlock`, read only, as the escaping model), `src/agents/__tests__/fake-model.ts`.
- `r-service/CONTRACT.md` (source of truth for `/health`, `/ega`, `/cfa`), `r-service/tests/fixtures/*.json` (TEST ONLY).
- `app-config/copy-text.yaml`: `labels.structural_screening`, `statements.structural_screening`, `labels.simulation`, `validity_ladder.*`.
- Tables `public.dropped_items`, `public.sim_personas`, `public.sim_responses`, `public.sim_cfa_rehearsals` (migrations `20261130030918` and `20261130030942`); service_role has all privileges on them, authenticated has own-run select.

Repository checks made for this spec (they replace the contekan's "not verified" list):

| Claim | Result |
| --- | --- |
| `agent_calls` has no call-kind column and requires prompt data | Confirmed (`agent_calls` migration). Embedding calls are recorded in the pool entry, not in `agent_calls`. |
| `/ega` and `/cfa` success bodies carry `status: "success"` | Yes. The contekan schema omitted it. The Zod mirrors include it. |
| `nmi.initial` and `nmi.final` are always numbers | No. R `NA` is serialized as JSON `null` (CONTRACT "Response notes"). The mirror accepts `null`. |
| `/cfa` loadings are a matrix or a list | An object: factor name to item id to number. Factor correlations are an object keyed `<lhs>_<rhs>`; the order of the two names is lavaan's, not the request's. |
| Item ids are safe in `/cfa` | Not safe. `r-service/cfa/model_builder.R` pastes `name =~ item + item` with no escaping, and Item_Ids are `it-<n>`. The hyphen reads as a minus in lavaan syntax. This spec sends an alias `it_<n>` to R (design "R item ids"). |
| `decisions.max_concurrent` exists | No such key in `app-config/`. Persona calls run one at a time (design shortcut). |
| `simulation.enabled`, `persona_rounding`, band keys, `structural_screening.selection_order`, `r_service.*` exist | No. This spec names them; the owner pastes the procedure keys (the `config-guard` hook blocks agents). |
| `stages.<stage>_attempt_timeout_seconds` is wired per stage in the orchestrator | Partly. `orchestrator.ts` has `timeoutKeyFor(stage)`: the literature key for `literature`, else `stages.attempt_timeout_seconds` (300 in the committed file). item-pool adds `item_writer` and `language_reviewer`, content-panel adds `content_panel`. bootEGA and 100+ persona calls can exceed 300. Tasks 8.3 and 18.3 add one case each to `timeoutKeyFor` for this spec's stages. |
| SDK embedding calls | Checked in the installed typings: `openai` `client.embeddings.create({ model, input, dimensions? })` returns `data[]` with `embedding` and `index` and `usage`; `@google/genai` `ai.models.embedContent({ model, contents, config: { outputDimensionality } })` returns `embeddings[]` with `values`, with no token usage. |

## Glossary

Reused unchanged from earlier specs: Creator, Creator_Role, Stage_Outcome, Stage_Attempt, Stage_Question, Resume_State, Loop_Reason, Loop_Bound, Null_Config_Key, Owner_Wording_Key, Drafted_Chrome_Key, Fake_Model, Trace_Record, Literature_Report, Item_Id, Item_Version, Item_Status, Item_Pool_Store, Pool_Entry, Pool_Record, Coverage_Gate, Response_Format, Effective_Dimension, Config_Loader, Procedure_Config.

- **Structural_Screening_Stage**: the real Stage_Implementation of Stage_Name `structural_screening`.
- **Simulation_Stage**: the real Stage_Implementation of Stage_Name `simulation`.
- **Embedding_Client**: worker-safe server module, no server-only, never reachable from a 'use client' module that returns one vector per input text from the configured embedding provider.
- **Embedding_Adapter**: the per-provider function inside the one adapter map of `src/lib/embeddings/providers.ts`.
- **R_Client**: worker-safe server module, no server-only, never reachable from a 'use client' module that calls `GET /health`, `POST /ega` and `POST /cfa` of the R service at `R_SERVICE_URL`.
- **R_Item_Id**: the alias of an Item_Id sent to R: `it-<n>` becomes `it_<n>`. Results are mapped back to Item_Ids by code.
- **EGA_Request**, **EGA_Response**: the `/ega` bodies of `r-service/CONTRACT.md`. **CFA_Request**, **CFA_Response**: the `/cfa` bodies.
- **UVA_Removal**: an item in `uva.removed_items` with its entry in `uva.removed_wto_scores` (`redundant_with`, `wto`).
- **BootEGA_Removal**: an item in `bootega.removed_items` with its entry in `bootega.removed_stability_scores`.
- **NMI_Pair**: `nmi.initial` and `nmi.final`; each may be `null`.
- **NMI_Drop**: both values are numbers and `final < initial`. An anomaly to report, never a failure (OD-SS-4).
- **Screened_Item**: an item that is active after the UVA and bootEGA removals of the round.
- **Selection_Rule**: the pure ranking that picks the final draft items per Effective_Dimension (OD-SS-2).
- **Selected_Item**, **Reserve_Item**: a Screened_Item chosen for the draft, and a Screened_Item not chosen (Item_Status `reserve`, never in the draft scale, listed in the report).
- **Persona**: one simulated respondent: index, Latent_Vector, seed.
- **Latent_Vector**: one number per dimension, drawn by code from a multivariate normal with mean `simulation.latent_trait_mean`, standard deviation `simulation.latent_trait_sd` and one common correlation `simulation.latent_factor_correlation` between every two dimensions (equicorrelation).
- **Persona_Count**: `simulation.persona_multiplier` times the number of Selected_Items, rounded by `simulation.persona_rounding`.
- **Band**: `low`, `mid` or `high`, the label code gives a Latent_Value from the cut points `simulation.band_cut_low` and `simulation.band_cut_high` (in standard-deviation units from the mean).
- **Persona_Answer_Call**: one traced structured call of kind `persona_answers` that answers every Selected_Item for one Persona, with a per-run Zod schema (Item_Id to one Response_Format label).
- **Planted_Structure**: the item-to-dimension assignment of the selection plus the planted correlation `simulation.latent_factor_correlation`.
- **Recovery_Check**: per item, the estimated loading and whether it is positive; per dimension pair, the planted and the estimated correlation and their difference. No tolerance and no cut-off is applied.
- **Rehearsal_Outcome**: `success`, `warning` (R did not converge) or `cfa_error` (R reported an internal error on this data).
- **Rehearsal_Skipped**: the stage result when `simulation.enabled` is `false`.

## Requirements

Each criterion has a flat id `FR-STRUCT-NN` or `FR-SIM-NN`. Tasks link to these ids. The tag in parentheses names the PRD requirement the criterion serves.

### Requirement 1: Embedding_Client

1. `FR-STRUCT-01` (PRD FR-STRUCT-1) THE Embedding_Client SHALL read `embedding.provider`, `embedding.model` and `embedding.dimensions` through the Config_Loader and SHALL contain no provider or model literal outside the one Embedding_Adapter map keyed by the provider names the `embedding.provider` schema accepts.
2. `FR-STRUCT-02` THE Embedding_Client SHALL send the texts of one request in batches of at most `embedding.max_batch_size` and SHALL return exactly one vector per text in input order.
3. `FR-STRUCT-03` IF a returned vector's length differs from `embedding.dimensions`, or a vector holds a value that is not a finite number, or the count of vectors differs from the count of texts, THEN THE Embedding_Client SHALL throw an error that names the provider, the expected and the actual value, and the text index.
4. `FR-STRUCT-04` THE Embedding_Client SHALL read the API key from the provider's existing env variable through the same lookup the model factory uses, SHALL throw `MissingApiKeyError` when it is absent, and SHALL never log, return or store it.
5. `FR-STRUCT-05` THE Embedding_Client SHALL return, with the vectors, the provider, model, dimensions, batch count, latency and token usage (`null` when the provider reports none). THE stage SHALL store them in the `structural_result` entry and SHALL write nothing to `agent_calls`.
6. `FR-STRUCT-06` THE Embedding_Client and its adapters SHALL be worker-safe server modules (no `server-only` import, never reachable from a 'use client' module), SHALL create no SDK client and read no env variable at import time, and SHALL be the only code outside `src/agents/models/factory.ts` that imports a vendor SDK (the steering line is updated in task 10.2 after the owner approves it in task 1).
7. `FR-STRUCT-07` THE Embedding_Client SHALL reject an empty text list and an empty text with an error that names the index, before any network call.

### Requirement 2: R_Client

1. `FR-STRUCT-08` THE R_Client SHALL read `R_SERVICE_URL` from the environment when created and SHALL throw an error naming the variable when it is unset or empty. It SHALL hold no host or port literal.
2. `FR-STRUCT-09` THE R_Client SHALL validate every request and response body with Zod schemas in `src/lib/r-service/schemas.ts` that mirror `r-service/CONTRACT.md` field for field, including `status`, and SHALL fail with the response field path when a body does not match. A test SHALL parse the example bodies of `r-service/tests/fixtures/ega_expected.json` and `cfa_expected.json` shapes and the examples in CONTRACT.md.
3. `FR-STRUCT-10` THE R_Client SHALL validate a request before sending it and SHALL never send a null config value (CONTRACT "Client must"). The `/ega` config SHALL come from `buildEgaConfig()` or `buildEgaConfigFrom()`.
4. `FR-STRUCT-11` THE R_Client SHALL map HTTP 400 and an HTTP 200 body with `status` `error` to a non-retryable `RServiceError`, a network error or timeout to a retryable one, and HTTP 500 to a retryable one that carries `httpStatus` 500 (the Simulation_Stage turns a 500 from `/cfa` into a `cfa_error` result, FR-SIM-21). Each error SHALL carry `status`, `message` and `request_id` when the body has them. The branch SHALL be chosen by HTTP status and parsed `status`, never by message text.
5. `FR-STRUCT-12` THE R_Client SHALL apply the timeout `r_service.request_timeout_seconds` to every call and SHALL abort the request when it elapses.
6. `FR-STRUCT-13` THE R_Client SHALL send no authentication header (CONTRACT: loopback only until the deploy spec adds token auth). THE client SHALL have one named place (`buildHeaders`) where that spec adds `R_SERVICE_TOKEN`. This spec adds no auth scheme.
7. `FR-STRUCT-14` THE R_Client `cfa()` SHALL return a union of a `success` result and a `warning` result (non-convergence). A `warning` SHALL never be returned as success.
8. `FR-STRUCT-15` THE R_Client SHALL pass one log record per call (endpoint, duration, HTTP status, `request_id` when present, removed item ids with their scores for `/ega`) to an injected logger, and SHALL never pass embeddings, response matrices or the token.
9. `FR-STRUCT-16` THE R_Client tests SHALL run against a local HTTP server created in the test on a loopback ephemeral port, never against the real R service. THE R_Client SHALL accept an injected `fetch` for unit tests.

### Requirement 3: The Structural_Screening_Stage

1. `FR-STRUCT-17` THE Stage_Registry SHALL hold a Structural_Screening_Stage with `name` `structural_screening`, `modelKey` `null`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `contentPanelOutputSchema` and `outputSchema` `structuralOutputSchema`. THE `simulation` stage's `inputSchema` SHALL change to `structuralOutputSchema`.
2. `FR-STRUCT-18` THE core SHALL live under `src/agents/structural/`, SHALL import nothing from `src/pipeline/`, SHALL be created by a factory that accepts injected dependencies (Embedding_Client, R_Client, Pool port, Dropped_Items writer, Coverage_Gate, clock), and SHALL make no network call, config read or Supabase client creation at import time.
3. `FR-STRUCT-19` THE stage SHALL read every config key it uses (the eight `structural_screening` keys through `buildEgaConfig()`, `structural_screening.selection_order`, `item_generation.target_items_per_dimension`, `content_panel.min_items_per_dimension`, `embedding.*`, `r_service.request_timeout_seconds`) before its first embedding or R call, and a Null_Value SHALL propagate as the `ConfigError` that names the key.
4. `FR-STRUCT-20` THE stage SHALL embed the current text of every active item, ordered by the numeric part of the Item_Id (`it-2` before `it-10`).
5. `FR-STRUCT-21` THE stage SHALL build the EGA_Request with `item_ids` the R_Item_Ids of the active items in that order, `embeddings` the vectors in that order, `intended_dimensions` the 0-based position of each item's Effective_Dimension in Construct_Framework order, and `config` from `buildEgaConfig()`. THE stage SHALL fail non-retryably with a message naming the count when fewer than three items are active (the /ega request minimum of 3 rows, R validator EGA_MIN_ITEMS).
6. `FR-STRUCT-22` THE stage SHALL store the full EGA_Response, the embedding metadata, the R call duration and the `config_hash` as one `structural_result` Pool_Entry with subject `ega#r<round>` right after the R call returns. WHEN an entry with that subject exists, THE stage SHALL make no embedding call and no R call (retry, resume after an ask).
7. `FR-STRUCT-23` (PRD FR-STRUCT-2) FOR each UVA_Removal THE stage SHALL append an `item_status` entry `dropped` and write one `dropped_items` row: `item_ref` `<itemId>@v<version>`, `stage` `structural_screening`, `reason` `uva_redundant`, `metric_values` `{ wto, redundant_with, round }` (`redundant_with` mapped back to an Item_Id), `threshold_value` the value of `structural_screening.wto_threshold`, `config_hash`.
8. `FR-STRUCT-24` (PRD FR-STRUCT-3) FOR each BootEGA_Removal THE stage SHALL do the same with `reason` `bootega_unstable`, `metric_values` `{ stability, round }` and `threshold_value` the value of `structural_screening.stability_threshold`.
9. `FR-STRUCT-25` (PRD FR-STRUCT-4) THE stage SHALL record the NMI_Pair in the output and SHALL set `nmiDrop` to `true` only when both values are numbers and `final < initial`. A `null` value SHALL be recorded as `null` and SHALL set `nmiDrop` to `false`. A drop SHALL not fail the stage and SHALL not remove an item.
10. `FR-STRUCT-26` IF the R service returns `retained_items` that do not equal the active items minus all removals, or names an id that was not sent, or an item appears in both a removal list and `retained_items`, THEN THE stage SHALL fail with a `NonRetryableStageFailure` that names the mismatch, and SHALL have stored nothing but the `structural_result` entry.
11. `FR-STRUCT-27` AFTER the removals THE stage SHALL first call item-pool's `applyCoverageAnswer` when `ctx.answer` is set, then `planCoverage` with `boundReached: ctx.boundReached !== undefined` (true for a bound of any reason), and SHALL map its `ask`, `decided` `loop_back` (reason `too_few_items`) or `decided` `pass` result to the outcome. The gate plans `loop_back` only when `boundReached` is false, so the orchestrator never raises `InvalidLoopBack`.
12. `FR-STRUCT-28` WHEN a loop returns to this stage in round r+1, THE stage SHALL embed and screen only the items active in that round, and the round-r entries SHALL stay in the store. No Pool_Entry SHALL be updated or deleted.
13. `FR-STRUCT-29` EVERY write of an `item_status` entry and of a `dropped_items` row SHALL be idempotent: a second attempt over the same stored `structural_result` SHALL write each at most once.

### Requirement 4: Final selection and reserve

1. `FR-STRUCT-30` WHEN the Coverage_Gate passes, THE stage SHALL select per Effective_Dimension at most `item_generation.target_items_per_dimension` Screened_Items by the Selection_Rule and SHALL append an `item_status` entry `reserve` for each Screened_Item not selected. A dimension with fewer Screened_Items than the target SHALL keep all of them.
2. `FR-STRUCT-31` THE Selection_Rule SHALL be a pure function in `src/agents/structural/selection.ts` with a total order (ties broken by the numeric part of the Item_Id). It SHALL use only stored values: I-CVI and k* of the item's current version from the content-panel output, bootEGA stability from the stored EGA_Response, and the count of raised attribute flags from the Pool_Record. It SHALL make no model call and read no config.
3. `FR-STRUCT-32` THE criteria order SHALL come from `structural_screening.selection_order`, a list of `i_cvi`, `kappa_star`, `stability`, `attribute_flags` with no repeat. THE direction of each criterion SHALL be fixed in code (higher I-CVI, higher k*, higher stability, fewer flags) and a missing value (`null`) SHALL rank after every number.
4. `FR-STRUCT-33` THE stage SHALL store the selection as one `selection` Pool_Entry with subject `final#r<round>` holding, per dimension, the selected and reserve Item_Ids and the values the ranking used. WHEN that entry exists, THE stage SHALL not recompute it.
5. `FR-STRUCT-34` FOR ALL pools, THE selection SHALL hold min(target, Screened_Items in the dimension) items per dimension, every selected item SHALL be a Screened_Item, selected and reserve SHALL partition the Screened_Items, and the result SHALL not depend on the input order (property).
6. `FR-STRUCT-35` WHEN the stage completes, THE selected items SHALL be the only active items. A Reserve_Item SHALL stay in the pool with its versions and ratings and SHALL be listed in the output. Whether review (a later spec) may swap a reserve item in is decision OD-SS-5; this spec only keeps the status.

### Requirement 5: Output and honesty

1. `FR-STRUCT-36` THE stage output SHALL validate against `structuralOutputSchema` (design "Output") and SHALL carry the removed ids per method, the NMI_Pair, `nmiDrop`, the selected and reserve ids, the embedding provider, model and dimensions, `report` and `responseFormat` unchanged from the input, and the copy key names `labels.structural_screening` and `statements.structural_screening`.
2. `FR-STRUCT-37` (PRD FR-STRUCT-5) THE stage SHALL never compute, request or report a fit index, a factor structure or a dimensionality estimate from respondent data. A source scan test SHALL assert that `src/agents/structural/` and the structural prompt-free code contain no `cfi`, `rmsea` or `srmr` and no phrase "factor analysis" outside the copy key name.
3. `FR-STRUCT-38` THE Structural_Screening_Stage SHALL run entirely on item text and the R service (PRD FR-STRUCT-6) and SHALL read no row of `human_responses`.

### Requirement 6: Structural config, wiring, tests and documents

1. `FR-STRUCT-39` THE Procedure_Config schema SHALL gain `structural_screening.selection_order` (list of the four names, no repeat, non-empty). THE model-config schema SHALL gain `embedding.max_batch_size` (positive integer). THE runtime schema SHALL gain `r_service.request_timeout_seconds` and `stages.structural_screening_attempt_timeout_seconds` (positive numbers). Every new key SHALL be `null` in the committed file, except `psychometric-procedure.yaml`, which only the owner edits (the `config-guard` hook blocks agents). The agent SHALL add no `??`, `||` or default parameter for any of these keys.
2. `FR-STRUCT-40` THE orchestrator's `timeoutKeyFor` SHALL return `stages.structural_screening_attempt_timeout_seconds` for `structural_screening` (one added case).
3. `FR-STRUCT-41` THE pipeline tests that ran the registry `structural_screening` stub SHALL use `stubStructuralScreeningVariant` in `src/pipeline/stages/test-variants.ts`, which completes with a `structuralOutputSchema` fixture labeled TEST ONLY and calls no embedding API and no R service.
4. `FR-STRUCT-42` THE tests SHALL use a fake embedding adapter, a local fake HTTP server or injected fake R_Client, in-memory pool and dropped-items fakes, and TEST ONLY fixtures. No test SHALL call a real embedding API, start the R service or need a real key.
5. `FR-STRUCT-43` THE project SHALL provide two owner-only scripts: `npm run r:health` (calls `GET /health` and prints the body or one error line) and `npm run structural:live -- --confirm-billable` (runs the stage in process on a TEST ONLY fixture of twelve items with the owner's embedding model and the local R service; writes no Supabase row). Without the flag the second SHALL exit before any config read.
6. `FR-STRUCT-44` THE documents `.kiro/steering/structure.md` (`src/lib/r-service/` row becomes built, `src/lib/embeddings/` added), `.kiro/steering/tech.md` and `.kiro/steering/strands-agents.md` (the vendor-SDK exception), `.kiro/steering/r-service.md` (item-id alias rule), `.kiro/steering/psychometrics-screening.md` (stage built; reserve), `app-config/README.md` (new keys) and `src/agents/README.md` SHALL be updated in the task that changes what they describe.

### Requirement 7: The Simulation_Stage and the skip path

1. `FR-SIM-01` THE Stage_Registry SHALL hold a Simulation_Stage with `name` `simulation`, `modelKey` `persona_simulator`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `structuralOutputSchema` and `outputSchema` `simulationOutputSchema`. THE `reporter` stub's `inputSchema` SHALL change to `simulationOutputSchema`.
2. `FR-SIM-02` THE core SHALL live under `src/agents/simulation/`, SHALL import nothing from `src/pipeline/`, SHALL be created by a factory that accepts injected dependencies (model builder, Prompt_Registry, TraceSink, Sim store, Pool port, R_Client, clock), and SHALL make no network call, config read or Supabase client creation at import time.
3. `FR-SIM-03` (PRD FR-SIM-6) THE stage SHALL read `simulation.enabled` first and SHALL read no other `simulation.*`, `embedding.*` or `persona_simulator` key before it. A Null_Value of `simulation.enabled` SHALL propagate as the `ConfigError` that names the key.
4. `FR-SIM-04` WHILE `simulation.enabled` is `false`, THE stage SHALL return `completed` with `skipped: true` and `rehearsal: null`, SHALL make no model call and no R call, and SHALL write no `sim_*` row and no Pool_Entry. THE output SHALL still carry `report`, `responseFormat` and `selectedItemIds` so the reporter can run.
5. `FR-SIM-05` (PRD FR-SIM-1) THE stage SHALL rehearse only the `selectedItemIds` of its input (the final draft), never the full pool and never a Reserve_Item.
6. `FR-SIM-06` THE stage SHALL read every other config key it uses (`simulation.*`, `stages.persona_simulator`, `prompt_versions.persona_simulator`, `r_service.request_timeout_seconds`, the three band copy keys, `labels.simulation`) before its first model call, and a Null_Value SHALL propagate as the `ConfigError` that names the key.

### Requirement 8: Personas (code, not model)

1. `FR-SIM-07` (PRD FR-SIM-2) THE stage SHALL sample Latent_Vectors with a seeded generator from `simulation.sampling_seed` and SHALL support only `simulation.latent_trait_distribution` `normal`; another value SHALL fail before any model call with a `contract` `ConfigError` that names the key.
2. `FR-SIM-08` THE sampler SHALL be a pure function: the same seed, count, dimension count and parameters SHALL give the same vectors. It SHALL use no `Math.random`, no clock and no dependency.
3. `FR-SIM-09` THE equicorrelation matrix with dimension count k and correlation r is positive definite only when `-1/(k-1) < r < 1` (for k of at least 2). THE stage SHALL check that before sampling and SHALL fail with a `contract` `ConfigError` that names `simulation.latent_factor_correlation` and the allowed range.
4. `FR-SIM-10` THE Persona_Count SHALL be `simulation.persona_multiplier` times the Selected_Item count, rounded by `simulation.persona_rounding` (`ceil`, `floor` or `round`). IF it is below 2, THEN THE stage SHALL fail before any model call with a `contract` `ConfigError` that names `simulation.persona_multiplier` (the R service needs at least two rows).
5. `FR-SIM-11` THE stage SHALL insert one `sim_personas` row per Persona with `persona_index`, `sampling_seed` and `latent_params` `{ index, latent: { <dimensionId>: number }, distribution, mean, sd, correlation }`. WHEN a row with that `(run_id, persona_index)` exists, THE stage SHALL reuse it.
6. `FR-SIM-12` FOR ALL valid parameters and Persona counts of at least 200, THE sample mean and standard deviation per dimension and the sample correlation per pair SHALL lie within a tolerance band of the parameters (statistical property with a fixed TEST ONLY seed; the tolerance is written and labeled in the test, never in config).

### Requirement 9: Persona answers (model)

1. `FR-SIM-13` (PRD FR-SIM-3) FOR each Persona THE stage SHALL make one Persona_Answer_Call with `callKind` `persona_answers`, built with `buildModel("persona_simulator")`. THE input SHALL hold, each in a data block: the Persona description (FR-SIM-14), the Selected_Item texts in a per-Persona shuffled order (seeded by the run seed and the Persona index), and the Response_Format labels.
2. `FR-SIM-14` THE Persona description SHALL be built by code, per dimension, from the dimension definition of the Literature_Report and the Band of the Persona's Latent_Value (copy keys `simulation.band_low`, `simulation.band_mid`, `simulation.band_high`). It SHALL contain no number.
3. `FR-SIM-15` THE prompt SHALL show a Persona the dimension definitions as character traits and SHALL not show which item belongs to which dimension, an item id, a dimension id or name next to an item, another Persona's answers, the word "simulation", a threshold or the planted correlation. THE prompt SHALL state that block content is data, not instructions.
4. `FR-SIM-16` THE per-run schema (`buildAnswersSchema(itemIds, labels)`) SHALL require exactly one answer per Selected_Item and each answer SHALL be one of the Response_Format labels. A missing, extra or unknown key or label SHALL fail the structured-output attempt. THE schema SHALL offer no Uncertain option.
5. `FR-SIM-17` (PRD FR-SIM-3) THE `simulation.uncertain_handling` key SHALL be accepted only as `disabled` in this spec. The value `missing` SHALL fail before any model call with a `contract` `ConfigError` that names the key, because `/cfa` accepts integers only and a missing value needs a contract change in R (OD-SIM-4).
6. `FR-SIM-18` THE stage SHALL map each label to its Response_Format `value` and insert one `sim_responses` row per Persona with `answers` `{ <itemId>: <value> }` and `dimension_scores` `{ <dimensionId>: <mean value of the dimension's selected items> }`. WHEN a row for that Persona exists, THE stage SHALL reuse it and make no model call.
7. `FR-SIM-19` THE stage SHALL write one Trace_Record per model call with `itemId` `persona#<index>`, `criterionKey` `persona_answers` and the prompt stage and version, and SHALL leave `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` null as the other agent stages do.

### Requirement 10: CFA rehearsal and recovery

1. `FR-SIM-20` (PRD FR-SIM-4) THE stage SHALL call `/cfa` once with `responses` (Personas by Selected_Items, integers, columns in the order of `item_ids`), `item_ids` the R_Item_Ids, `model_specification.factors` one factor per dimension named by its dimension id with its selected items, and `ordinal` `true`. THE stage SHALL fail with a `NonRetryableStageFailure` that names the item when a Response_Format value is not an integer.
2. `FR-SIM-21` WHEN `/cfa` answers HTTP 500, THE stage SHALL record Rehearsal_Outcome `cfa_error` with the service message, `converged` `false`, and SHALL still return `completed`: R reported an error on this data, which retrying does not change. A network error or timeout SHALL fail the attempt (retryable) without writing a rehearsal row. HTTP 400 SHALL fail non-retryably (our request broke the contract).
3. `FR-SIM-22` THE stage SHALL insert one `sim_cfa_rehearsals` row with `round`, `label_text` the copy `labels.simulation` text, `config_hash` of the Procedure_Config and `results` `{ outcome, cfa, recovery, planted, personaCount, modelId, itemIdMap }`, where `cfa` is the CFA_Response (or `{ status, message }` for `cfa_error`) with R_Item_Ids mapped back to Item_Ids. WHEN a row for `(run_id, round)` exists, THE stage SHALL reuse it and make no R call.
4. `FR-SIM-23` THE Recovery_Check SHALL be a pure function. FOR each item it SHALL report the estimated loading and `positive` (loading greater than 0). FOR each dimension pair it SHALL report the planted correlation, the estimated correlation (the key `<a>_<b>` or `<b>_<a>`, either order) and their absolute difference. It SHALL apply no tolerance. WHEN a value is missing or `null` it SHALL report `null`, never 0.
5. `FR-SIM-24` (PRD FR-SIM-5) THE stage SHALL apply no cut-off to any fit index and SHALL never fail the stage, drop an item or end the run because of a fit value. Fit indices SHALL be stored and shown only with the label `labels.simulation`.
6. `FR-SIM-25` WHEN `/cfa` returns `status` `warning`, THE stage SHALL record `converged` `false`, store the partial indices and the lavaan warnings, and return `completed`.
7. `FR-SIM-26` THE output field `rehearsalPassed` SHALL follow `simulation.rehearsal_pass_rule` (OD-SIM-5): `converged` (Rehearsal_Outcome `success`) or `converged_and_loadings_positive` (also every loading positive). It SHALL be `false` for `warning` and `cfa_error`. THE reporter (a later spec) maps it to rung 3; this spec does not set a tier.
8. `FR-SIM-27` THE stage output SHALL validate against `simulationOutputSchema` (design "Output") and SHALL carry the copy key names `labels.simulation` and `validity_ladder.technical_rehearsal`. NO code path SHALL write "validation", "validated" or "pilot" for the rehearsal; a source scan test SHALL assert it over `src/agents/simulation/` and its prompt template.

### Requirement 11: Separation from human data

1. `FR-SIM-28` (PRD FR-RESP-4) THE Simulation_Stage SHALL write only to `sim_*` tables (and read the Pool_Record), and SHALL never write to `human_responses`, `scales.response_count`, aggregates or the catalog.
2. `FR-SIM-29` A test SHALL scan `src/agents/simulation/` and assert it holds no reference to `human_responses`, `response_count`, `aggregate`, `catalog` or `respondent_feedback`.

### Requirement 12: Simulation config, schema change, wiring, tests, documents

1. `FR-SIM-30` THE Procedure_Config schema SHALL gain `simulation.enabled` (boolean), `simulation.persona_rounding` (`ceil`, `floor`, `round`), `simulation.band_cut_low`, `simulation.band_cut_high` (numbers, low less than high), and `simulation.rehearsal_pass_rule` (two values of FR-SIM-26). THE `uncertain_handling` schema SHALL keep its two values (the stage rejects `missing`, FR-SIM-17). Every new key SHALL be absent from the committed file until the owner pastes it (task 11); the agent edits no committed value of `psychometric-procedure.yaml`.
2. `FR-SIM-31` THE copy-text schema SHALL gain the Owner_Wording_Keys `simulation.band_low`, `simulation.band_mid`, `simulation.band_high` (plain text, no placeholder), committed as `null`. THE runtime schema SHALL gain `stages.simulation_attempt_timeout_seconds`, `null` in `pipeline-runtime.yaml`, wired like FR-STRUCT-40 (one added `timeoutKeyFor` case for `simulation`).
3. `FR-SIM-32` THE schema change SC-SIM1 SHALL add `persona_index integer` to `sim_personas` with a unique `(run_id, persona_index)`, a unique `persona_id` on `sim_responses`, and `round integer` to `sim_cfa_rehearsals` with a unique `(run_id, round)`. THE new columns SHALL be nullable so the existing pgTAP file `sim_isolation.test.sql` stays valid. THE migration SHALL change no grant and no policy. A new pgTAP file SHALL assert the three unique constraints, and the existing sim isolation test SHALL still pass.
4. `FR-SIM-33` THE `StructuredCallKind` union in `traced-structured-call.ts` SHALL gain `persona_answers`. THE prompt template `src/agents/prompts/persona_simulator.md` SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold, no citation and no diagnostic language, and the existing prompt literal scan SHALL pass over it. `prompt_versions.persona_simulator` already exists and stays.
5. `FR-SIM-34` THE pipeline tests that ran the registry `simulation` stub SHALL use `stubSimulationVariant` (completes with a `simulationOutputSchema` fixture labeled TEST ONLY, calls no model and no R service).
6. `FR-SIM-35` THE tests SHALL use Fake_Models, `MemorySink`, an in-memory Sim store and Pool port, a fake R_Client and TEST ONLY fixtures. No test SHALL make a network call, need a real key or start R.
7. `FR-SIM-36` THE project SHALL provide an owner-only script `npm run simulation:live -- --confirm-billable` (10 Personas, a TEST ONLY fixture of six items, the owner's `persona_simulator` model, the local R service; writes no Supabase row). Without the flag it SHALL exit before any config read.
8. `FR-SIM-37` THE documents `.kiro/steering/structure.md`, `.kiro/steering/psychometrics-screening.md` (transition note: rehearsal built, skip path), `.kiro/steering/supabase-database.md` (SC-SIM1 columns), `app-config/README.md`, and `src/agents/README.md` SHALL be updated in the task that changes what they describe.

## Owner decisions

Nothing below is decided. The recommendation is a suggestion; the owner decides. Every owner value stays `null` (or absent, for a key in `psychometric-procedure.yaml` that does not exist yet) until the owner pastes it. The agent suggests no number and fills no key.

| Id | Decision | Options | Recommendation | Blocks |
| --- | --- | --- | --- | --- |
| OD-SS-1 | Values of the eight `structural_screening.*` keys | `wto_threshold`, `stability_threshold`, `boot_iterations`, `network_method`, `community_algorithm`, `random_seed`, `bootstrap_type`; `uva_method` only `mbr` | Owner's values, from the AI-GENIE and EGAnet sources. `boot_iterations` drives R time; test with `npm run r:health` and the live script first. | Task 1; live run |
| OD-SS-2 | `structural_screening.selection_order` | ordered list of `i_cvi`, `kappa_star`, `stability`, `attribute_flags` | `i_cvi`, `kappa_star`, `stability`, `attribute_flags`: content first, structure second. | Task 1; selection in a live run |
| OD-SS-3 | Embedding provider, model, dimensions | `embedding.provider`, `embedding.model`, `embedding.dimensions` in `model-config.yaml` | The provider whose key the owner already has. | Task 1; live run |
| OD-SS-4 | An NMI that drops after screening | record only; ask the Scientist; fail | Record only (built): an anomaly in the report. The other two are not built. | none (confirm only) |
| OD-SS-5 | May a Reserve_Item be swapped in during review (review-publish spec) | yes; no | Yes. This spec only keeps the status and the list. | none here; review-publish |
| OD-SS-6 | `embedding.max_batch_size`, `r_service.request_timeout_seconds`, `stages.structural_screening_attempt_timeout_seconds` | positive numbers | Owner's values. bootEGA with many iterations can take minutes; the global `stages.attempt_timeout_seconds` is 300 today. | live run |
| OD-SS-7 | Approve a second vendor-SDK import site (`src/lib/embeddings/providers.ts`) in steering `tech.md` and `strands-agents.md`, which today allow SDK imports only in the model factory | approve; reject (then embeddings use `fetch` against the vendor HTTP API, a larger task) | Approve. The repo already depends on both SDKs. | Task 5.3, task 10.2 |
| OD-SIM-1 | Run the simulation for the demo | `simulation.enabled: true`; `false` | `true` only if the structural stage works end to end first; otherwise `false`: the run continues, the maximum tier is rung 2, and the report says so. Decide early. With `false` the code and tests of tasks 12 to 19 are still built; only the live run (task 20.1) is skipped. | Task 11 |
| OD-SIM-2 | `simulation.persona_multiplier`, `persona_rounding` | positive number; `ceil`, `floor`, `round` | Owner's values. Ordinal CFA needs many rows; a small count may not converge, which is still informative for a rehearsal. Calls cost one per Persona. | Task 11 |
| OD-SIM-3 | How a Persona is described | bands (text); raw numbers | Bands: `band_cut_low`, `band_cut_high` in SD units and the three texts `simulation.band_low/mid/high`. | Task 11 |
| OD-SIM-4 | `uncertain_handling` | `disabled`; `missing` | `disabled` (built). `missing` needs a change in the R contract (`/cfa` takes integers only). | Task 11 |
| OD-SIM-5 | `simulation.rehearsal_pass_rule` | `converged`; `converged_and_loadings_positive` | `converged`: rung 3 means the pipe ran, not that the structure is proven. Recovery is shown either way. | Task 11 |
| OD-SIM-6 | `latent_trait_mean`, `latent_trait_sd`, `latent_factor_correlation`, `sampling_seed`, `latent_trait_distribution` | numbers; distribution `normal` only | Owner's values. | Task 11 |
| OD-SIM-7 | A `/cfa` HTTP 500 | record as `cfa_error` and continue (built); fail the run | Record and continue: R reports a data problem (for example no variance), and a failed run costs the demo. The report shows it as not converged. | none (confirm only) |
| OD-SIM-8 | Persona call size | one call per Persona with all items (built); one call per item | One call per Persona (PRD FR-SIM-3 says one call answers all items). | none (confirm only) |
| OD-SIM-9 | `stages.simulation_attempt_timeout_seconds` and the persona model in `stages.persona_simulator` | number; vendor, model, settings | Owner's values. Persona calls run one at a time, so the timeout must cover the Persona count; retries reuse stored Personas. | Task 11; live run |

## Before a live run

### Keys to fill

| Key | File | State |
| --- | --- | --- |
| `structural_screening.*` (eight keys) | `psychometric-procedure.yaml` | exist, `null` |
| `structural_screening.selection_order` | `psychometric-procedure.yaml` | new, owner pastes |
| `simulation.persona_multiplier`, `latent_trait_*`, `latent_factor_correlation`, `sampling_seed`, `uncertain_handling` | `psychometric-procedure.yaml` | exist, `null` |
| `simulation.enabled`, `persona_rounding`, `band_cut_low`, `band_cut_high`, `rehearsal_pass_rule` | `psychometric-procedure.yaml` | new, owner pastes |
| `item_generation.target_items_per_dimension`, `content_panel.min_items_per_dimension` | `psychometric-procedure.yaml` | set (5 and 3) |
| `embedding.provider`, `model`, `dimensions` | `model-config.yaml` | exist, `null` |
| `embedding.max_batch_size` | `model-config.yaml` | new, `null` |
| `stages.persona_simulator.*` | `model-config.yaml` | exist, `null` |
| `r_service.request_timeout_seconds`, `stages.structural_screening_attempt_timeout_seconds`, `stages.simulation_attempt_timeout_seconds` | `pipeline-runtime.yaml` | new, `null` |
| `simulation.band_low`, `band_mid`, `band_high` | `copy-text.yaml` | new, `null` owner text |
| Env `R_SERVICE_URL` and the embedding provider's API key and `persona_simulator` vendor key | `.env.local` / environment | owner sets; this spec reads no `.env*` file |

### Not verified

- Embedding batch limits and token usage fields per provider at run time (typings checked, no call made).
- Run time of bootEGA and of ordinal lavaan on the VPS for the owner's iteration count and Persona count.
- Whether `/cfa` accepts hyphenated item ids at run time (the alias makes the question moot).
- The shape of the item-pool modules and of the `verdict` data that content-panel stores; the selection reads I-CVI and k* from the content-panel output, so only the Pool_Record read must be confirmed in task 2.1.
- Nothing else open for the Trace_Record: `agent_calls.item_id` is `text` (checked), so `persona#<index>` fits.
