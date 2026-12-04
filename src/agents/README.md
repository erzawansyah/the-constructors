# src/agents

Foundation for every agent stage: model construction, closed-choice decisions, structured output, tracing, prompt templates and a live smoke test. Stage agents are built on these modules; this folder holds no stage logic.

Every vendor, model id, temperature, token limit, timeout and attempt bound is read from `app-config/model-config.yaml` through the config loader. A `null` value stops the call with a `ConfigError` that names the key.

## Modules

| Path | Purpose |
| ---- | ------- |
| `models/factory.ts` | Model factory. `buildModel(key)`, `buildStageModel`, `buildJudgeModel` read a stage or judge entry from config and return a `BuiltModel`. It is the only file that imports provider classes (`VENDOR_KEY_MAP`). API keys are read from environment variables (`ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `OPENAI_API_KEY`); a missing key throws `MissingApiKeyError`. `apiKeySecretsForRedaction()` lists key values for log redaction. |
| `models/bounded-model.ts` | `BoundedModel` wraps a model with the configured timeout and throws `ModelTimeoutError`. |
| `models/targets.ts` | `STAGE_KEYS`, `StageKey`, `ModelTarget`, `BuiltModel`, `GenerationSettings`. |
| `decision/criterion.ts` | `Criterion` (one closed-choice question), `validateCriterion`, `CriterionError`, `UNCERTAIN_VALUE`. |
| `decision/decide.ts` | `decide(...)`: one forced-tool-choice decision call that writes a trace record. Returns a `DecisionResult` (including whether the fallback was used). Throws `DecisionFallbackError` or `TraceWriteError` on failure. |
| `decision/observe.ts` | `RecordingModel` observes the model stream; `isForcedToolChoiceRejection` recognises a provider reply that completed without calling the forced tool. |
| `decision/fallback.ts` | Fallback path (`buildFallbackSchema`, `fallbackInstruction`, `runFallback`) used only after a forced tool choice rejection. |
| `structured/structured-call.ts` | `runStructuredCall`: one bounded structured-output call. The attempt limit comes from `structured_output_attempts` in config. Throws `StructuredCallError`, including when the attempts limit stops the call. `interpretAgentResult` is the pure part. A completed `toolUse` stop with no tool block is retried within the same bound (see "Missing tool block"). |
| `trace/record.ts` | `traceRecordSchema`, `TraceRecord`, `TraceAnswer`, `traceAnswerToJson`. |
| `trace/sink.ts` | `TraceSink` interface, `MemorySink` (used by tests and the smoke test), `validateTraceRecord`, `TraceRecordInvalidError`. |
| `trace/row.ts` | `toAgentCallRow` maps a record to a database row (pure); `SupabaseSinkError`. |
| `trace/supabase-sink.ts` | `SupabaseSink` writes rows through an injected `AgentCallsClient`. |
| `prompt-registry/template.ts` | Pure template parsing and rendering: `parseTemplate`, `formatTemplate`, `listPlaceholders`, `renderBody`. |
| `prompt-registry/registry.ts` | `resolvePromptsDir` (option, then `PROMPTS_DIR`, then `src/agents/prompts`), `loadPrompt`, `renderPrompt`, `PromptTemplateError`. |
| `prompts/` | Runtime prompt templates, one file per prompt stage. |
| `smoke/plan.ts` | Pure planning and reporting: `collectSmokePlan`, `pairOutcome`, `selectExitCode`, `redactSecrets`, `formatPairReport`, `EXIT_CODES`. |
| `smoke/probes.ts` | `runDecisionProbe` and `runStructuredOutputProbe`. Prompts, input and schema are labeled `PROBE ONLY`. |
| `smoke/tool-use-drop-probe.ts` | Manual, billable probe for the missing tool block failure. Not run by tests or hooks. See "Missing tool block". |
| `smoke/main.ts` | `runSmoke(deps)` runs the whole smoke test with injected working directory, writer, model builder and clock; `realSmokeDeps()` supplies the real ones. No side effect at import time. |
| `smoke/live-smoke.ts` | Entry file run by `tsx`. It loads `smoke/main.ts` dynamically, sets `process.exitCode`, and maps a module-load failure to the setup error exit code. |
| `structured/tool-loop-call.ts` | `runToolLoopStructuredCall`: one tool-using structured-output loop bounded by the caller's turn limit (one model request per turn) and by `structured_output_attempts`. Also `FatalLatch` and `TracingLoopModel`. With `structured-call.ts`, the only files that construct an `Agent`. |
| `literature/` | The Literature_Stage. See "Literature stage". |
| `pool/` | Shared item pool: Item_Pool_Store (append-only log in `item_pool_entries`), record, coverage planner (`planCoverage`, `applyCoverageAnswer`), dropped-items writer and `renderPoolBlock`. See "Item pool and language review". |
| `item-writer/` | The Item_Writer_Stage. See "Item pool and language review". |
| `language-reviewer/` | The Language_Reviewer_Stage. See "Item pool and language review". |
| `content-panel/` | The Content_Panel_Stage. See "Content panel". |
| `__tests__/` | Unit, property and source-scan tests. |

## Running the smoke test

The smoke test makes real, billable calls to the configured providers. It is not part of `npm test` and never runs automatically.

1. Create `.env.local` in the workspace root from `.env.example` and fill in the API key variables of the vendors you configured. Never commit `.env.local`.
2. In `app-config/model-config.yaml`, set the values the targets you want to test need: `vendor`, `model`, `temperature`, `max_tokens` and `timeout_seconds` for each stage (or for every judge, for the content panel), plus the global `structured_output_attempts`. These are owner decisions; the script never fills them in.
3. Run:

   ```
   npm run smoke:models
   ```

The script reads `.env.local` itself, asks no questions, and creates no Supabase client. Targets with any undecided value are skipped and listed with the config keys that are still `null`. Targets that share the same vendor and model pair are called once; the later ones are listed as covered by the first. Every printed string has API key values replaced with `***`.

### Output per pair

For each called vendor and model pair the script prints one block:

- `Target`: the stage key, or `content_panel:<judge id>`, that was used for the call.
- `vendor` and `model`: the exact configured strings.
- `covers`: later targets with the same pair, or `none`.
- `decision`: `honored` (forced tool choice worked), `fallback` (the fallback path was used, including after a Provider_Rejection) or `failed`, followed by the `answer` and the `latency` in ms.
- `decision error`: the error text, only when the decision probe failed.
- `structured output`: `ok` or `failed`, with `latency` in ms.
- `structured output error`: the error text, only when that probe failed. An attempts-limit stop is `failed` and the text names `limitStructuredOutputAttempts`.
- `pair`: `succeeded` or `failed`. A pair fails when either probe failed. `fallback` counts as success. The structured output probe runs even when the decision probe failed. A model build error (unsupported vendor, missing API key) marks both probes `failed`.

After the blocks, the script lists the skipped targets with their null keys.

## Missing tool block

Rarely, the provider ends a response with stop reason `toolUse` but the Strands mapping yields no tool block, and the SDK throws "Model indicated toolUse but no tool use blocks found in message". `runStructuredCall` (which `decide()` fallback also uses) detects this by stream shape only, never by message text: the stream completed, the stop reason was `toolUse`, and the `RecordingModel` saw zero `toolUseStart` events (`isToolUseWithoutToolBlock`). A `ModelError` is never this failure.

- The detected failure counts as one failed attempt toward `structured_output_attempts`. The call retries until the number of provider requests reaches that bound (schema failures inside the SDK count against the same bound), then throws the usual attempts-limit `StructuredCallError` (`stopReason` `limitStructuredOutputAttempts`, `configKey` `structured_output_attempts`).
- Any other error is not retried.
- Each retried attempt is recorded. `runTracedStructuredCall` writes one extra Trace_Record per retry before the final record, with an `errorMessage` that names the missing tool use block. `decide()` still writes one record per call; its `errorMessage` lists the retry notes after the fallback message. `StructuredCallResult.retryNotes` and `StructuredCallError.retryNotes` hold the notes.
- `smoke/tool-use-drop-probe.ts` is a manual, billable probe that tries to reproduce the failure against the real provider and tallies the raw stream shapes. Run it only on purpose: `npx tsx --env-file-if-exists=.env.local src/agents/smoke/tool-use-drop-probe.ts --confirm-billable --rounds <n>`. A 50-call probe run saw no failure, so the retry is covered by Fake_Model tests (`__tests__/tool-use-drop.test.ts`) only.

## Rejected_Pair_Memory

When a forced-tool request fails with status 400 in the error or its `cause` chain (a Provider_Rejection; no message text is read), the Decision_Helper runs the Fallback_Path once and remembers the vendor and model pair for the rest of the process. Later decisions for that pair skip the forced call and go straight to the fallback. The memory is per process and is not persisted. In the smoke test, such a pair reports `decision: fallback`.

## Live interview script

`npm run interview:live -- --confirm-billable` runs the Interviewer in process against real config and real models, for "Sunday scaries" once as Scientist and once as Business. It makes billable calls, so it exits non-zero without `--confirm-billable`. Only the owner runs it: no test, hook or agent starts it.

## Literature stage

`src/agents/literature/` grounds the construct in published work. Its research loop runs through `runToolLoopStructuredCall`, bounded by `literature.max_iterations`.

| Path | Purpose |
| ---- | ------- |
| `tools/` | Literature_Tools: `openalex.ts`, `crossref.ts` and `semantic-scholar.ts` build requests and map responses; `http-client.ts` makes the calls; `tool-set.ts` exposes four `FunctionTool`s that validate their arguments inside the callback. `rate-limiter.ts` is the Rate_Limiter: it spaces the calls to each API by that API's `literature_tools.<api>.min_interval_seconds`. Timeouts and the result count per search also come from `literature_tools.*`. |
| `grounding.ts` | Grounding_Check: a pure function of the draft and the Research_Record. It checks that every statement cites works that a search tool actually returned, and reads no model or tool message text. |
| `research-store.ts` | Research_Store: persists the Research_Record in `literature_research_entries`, one row per tool call, draft, scale match or key-decision check. A resumed attempt reads it and does not search again. |
| `verification.ts`, `doi.ts` | DOI normalisation and the verified or unverified label of each cited work. |
| `literature.ts`, `research-loop.ts` | The stage core and the research loop. |

Undecided config values (`stages.literature.*`, `literature.*`, `literature_tools.*`, `stages.literature_attempt_timeout_seconds` and the owner wording keys) are listed in `app-config/README.md`. The API URLs and keys come from the environment variables in `.env.example`. Tool results and records hold no header, key, contact address or URL.

### Live literature script

`npm run literature:live -- --confirm-billable` runs the Literature_Stage against real config, real models and the real literature APIs. It makes billable calls and exits non-zero, before any config read or network call, without `--confirm-billable`. Only the owner runs it: no test, hook or agent starts it.

## Item pool and language review

| Path | Purpose |
| ---- | ------- |
| `pool/` | `pool-store.ts` and `record.ts` keep the pool as an append-only log; `coverage.ts` plans and applies the coverage questions; `dropped-writer.ts` writes `dropped_items` rows; `data-block.ts` renders untrusted text as data. |
| `item-writer/` | `item-writer.ts` generates items per indicator (resuming from stored counts), drops duplicates, revises and adds items; `plan.ts` computes the pool plan; `prompts.ts` loads the templates; `schemas.ts` holds the output schemas. Calls use `item_generation` and `item_revision`. A pool above the configured maximum returns `pool_too_large` before any call. |
| `language-reviewer/` | `reviewer.ts` runs one `decide()` per active flag decision key and one `language_trigger` call per raised flag; `flags.ts` is the flag registry; `limit.ts` is `runLimited`. An invalid active flag set returns `flag_config_invalid` before any call. |
| `prompts/` | `item_writer.md` owns the item-writing rules; `item_writer_examples.md`, `item_writer_revision.md`, `language_reviewer.md`, `language_trigger.md` and one `language_flag_<key>.md` per decision key. The steering file `psychometrics-item-writing.md` gives the reasons only. |

The keys these stages read are listed in `app-config/README.md`, under "Item pool and language review keys". A `null` key stops the stage with a `ConfigError` that names it.

### Live scripts

`npm run items:live -- --confirm-billable` and `npm run language:live -- --confirm-billable` run the Item_Writer_Stage and the Language_Reviewer_Stage against real config and real models. They make billable calls and exit non-zero without `--confirm-billable`. Only the owner runs them: no test, hook or agent starts them.

## Content panel

`src/agents/content-panel/` rates the pool with the configured Judges. Every Judge call goes through `decide()`. `content_panel` is a real pipeline stage; the registry stub is available as `stubContentPanelVariant()` in tests.

| Path | Purpose |
| ---- | ------- |
| `indices.ts` | Pure functions: `tally`, `iCvi`, `sCviAve`, `chanceAgreement`, `modifiedKappa`, `attainableICviValues`. |
| `verdict.ts`, `targets.ts` | `panelVerdict` (first failed criterion) and `comparisonTargets` (dimensions `d<i>`, orbiting constructs `oc<n>`). |
| `schemas.ts` | Rating payload and stage output schemas. The output holds `c` and `d` as `null`. |
| `prompts.ts`, `data-block.ts` | Input builders for `content_panel_relevance` and `content_panel_distinctiveness`, and `renderPanelBlock`. |
| `pool-port.ts` | The only importer of `src/agents/pool/*`: idempotent appends of ratings, verdicts, revision requests and drops. |
| `panel.ts`, `real-deps.ts` | The core and its real dependencies. |
| `live/live-panel.ts` | The live script. |

The new config keys (`content_panel.relevant_options`, `uncertain_rule`, `distinctiveness_mode`, `i_cvi_comparison`, `kappa_star_comparison`, `stages.content_panel_attempt_timeout_seconds` and the two copy keys) are listed in `app-config/README.md`. A `null` key stops the stage with a `ConfigError` that names it.

A failing item gets a `revision_request` and the stage returns `loop_back panel_revision`. Once `boundReached` is set, the stage drops failing items with a full `dropped_items` row and returns no `loop_back`.

### Live panel script

`npm run panel:live -- --confirm-billable` runs the core on a four-item test pool in memory with the owner's Judges. It makes billable calls, writes no Supabase row, and exits non-zero before any config read without `--confirm-billable`. Only the owner runs it: no test, hook or agent starts it with the flag.

## Structural screening
`src/agents/structural/` screens the pool on item text embeddings. This is structural semantic screening: an embedding network is not a factor analysis, and no response data is used. The embedding client and its provider adapters live in `src/lib/embeddings/`. R calls go through `src/lib/r-service/`, which sends item ids as `it_<n>` and maps them back.
| Path | Purpose |
| ---- | ------- |
| `screening.ts` | The core: embed, call `/ega`, record UVA and bootEGA removals, select, return the output. |
| `selection.ts` | Per-dimension selection in the configured `selection_order`; surplus items become `reserve`. |
| `schemas.ts`, `pool-port.ts`, `real-deps.ts` | Output schemas, the pool port and the real dependencies. |
Removed items get a full `dropped_items` row. Reserve items keep status `reserve` and are not dropped. The output carries `nmi.initial`, `nmi.final` and `nmiDrop`, true when the final NMI is lower than the initial one; report it as an anomaly. The keys are listed in `app-config/README.md`; a `null` key stops the stage with a `ConfigError` that names it.

## Simulation (technical rehearsal)
`src/agents/simulation/` rehearses the analysis code path on simulated respondents. This is simulation, not validation: the data lives only in the `sim_*` tables, is never counted as responses, never shown to respondents and never used for norms.
| Path | Purpose |
| ---- | ------- |
| `rehearsal.ts` | The core. Reads `simulation.enabled` first; `false` returns the skip output (`skipped: true`, `rehearsal: null`) before any other config read, model call or row. Otherwise it samples personas, collects answers, builds ordinal data, calls the R service and records the rehearsal. |
| `latent.ts`, `prng.ts`, `persona-text.ts` | Seeded latent trait and persona sampling by code, so the planted structure is known. |
| `prompts.ts`, `answers-schema.ts`, `data-block.ts` | Persona answer prompts (the `persona_simulator` model) and schema; item text reaches a prompt only as data. |
| `recovery.ts` | Compares estimated with planted loadings and correlations. No fit cut-off is a pass or fail verdict. |
| `sim-store.ts`, `pool-port.ts`, `schemas.ts`, `real-deps.ts` | Writes to `sim_personas`, `sim_responses` and `sim_cfa_rehearsals` (idempotent through the SC-SIM1 keys), the pool port, schemas and real dependencies. |
| `live/live-simulation.ts` | The live script. |
When the R service reports an error on the data, the outcome is `cfa_error`, recorded and not retried. Other outcomes are `success` and `warning`. The simulation keys and `stages.simulation_attempt_timeout_seconds` are listed in `app-config/README.md`; a `null` key stops the stage with a `ConfigError` that names it.

### Live simulation script
`npm run simulation:live -- --confirm-billable` runs the core on a six-item TEST ONLY in-memory pool with ten personas, the owner's `persona_simulator` model and the local R service. It makes billable calls, writes no Supabase row and exits with one line before any config read without `--confirm-billable`. Only the owner runs it: no test, hook or agent starts it with the flag.

## Reporter (report-and-review)
`src/agents/reporter/` builds the run report and the draft scale from stored results. It makes no model call, no network call and reads no respondent data (`__tests__/reporter-purity.test.ts` scans for this).
| Path | Purpose |
| ---- | ------- |
| `reporter.ts` | The core (`createReporterCore`). Dependencies: `loadSource`, `attachScale`, `clock`. Fails with `ReporterFailure` (`report_source_missing`, `report_no_items`); the stage adapter maps it to `NonRetryableStageFailure`. |
| `source.ts`, `pool-port.ts` | Source loader (every query filtered by the run, paged) and the only file that imports the item pool and literature modules. |
| `tier.ts`, `build-report.ts`, `build-scale.ts`, `schemas.ts`, `errors.ts` | Tier from evidence (never above 3), run report, draft scale, schemas, failure class. |
| `real-deps.ts` | Service-role client, pool store and the `attach_run_scale` RPC caller; created on the first run. |
The stage adapter is `src/pipeline/stages/reporter.ts` (`modelKey: null`, `persistOutput: true`).

## Exit codes

Defined as `EXIT_CODES` in `smoke/plan.ts`.

| Code | Name | Meaning |
| ---- | ---- | ------- |
| 0 | `allPassed` | At least one pair was called and every called pair succeeded. |
| 1 | `pairFailed` | At least one called pair failed (build error, provider error, timeout, failed fallback, attempts-limit stop, or no valid structured output). |
| 2 | `envFileMissing` | `.env.local` does not exist at the workspace root. |
| 3 | `nothingConfigured` | Every target was skipped because of an undecided value. Message: `Nothing is configured: every model target has an undecided value.` |
| 4 | `setupError` | A smoke module failed to load, `model-config.yaml` could not be loaded (for example a YAML syntax error), or `structured_output_attempts` is `null` (the message names the key). No probe call was made. |
