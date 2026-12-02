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
| `structured/structured-call.ts` | `runStructuredCall`: one bounded structured-output call. The attempt limit comes from `structured_output_attempts` in config. Throws `StructuredCallError`, including when the attempts limit stops the call. `interpretAgentResult` is the pure part. |
| `trace/record.ts` | `traceRecordSchema`, `TraceRecord`, `TraceAnswer`, `traceAnswerToJson`. |
| `trace/sink.ts` | `TraceSink` interface, `MemorySink` (used by tests and the smoke test), `validateTraceRecord`, `TraceRecordInvalidError`. |
| `trace/row.ts` | `toAgentCallRow` maps a record to a database row (pure); `SupabaseSinkError`. |
| `trace/supabase-sink.ts` | `SupabaseSink` writes rows through an injected `AgentCallsClient`. |
| `prompt-registry/template.ts` | Pure template parsing and rendering: `parseTemplate`, `formatTemplate`, `listPlaceholders`, `renderBody`. |
| `prompt-registry/registry.ts` | `resolvePromptsDir` (option, then `PROMPTS_DIR`, then `src/agents/prompts`), `loadPrompt`, `renderPrompt`, `PromptTemplateError`. |
| `prompts/` | Runtime prompt templates, one file per prompt stage. Empty until agent specs add them. |
| `smoke/plan.ts` | Pure planning and reporting: `collectSmokePlan`, `pairOutcome`, `selectExitCode`, `redactSecrets`, `formatPairReport`, `EXIT_CODES`. |
| `smoke/probes.ts` | `runDecisionProbe` and `runStructuredOutputProbe`. Prompts, input and schema are labeled `PROBE ONLY`. |
| `smoke/main.ts` | `runSmoke(deps)` runs the whole smoke test with injected working directory, writer, model builder and clock; `realSmokeDeps()` supplies the real ones. No side effect at import time. |
| `smoke/live-smoke.ts` | Entry file run by `tsx`. It loads `smoke/main.ts` dynamically, sets `process.exitCode`, and maps a module-load failure to the setup error exit code. |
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

## Rejected_Pair_Memory

When a forced-tool request fails with status 400 in the error or its `cause` chain (a Provider_Rejection; no message text is read), the Decision_Helper runs the Fallback_Path once and remembers the vendor and model pair for the rest of the process. Later decisions for that pair skip the forced call and go straight to the fallback. The memory is per process and is not persisted. In the smoke test, such a pair reports `decision: fallback`.

## Live interview script

`npm run interview:live -- --confirm-billable` runs the Interviewer in process against real config and real models, for "Sunday scaries" once as Scientist and once as Business. It makes billable calls, so it exits non-zero without `--confirm-billable`. Only the owner runs it: no test, hook or agent starts it.

## Exit codes

Defined as `EXIT_CODES` in `smoke/plan.ts`.

| Code | Name | Meaning |
| ---- | ---- | ------- |
| 0 | `allPassed` | At least one pair was called and every called pair succeeded. |
| 1 | `pairFailed` | At least one called pair failed (build error, provider error, timeout, failed fallback, attempts-limit stop, or no valid structured output). |
| 2 | `envFileMissing` | `.env.local` does not exist at the workspace root. |
| 3 | `nothingConfigured` | Every target was skipped because of an undecided value. Message: `Nothing is configured: every model target has an undecided value.` |
| 4 | `setupError` | A smoke module failed to load, `model-config.yaml` could not be loaded (for example a YAML syntax error), or `structured_output_attempts` is `null` (the message names the key). No probe call was made. |
