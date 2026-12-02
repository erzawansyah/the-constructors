# Design Document: agent-foundation

> **Superseded in part:** Requirement 5.11, the Provider_Error part of the Forced_Tool_Choice_Rejection glossary entry, test requirement 11.14, and the `ModelError` clause of Property 9 (including its sentence on a Provider_Error that rejects the forced tool choice) are superseded by Requirement 1 of `.kiro/specs/interviewer-agent/requirements.md`. Where this design describes a provider rejection of the forced tool choice as a failed call without a Fallback_Path call, follow that requirement.

## Overview

Agent-foundation is the shared base layer for every pipeline agent. It contains no pipeline agent. It provides:

- a **Model_Factory** (`src/agents/models/factory.ts`) that builds a Strands `Model` for a Stage_Key or a Judge id from `app-config/model-config.yaml`, wrapped in a timeout guard;
- a **Decision_Helper** (`src/agents/decision/decide.ts`) that asks one Criterion per call through `LLMDecisionModel`, returns the answer unchanged (including `Uncertain`), and falls back once to an `Agent` structured-output call when the provider ignores the forced tool choice;
- a **Trace_Record** type with a Zod schema, a `TraceSink` interface, a `MemorySink` and a `SupabaseSink` that writes one row per call to a new `agent_calls` table;
- a **Prompt_Registry** (`src/agents/prompt-registry/`) that loads versioned templates from `src/agents/prompts/` and checks each version against `prompt_versions`;
- a **Live_Smoke_Test** (`npm run smoke:models`, run with `tsx`) that makes two probes per fully configured (vendor, model) pair: one Decision_Probe through the Decision_Helper and one Structured_Output_Probe through an `Agent` with a `PROBE ONLY` Zod schema;
- a **Structured_Call_Helper** (`src/agents/structured/structured-call.ts`) that makes one bounded `Agent` structured-output call, with the retry bound read from the new config key `structured_output_attempts`; the Fallback_Path and the Structured_Output_Probe both go through it;
- four supporting changes: judge `max_tokens` / `timeout_seconds` in the config contract, the top-level `structured_output_attempts` key in the config contract (Requirement 17), the `agent_calls` migration with RLS and a pgTAP test, and corrections to `.kiro/steering/strands-agents.md` (see [Strands steering corrections](#strands-steering-corrections-requirement-16)).

No value in this design is a psychometric threshold, a loop bound, a vendor-to-stage mapping, a model id or a generation setting. Every such value, including the structured-output attempt bound, is read through the config loader and stops the call with `ConfigError` when it is `null`. The technical constants this design does fix (exit codes, test seeds, file names) are listed as design choices for the owner's review in [Design decisions](#design-decisions).

### Verification done for this design

| What                                                  | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install --save-exact @strands-agents/sdk@1.26.0` | Installed; `node_modules/@strands-agents/sdk/package.json` reports `1.26.0`. `package.json` now has `"@strands-agents/sdk": "1.26.0"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Peer packages of the three provider subpaths          | Required: the subpath `.d.ts` files import `@anthropic-ai/sdk`, `openai` and `@google/genai`, and the subpath `.js` files import them at runtime. Installed with `--save-exact`: `@anthropic-ai/sdk@0.137.0` (owner decision OQ-7), `openai@6.49.0`, `@google/genai@2.32.0` (see [D3](#d3-peer-package-versions)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm install --save-dev --save-exact tsx@4.23.15`     | Installed; `4.23.15` is npm's `latest` tag (`npm view tsx dist-tags`). `package.json` `devDependencies` now has `"tsx": "4.23.15"`; `npx tsx --version` prints `tsx v4.23.15`, `node v26.5.0`. npm reported that the `esbuild@0.28.2` postinstall script was not run (`allowScripts` policy); the platform binary `node_modules/@esbuild/win32-x64` is present and every probe below ran.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Type resolution                                       | A temporary probe file importing `LLMDecisionModel`, `Model`, `ModelError`, `Uncertain`, `AnthropicModel`, `GoogleModel` and `OpenAIModel` compiled under `tsc --strict` both with and without `--skipLibCheck` (exit 0). The probe was deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Runtime behaviour (first design draft)                | The same probe, run through Vite's module runner with a scripted fake `Model`, confirmed: a forced-tool answer returns `"yes"`; an `uncertain` answer returns an `Uncertain` instance with its reason; a text-only reply throws a plain `Error` (not a `ModelError`) with message `decision model returned no structured answers`; a `ModelError` subclass thrown inside `stream()` reaches the caller as the same subclass. Provider constructors run offline with a placeholder key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Node.js                                               | `v26.5.0` (meets `engines.node >= 22`). `process.loadEnvFile` exists; a missing file throws `ENOENT`; values already in the environment are not overwritten.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `tsx` resolves `@/` and extensionless imports         | Throwaway probe (deleted afterwards; `git status` shows no trace). `tmp-tsx-probe/entry.ts` imported `@/lib/config` (alias from `tsconfig.json` `paths`, `"@/*": ["./src/*"]`) and `./helper` (extensionless); `helper.ts` imported `@/lib/config/paths`. `src/lib/config/index.ts` itself re-exports through extensionless relative imports (`./errors`, `./files`, ...). `npx tsx tmp-tsx-probe/entry.ts` printed `getPromptVersion("interviewer") = "0.1.0"`, `PROMPT_STAGES.length = 8` and `resolveConfigDir() = <workspace>\app-config`. A second probe file placed inside `src/` (`src/__tsx_probe_inner.ts`, importing `@/lib/config`) was imported extensionless from outside `src/` and returned `getPromptVersion("reporter") = "0.1.0"`, so the alias also resolves for files under `src/`. The same run imported `Agent`, `LLMDecisionModel`, `Uncertain`, `StructuredOutputError`, `ModelError` from `@strands-agents/sdk` and the three provider classes from their subpaths (all `function`). Setting `process.exitCode = 3` gave shell exit code `3`. |
| `process.loadEnvFile` under `tsx`                     | Same probe: a temporary env file set `TSX_PROBE_A=from_file` (read back as `from_file`); a variable set before the call (`TSX_PROBE_B=preset`) kept its value; a missing file threw with `code === "ENOENT"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Why extensionless imports work under `tsx`            | `package.json` has no `"type"` field, so `tsx` runs `src/**/*.ts` as CommonJS and its patched CJS resolver tries TypeScript extensions (Context7 lookup 13). The `@strands-agents/sdk` package is `"type": "module"` and loads through Node's `require(esm)`, which the probe confirmed. Adding `"type": "module"` to `package.json` later would put `src/` under ESM rules, where `tsx` keeps Node's explicit-extension requirement; the smoke script would then need re-verification.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Research and API Sources

### Primary source: installed `.d.ts` files (SDK 1.26.0)

All paths are under `node_modules/@strands-agents/sdk/dist/src/`.

| Export (import path)                                                               | File                                                    | What this design relies on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Model`, `BaseModelConfig`, `StreamOptions` (`@strands-agents/sdk`)                | `models/model.d.ts`                                     | `Model<T>` is abstract with `updateConfig`, `getConfig`, `stream(messages, options)`; `modelId` getter; `streamAggregated` wraps every non-`ModelError` in `ModelError` and preserves `ModelError` subclasses. `BaseModelConfig` has `modelId`, `maxTokens`, `temperature`. `StreamOptions` has `cancelSignal`, `toolSpecs`, `toolChoice`, `structuredOutputSchema`.                                                                                                                                                                                                                                                             |
| `ModelStreamEvent`, `Usage`, `Metrics` (types, `@strands-agents/sdk`)              | `models/streaming.d.ts`                                 | Events `modelContentBlockStartEvent` (`start: { type: 'toolUseStart', name }`), `modelMessageStopEvent` (`stopReason`), `modelMetadataEvent` (`usage`, `metrics.latencyMs`). No event carries a provider-reported model id or version.                                                                                                                                                                                                                                                                                                                                                                                           |
| `StopReason` (type)                                                                | `types/messages.d.ts`                                   | Union including `'endTurn'`, `'toolUse'`, `'maxTokens'`, `'refusal'`, `'contentFiltered'`, `'guardrailIntervened'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `LLMDecisionModel`, `LLMDecisionModelOptions`                                      | `decisions/llm-decision-model.d.ts`                     | `new LLMDecisionModel({ model, systemPrompt })`; the constructor throws `TypeError` unless `model instanceof Model`; omitting `model` builds a Bedrock model, so the factory's model is always passed.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DecisionModel.ask`, `Question`, `Uncertain`, `DecisionResult`, `AskOptions`       | `decisions/decision-model.d.ts`, `decisions/types.d.ts` | `ask(state, questions, options?)`; `Question = { question, choices: 'boolean' \| readonly string[], uncertainty?: boolean \| {...} }`; `Uncertain` is a class with optional `reason` and `toJSON(): { uncertain: true; reason?: string }`; `DecisionResult.usage?` and `metadata: { latencyMs, providerName?, modelId?, probabilities?, confidence? }`; `AskOptions.cancelSignal`.                                                                                                                                                                                                                                               |
| `Agent`, `AgentConfig`, `InvokeOptions`, `InvokeLimits`, `AgentResult`             | `agent/agent.d.ts`, `types/agent.d.ts`                  | `AgentConfig.model`, `systemPrompt`, `tools`, `printer` (default `true`), `retryStrategy` (`null` or `[]` disables retries), `sandbox` (`false` opts out), `structuredOutputSchema?: z.ZodSchema` (`agent.d.ts` line 173); `agent.invoke(args: InvokeArgs, options?: InvokeOptions): Promise<AgentResult>` (line 621); `InvokeOptions.structuredOutputSchema`, `cancelSignal`, `limits?: InvokeLimits`; `InvokeLimits.structuredOutputAttempts?`; `AgentResult.stopReason`, `AgentResult.structuredOutput?`, `AgentResult.metrics?.accumulatedUsage`. See [Agent structured output in 1.26.0](#agent-structured-output-in-1260). |
| `StopReason` values for the agent loop                                             | `types/messages.d.ts` line 690                          | Includes `'limitStructuredOutputAttempts'`, `'limitTurns'`, `'cancelled'`, `'maxTokens'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ModelError`, `MaxTokensError`, `StructuredOutputError`                            | `errors.d.ts`                                           | Error classes used for classification. `StructuredOutputError extends Error` (line 189), not `ModelError`; documented as thrown when the model does not use the structured output tool even after being forced through `toolChoice`.                                                                                                                                                                                                                                                                                                                                                                                             |
| `AnthropicModel`, `AnthropicModelOptions` (`@strands-agents/sdk/models/anthropic`) | `models/anthropic.d.ts`                                 | `apiKey`, `modelId`, `maxTokens`, `temperature` (from `BaseModelConfig`), `clientConfig`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `OpenAIModel`, `OpenAIModelOptions` (`@strands-agents/sdk/models/openai`)          | `models/openai/index.d.ts`, `models/openai/types.d.ts`  | `api?: 'responses' \| 'chat'` (default `responses`), `apiKey`, `modelId`, `temperature`, `maxTokens`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GoogleModel`, `GoogleModelOptions` (`@strands-agents/sdk/models/google`)          | `models/google/index.d.ts`, `models/google/types.d.ts`  | `apiKey`, `modelId`, `params?: Record<string, unknown>`, `clientConfig`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Behaviour read from the compiled JavaScript next to these `.d.ts` files (same package, same version):

- **How `LLMDecisionModel` asks** (`decisions/llm-decision-model.js`): one direct `streamAggregated` call through the internal `ModelProxy`, with one structured-output tool and `toolChoice: { tool: { name } }`. Uncertainty is an extra `'uncertain'` enum value; the reason field exists only when uncertainty is allowed. `'boolean'` choices travel as `'true'` / `'false'` and come back as booleans.
- **How a forced-tool-choice rejection surfaces:** when `stopReason !== 'toolUse'` or the reply has no `toolUseBlock` for the forced tool, `_ask` throws `new Error('decision model returned no structured answers')`, a plain `Error` with no dedicated class. A provider that rejects `tool_choice` with an HTTP error surfaces as a `ModelError` from the provider instead (see [D6](#d6-forced_tool_choice_rejection)).
- **What metadata it reports:** `_ask` returns `metadata: { latencyMs }` only. `latencyMs` is `metadata.metrics.latencyMs` from the provider, or the SDK's own wall-clock measurement. `providerName` and `modelId` are never set by `LLMDecisionModel` in 1.26.0. `usage` is set when the provider reports it.
- **No strict tool mode for the three providers:** `strictTools` exists only on `BedrockModel`. `AnthropicModel`, `OpenAIModel` and `GoogleModel` expose no strict option in 1.26.0 (the OpenAI Responses adapter sends `strict: null`). The SDK validates every answer with Zod after the call.
- **GoogleModel ignores `temperature` and `maxTokens` from `BaseModelConfig`:** `google/model.js` never reads them; it spreads `params` into the `@google/genai` `GenerateContentConfig`. The factory therefore passes `params: { temperature, maxOutputTokens }` for this vendor.
- **AnthropicModel and the sampling parameters:** with `@anthropic-ai/sdk` 1.x the provider sends API version `2026-10-21` and throws locally (`temperature ... not supported by Anthropic API version`) whenever `temperature` is set. With 0.x it sends `2023-06-01`, which accepts `temperature` at the API-version level (`anthropic.js`: `SAMPLING_PARAMS_REMOVED_VERSION = '2026-10-21'`, `sdkDefaultApiVersion()` returns `2023-06-01` when the installed `@anthropic-ai/sdk` version starts with `0.`, `_rejectRemovedSamplingParams` is called from the request builder). On `2023-06-01` the newest models of that vendor still reject any non-default temperature (owner statement, OQ-7); such a rejection is a Provider_Error of the call. See [D3](#d3-peer-package-versions).
- **`LLMDecisionModel` sends no `structuredOutputSchema`** (`llm-decision-model.js`, `_ask`): the stream options are `systemPrompt`, `toolSpecs`, `toolChoice` and `cancelSignal` only. The Anthropic provider's internal structured-output mechanism switching (`_structuredOutputMechanism`, `_recordRejectedMechanism`, keyed on `options.structuredOutputSchema`) therefore never runs for a decision call, and an HTTP rejection of the forced tool choice reaches the Decision_Helper as a `ModelError` (Requirement 5.11).

### Agent structured output in 1.26.0

Sources: `agent/agent.d.ts`, `types/agent.d.ts`, `errors.d.ts`, `types/messages.d.ts`, and the compiled `agent/agent.js` of the same package.

**How it is invoked.** `new Agent({ model, systemPrompt, tools: [], printer: false, retryStrategy: null, sandbox: false })`, then `agent.invoke(input, { structuredOutputSchema: schema, limits })`. `InvokeOptions.structuredOutputSchema` overrides the constructor schema for that one call; the design passes the schema per call so one `Agent` construction pattern serves both the Fallback_Path and the Structured_Output_Probe. The validated value is `AgentResult.structuredOutput` (typed `z.output<z.ZodType>`, so the design parses it again with the same schema to get a typed value).

**What the loop does** (`agent.js`, the cycle around `_invokeModel` and `_resolveTextTurn`):

1. The first model call carries the structured-output tool in `toolSpecs` without forcing it.
2. If the model calls the tool with valid input, the loop ends with `structuredOutput` set.
3. If the model replies with text only, the reply is dropped and the next model call forces the tool (`toolChoice: { tool: { name: STRUCTURED_OUTPUT_TOOL_NAME } }`) and passes `structuredOutputSchema` to the model. For the Anthropic provider this enables its internal mechanism switching after an HTTP 400 (SDK code, not this project's code).
4. If the forced call again returns text only, `_structuredOutputFromForcedText` tries to parse that text as JSON against the schema. On failure it throws `StructuredOutputError`, unless `limits.structuredOutputAttempts` is set.
5. If the model calls the tool with invalid input, the tool returns an error result and the loop continues with another model call.

**How failure surfaces.**

| Case                                                                  | Without `limits.structuredOutputAttempts`                                                              | With `limits.structuredOutputAttempts` set                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Forced retry returns unparseable text                                 | throws `StructuredOutputError` (extends `Error`)                                                       | failure counted; at the limit the call returns `stopReason: 'limitStructuredOutputAttempts'` and no `structuredOutput` |
| Tool called with invalid input, repeatedly                            | no bound: the loop keeps calling the model (`InvokeLimits` doc: "when omitted, retries are unbounded") | counted; at the limit, same result as above                                                                            |
| Provider error, timeout (`ModelTimeoutError`), network error          | throws a `ModelError` subclass                                                                         | same                                                                                                                   |
| Any other result without `structuredOutput` (for example `cancelled`) | returns an `AgentResult` without `structuredOutput`                                                    | same                                                                                                                   |

The design treats every case as failure: a thrown error, or a returned result whose `structuredOutput` is missing or fails the schema. Because the unbounded case would let one Fallback_Path call or one Structured_Output_Probe make an unbounded number of model requests, every call passes `limits: { structuredOutputAttempts: <value of structured_output_attempts> }`. The value is a loop bound, so it is an owner decision held in `app-config/model-config.yaml` (owner decision OQ-10, Requirement 17); this design chooses no value. With the limit set, the "unparseable forced text" and "repeated invalid tool input" rows both end as an Attempts_Limit_Stop (`stopReason: 'limitStructuredOutputAttempts'`, no `structuredOutput`).

### Secondary source: Context7 lookups

| #   | Library id                                                                         | Query                                                                                                  | What it settled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | resolve: "Strands Agents TypeScript SDK"                                           | LLMDecisionModel ask Uncertain forced tool choice TypeScript                                           | Library id `/strands-agents/sdk-typescript` (High reputation).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2   | `/strands-agents/sdk-typescript` (version 1.26.0 requested)                        | AnthropicModel OpenAIModel GoogleModel constructor options apiKey modelId temperature maxTokens params | Context7 has no 1.26.0 index and served current docs. Confirmed provider classes come from subpaths and accept `modelId` and `apiKey`. Nothing on GoogleModel's `params`.                                                                                                                                                                                                                                                                                                                                                                                             |
| 3   | `/strands-agents/sdk-typescript`                                                   | Agent structuredOutputSchema zod invoke structuredOutput StructuredOutputError                         | Confirmed `structuredOutputSchema` on `Agent`, `result.structuredOutput`, and `StructuredOutputError` when validation fails after the SDK's retries.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 4   | `/strands-agents/sdk-typescript`                                                   | LLMDecisionModel ask questions choices Uncertain result metadata modelId providerName                  | No decision-model documentation returned. The `.d.ts` files are the only source for `LLMDecisionModel`.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 5   | `/strands-agents/docs`                                                             | TypeScript decision model LLMDecisionModel Uncertain choices uncertainty false                         | No decision-model page. Confirmed a custom provider extends `Model` and implements `stream`, `updateConfig`, `getConfig` (the basis of `BoundedModel`, `RecordingModel` and the Fake_Model).                                                                                                                                                                                                                                                                                                                                                                          |
| 6   | resolve: "Anthropic TypeScript SDK"                                                | client timeout option and tool_choice forced tool                                                      | Library id `/anthropics/anthropic-sdk-typescript`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 7   | `/anthropics/anthropic-sdk-typescript` (version 0.137.0 requested; 0.132.1 served) | client timeout option and anthropic-version header; temperature parameter support                      | Request options accept an abort `signal`. Nothing on the sampling-parameter removal; that fact comes from the SDK's `anthropic.js`.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 8   | resolve: "OpenAI Node.js SDK", then "openai-node"                                  | client timeout option / tool_choice function                                                           | No openai-node library was offered; `/websites/developers_openai_api` chosen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 9   | `/websites/developers_openai_api`                                                  | Responses API tool_choice forcing a specific function, and temperature, max_output_tokens              | A specific function is forced with `{ type: "function", name }`, which matches `responses-adapter.js`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 10  | resolve: "Google Gen AI JavaScript SDK"                                            | httpOptions timeout and functionCallingConfig allowedFunctionNames                                     | Library id `/websites/googleapis_github_io_js-genai`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 11  | `/websites/googleapis_github_io_js-genai`                                          | GenerateContentConfig temperature maxOutputTokens and httpOptions timeout                              | `GenerateContentConfig` has `temperature` and `maxOutputTokens`, which is where GoogleModel's `params` land. `HttpOptions.timeout` is in milliseconds (not used; see [D5](#d5-timeouts)).                                                                                                                                                                                                                                                                                                                                                                             |
| 12  | resolve: "tsx"                                                                     | tsx TypeScript runner tsconfig paths alias resolution                                                  | Library id `/privatenumber/tsx` (High reputation, docs tagged `v4.23.15`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 13  | `/privatenumber/tsx` (version 4.23.15 requested and served)                        | tsconfig paths support and extensionless relative imports; which tsconfig is used                      | `tsconfig.json` is detected from the current working directory (override with `--tsconfig`), so `npm run` from the workspace root uses the root `tsconfig.json` and its `paths`. The patched CommonJS resolver tries TypeScript extensions for TypeScript parents; under ESM, tsx keeps Node's explicit-extension rule (listed as a non-goal). Node's own type stripping ignores `tsconfig.json` and needs explicit extensions. The docs do not state alias support in one sentence; the probe in [Verification](#verification-done-for-this-design) is the evidence. |

### Differences between `.d.ts` / package code and Context7 or steering

The design follows the installed package in every case.

1. **`result.metadata.modelId` and `providerName`.** `.kiro/steering/strands-agents.md` logs `result.metadata.modelId` and `result.metadata.providerName`. The `.d.ts` declares both as optional, and `LLMDecisionModel` 1.26.0 never sets them. The Trace_Record takes vendor and model id from the Built_Model and stores `model_version` as `null` (Requirement 7.6). The steering example is corrected by a later task under Requirement 16 (see [Strands steering corrections](#strands-steering-corrections-requirement-16)).
2. **Strict tool mode.** The steering says to enable the provider's strict tool mode where it has one. None of the three subpaths has one in 1.26.0 (only `BedrockModel.strictTools`). Nothing to enable; the steering text is corrected under Requirement 16.3.
3. **Generic `temperature` / `maxTokens`.** Context7 and `BaseModelConfig` present them as common to all providers. `GoogleModel` ignores them; the factory maps them into `params`.
4. **Context7 coverage.** Context7 has no 1.26.0 index for the Strands SDK and no page for `LLMDecisionModel`.
5. **When `StructuredOutputError` is thrown.** Context7 lookup 3 and the steering ("A failed attempt throws `StructuredOutputError`") describe it as the result of failed validation after the SDK's retries. In 1.26.0 it is thrown only when the forced retry returns unparseable text and no `structuredOutputAttempts` limit is set; repeated invalid tool input loops without bound, and with a limit the call returns `stopReason: 'limitStructuredOutputAttempts'` instead of throwing. The design follows `agent.js` and `types/agent.d.ts`.

## Architecture

```mermaid
flowchart LR
  subgraph config["src/lib/config (existing)"]
    get["get / isSet / loadConfig"]
    judges["getJudges"]
    pv["getPromptVersion"]
  end
  subgraph agents["src/agents"]
    factory["models/factory.ts\nModel_Factory + Vendor_Key_Map"]
    bounded["models/bounded-model.ts\nBoundedModel (timeout)"]
    decide["decision/decide.ts\nDecision_Helper"]
    observe["decision/observe.ts\nRecordingModel + classifier"]
    fallback["decision/fallback.ts\nFallback_Path"]
    registry["prompt-registry/\nPrompt_Registry"]
    trace["trace/record.ts\nTrace_Record schema"]
    sinks["trace/sink.ts\nTraceSink + MemorySink"]
    ssink["trace/supabase-sink.ts\nSupabaseSink"]
    structured["structured/structured-call.ts\nbounded Agent structured-output call"]
    smoke["smoke/live-smoke.ts (tsx entry)\nsmoke/main.ts, probes.ts, plan.ts"]
  end
  subgraph supa["src/lib/supabase"]
    sr["service-role.ts\n(no server-only)"]
    admin["admin.ts\n(server-only)"]
  end
  sdk["@strands-agents/sdk\nLLMDecisionModel, Agent, Model"]
  prov["SDK provider subpaths\nanthropic / google / openai"]
  db[("agent_calls")]

  factory --> get & judges
  structured --> get
  factory --> prov
  factory --> bounded
  decide --> observe --> sdk
  decide --> fallback --> structured --> sdk
  decide --> trace
  decide --> sinks
  registry --> pv
  ssink --> trace
  ssink -. injected client .-> db
  admin --> sr
  smoke --> factory & decide & sinks & structured
```

**Layering rules**

- Only `models/factory.ts` imports from `@strands-agents/sdk/models/*` and only it holds Supported_Vendor_Key strings (Requirements 2.1, 12.2).
- No module in `src/agents/` imports `server-only`, `src/lib/supabase/admin.ts` or `src/lib/supabase/service-role.ts`, and none reads `SUPABASE_SECRET_KEY` (Requirements 15.1, 15.3). The `SupabaseSink` receives its client from the caller.
- Nothing is read at import time. Config, prompt files and environment variables are read inside functions, as in `src/lib/config/`.

### Decision call sequence

```mermaid
sequenceDiagram
  participant C as Caller (agent stage)
  participant D as Decision_Helper
  participant R as RecordingModel
  participant B as BoundedModel
  participant P as Provider model
  participant F as Fallback (Agent)
  participant S as TraceSink

  C->>D: decide({built, prompt, input, criterion, context, sink})
  D->>D: validate criterion, start clock
  D->>R: new LLMDecisionModel({model: R}).ask(input, {key: question})
  R->>B: stream(messages, options) [records forced tool name]
  B->>P: stream(..., cancelSignal) [timer: timeout_seconds]
  P-->>R: events [records toolUse names, stopReason, usage]
  alt ask returns
    D->>S: write(trace, fallbackUsed=false)
    D-->>C: {answer, trace, fallbackUsed:false}
  else ask throws and classifier says Forced_Tool_Choice_Rejection
    D->>F: runStructuredCall: agent.invoke(input, {structuredOutputSchema: "choose one" schema, limits: {structuredOutputAttempts}})
    Note over F: reads structured_output_attempts via get(); null throws ConfigError before any request
    alt valid structured output
      D->>S: write(trace, fallbackUsed=true, errorMessage=rejection text)
      D-->>C: {answer, trace, fallbackUsed:true}
    else fallback fails
      D->>S: write(trace, fallbackUsed=true, errorMessage)
      D-->>C: throw DecisionFallbackError(target, criterion key)
    end
  else any other error (incl. Provider_Error rejecting the forced tool choice or the temperature)
    D->>S: write(trace, fallbackUsed=false, errorMessage)
    D-->>C: rethrow original error
  end
```

## Components and Interfaces

### File layout

| Path                                       | Contents                                                                                                                                                                                                                                                                                     | Requirements                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `src/agents/README.md`                     | Purpose of each module, the smoke-test command, every exit code                                                                                                                                                                                                                              | 10.1, 10.16                                             |
| `src/agents/models/factory.ts`             | `buildModel`, `buildStageModel`, `buildJudgeModel`, `VENDOR_KEY_MAP`, `SupportedVendorKey`, `MissingApiKeyError`, `apiKeySecretsForRedaction`                                                                                                                                                | 2, 3, 4                                                 |
| `src/agents/models/bounded-model.ts`       | `BoundedModel`, `ModelTimeoutError`                                                                                                                                                                                                                                                          | 2.6, 3.6                                                |
| `src/agents/models/targets.ts`             | `STAGE_KEYS`, `StageKey`, `ModelTarget`, `BuiltModel`, `GenerationSettings`                                                                                                                                                                                                                  | 2, 3, 7.3                                               |
| `src/agents/decision/criterion.ts`         | `Criterion`, `validateCriterion`, `CriterionError`, `UNCERTAIN_VALUE`                                                                                                                                                                                                                        | 5.2, 5.6                                                |
| `src/agents/decision/observe.ts`           | `RecordingModel`, `StreamObservation`, `isForcedToolChoiceRejection`                                                                                                                                                                                                                         | 6.1                                                     |
| `src/agents/decision/fallback.ts`          | `buildFallbackSchema`, `fallbackInstruction`, `runFallback`                                                                                                                                                                                                                                  | 6.2 to 6.4                                              |
| `src/agents/decision/decide.ts`            | `decide`, `DecisionResult`, `DecisionFallbackError`, `TraceWriteError`                                                                                                                                                                                                                       | 5, 6                                                    |
| `src/agents/trace/record.ts`               | `traceRecordSchema`, `TraceRecord`, `TraceAnswer`, `traceAnswerToJson`                                                                                                                                                                                                                       | 7                                                       |
| `src/agents/trace/sink.ts`                 | `TraceSink`, `MemorySink`, `TraceRecordInvalidError`, `validateTraceRecord`                                                                                                                                                                                                                  | 7.9, 8.1, 8.2                                           |
| `src/agents/trace/row.ts`                  | `AgentCallRow`, `toAgentCallRow` (pure)                                                                                                                                                                                                                                                      | 8.6, 8.7                                                |
| `src/agents/trace/supabase-sink.ts`        | `SupabaseSink`, `AgentCallsClient`, `SupabaseSinkError`                                                                                                                                                                                                                                      | 8.3 to 8.8, 15.2                                        |
| `src/agents/prompt-registry/template.ts`   | `parseTemplate`, `formatTemplate`, `listPlaceholders`, `renderBody` (pure)                                                                                                                                                                                                                   | 9.2, 9.6, 9.7, 9.12                                     |
| `src/agents/prompt-registry/registry.ts`   | `resolvePromptsDir`, `loadPrompt`, `renderPrompt`, `PromptTemplateError`                                                                                                                                                                                                                     | 9                                                       |
| `src/agents/prompts/.gitkeep`              | Keeps the template folder; agent specs add `<Prompt_Stage>.md` files                                                                                                                                                                                                                         | 9.1                                                     |
| `src/agents/structured/structured-call.ts` | `runStructuredCall`, `interpretAgentResult` (pure), `StructuredCallError`, `STRUCTURED_OUTPUT_ATTEMPTS_KEY` (the key path string `"structured_output_attempts"`, not a value): one bounded `Agent` structured-output invocation, shared by the Fallback_Path and the Structured_Output_Probe | 6.4, 6.7 to 6.9, 10.19, 10.22, 17.3 to 17.9             |
| `src/agents/smoke/plan.ts`                 | `collectSmokePlan`, `pairOutcome`, `selectExitCode`, `redactSecrets`, `formatPairReport`, `EXIT_CODES` (pure)                                                                                                                                                                                | 10.4 to 10.7, 10.9, 10.11, 10.13 to 10.15, 10.20, 10.21 |
| `src/agents/smoke/probes.ts`               | `runDecisionProbe`, `runStructuredOutputProbe`; `PROBE ONLY` criterion, prompt, input and Zod schema                                                                                                                                                                                         | 10.8, 10.19                                             |
| `src/agents/smoke/main.ts`                 | `runSmoke(deps): Promise<ExitCode>` with injected cwd, output writer and model builder; no side effect at import time                                                                                                                                                                        | 10                                                      |
| `src/agents/smoke/live-smoke.ts`           | The TypeScript entry file run by `tsx`: calls `runSmoke` with the real dependencies and sets `process.exitCode`; nothing else                                                                                                                                                                | 10.1, 10.17                                             |
| `src/agents/__tests__/`                    | Unit, property and source-scan tests                                                                                                                                                                                                                                                         | 11, 12, 15.4                                            |
| `src/lib/supabase/service-role.ts`         | `createServiceRoleClient()` without `server-only`                                                                                                                                                                                                                                            | 15                                                      |
| `src/lib/supabase/admin.ts`                | Keeps `import "server-only"`; re-exports `createServiceRoleClient` as `createClient`                                                                                                                                                                                                         | 15                                                      |

### Model_Factory (`src/agents/models/factory.ts`)

```ts
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
import { GoogleModel } from "@strands-agents/sdk/models/google";
import { OpenAIModel } from "@strands-agents/sdk/models/openai";

interface VendorEntry {
  /** Name of the API_Key_Variable, for error messages and redaction. */
  readonly apiKeyVariable: string;
  /** Literal `process.env.<NAME>` access (Requirement 4.1). */
  readonly readApiKey: () => string | undefined;
  readonly create: (settings: ProviderSettings, apiKey: string) => Model;
}

const VENDOR_KEY_MAP = {
  anthropic: {
    apiKeyVariable: "ANTHROPIC_API_KEY",
    readApiKey: () => process.env.ANTHROPIC_API_KEY,
    create: (s, apiKey) =>
      new AnthropicModel({
        apiKey,
        modelId: s.modelId,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
      }),
  },
  google: {
    apiKeyVariable: "GOOGLE_API_KEY",
    readApiKey: () => process.env.GOOGLE_API_KEY,
    // GoogleModel ignores BaseModelConfig.temperature/maxTokens; it spreads `params`.
    create: (s, apiKey) =>
      new GoogleModel({
        apiKey,
        modelId: s.modelId,
        params: { temperature: s.temperature, maxOutputTokens: s.maxTokens },
      }),
  },
  openai: {
    apiKeyVariable: "OPENAI_API_KEY",
    readApiKey: () => process.env.OPENAI_API_KEY,
    create: (s, apiKey) =>
      new OpenAIModel({
        api: "responses",
        apiKey,
        modelId: s.modelId,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
      }),
  },
} as const satisfies Record<string, VendorEntry>;

export type SupportedVendorKey = keyof typeof VENDOR_KEY_MAP;

export function buildModel(key: string, options?: LoadOptions): BuiltModel;
export function buildStageModel(
  stage: string,
  options?: LoadOptions,
): BuiltModel;
export function buildJudgeModel(id: string, options?: LoadOptions): BuiltModel;

/** Name/value pairs of the three API_Key_Variables that are set, for the smoke test's redaction. */
export function apiKeySecretsForRedaction(): ReadonlyArray<{
  name: string;
  value: string;
}>;

export class MissingApiKeyError extends Error {
  readonly variable: string;
}
```

`ProviderSettings` is `{ modelId, temperature, maxTokens }`. `OpenAIModel` gets an explicit `api: "responses"` so an SDK default change cannot switch the API silently; this is a technical choice, not a model or vendor choice.

**Temperature passthrough (Requirements 2.11 to 2.13).** Each `create` function passes `s.temperature` exactly as read, for every vendor and every model id. The factory has no branch on vendor or model id for sampling parameters, sets no `anthropic-version` header, and never removes, rounds or substitutes a temperature. `GoogleModel` is the only class that reads both settings from a provider-specific field (`params.temperature`, `params.maxOutputTokens`; Requirement 2.12). When a provider rejects the configured temperature for a model (for example a newest-generation model of the `anthropic` vendor on API version `2023-06-01`), the HTTP error surfaces as a `ModelError` from the model call: the Decision_Helper records and rethrows it (Requirement 5.9), and the Live_Smoke_Test reports it as a failed probe (Requirement 10.9).

**`buildStageModel(stage)`**

1. If `stage` is not in `STAGE_KEYS`, throw `unknownKeyError(stage, <model-config path>)` (Requirement 2.8).
2. Read, in this order, through `get("model", ...)`: `stages.<stage>.vendor`, `.model`, `.temperature`, `.max_tokens`, `.timeout_seconds`. The first Null_Value throws the loader's `ConfigError` `unset` unchanged (Requirements 2.2, 2.3).
3. If `vendor` is not an own key of `VENDOR_KEY_MAP` (exact match, no trimming or case folding), throw `invalidValueError("stages.<stage>.vendor", file, "must be one of anthropic, google, openai; got '<value>'")`. The list is built from `Object.keys(VENDOR_KEY_MAP)` (Requirement 2.7).
4. Read the API key with the entry's `readApiKey()`. `undefined` or `""` throws `MissingApiKeyError` with message `Missing environment variable <NAME> for vendor key '<vendor>'. Set it in your environment (see .env.example).` (Requirements 4.1 to 4.3). The message never contains a key value.
5. Create the provider model with the entry's `create`, wrap it in `BoundedModel` with the target, `timeout_seconds` and the key `stages.<stage>.timeout_seconds`, and return the Built_Model.

**`buildJudgeModel(id)`**

1. Load the raw judges with `loadConfig("model", options)`. If no raw judge has `id`, throw `new ConfigError("stages.content_panel.judges", "unknown_key", "Judge id '<id>' is not listed in stages.content_panel.judges in <file>.", file)` (Requirement 3.3). Raw ids are required strings in the schema, so this check never meets a Null_Value.
2. Call `getJudges(options)`. Its `ConfigError` (`unset` for the first null Judge_Field of any judge, `contract` for fewer than two vendors) propagates unchanged (Requirements 3.1, 3.2).
3. Take the judge with `id` and its list index `i`. Steps 3 to 5 of `buildStageModel` follow, with keys `stages.content_panel.judges.<i>.vendor` and `stages.content_panel.judges.<i>.timeout_seconds` (Requirements 3.4 to 3.6).

**`buildModel(key)`** dispatches: a Stage_Key goes to `buildStageModel`; a raw judge id goes to `buildJudgeModel`; a key that is both throws `contractError(key, "is both a stage key and a judge id; rename the judge", file)`; anything else throws `unknownKeyError(key, file)` (Requirement 2.8). `content_panel` is a section, not a Stage_Key, so it is unknown.

The factory contains no `??`, `||` or default parameter for any config field and no model id (Requirements 2.9, 2.10, 12.4).

### BoundedModel (`src/agents/models/bounded-model.ts`)

`BoundedModel extends Model<BaseModelConfig>` and delegates `updateConfig`, `getConfig`, `modelInfo` and `countTokens` to the wrapped provider model. `stream(messages, options)`:

1. Creates an `AbortController`. If `options.cancelSignal` is given, an abort of that signal aborts the controller too.
2. Starts one timer of `timeoutSeconds * 1000` ms for the whole call.
3. Calls `inner.stream(messages, { ...options, cancelSignal: controller.signal })` and yields its events. Each `iterator.next()` races the timer.
4. When the timer fires first, it aborts the controller, calls `iterator.return?.()`, and throws `ModelTimeoutError`.
5. Clears the timer in `finally`.

```ts
export class ModelTimeoutError extends ModelError {
  readonly target: ModelTarget; // { kind: "stage", stage } | { kind: "judge", id, index }
  readonly configKey: string; // stages.<stage>.timeout_seconds or stages.content_panel.judges.<i>.timeout_seconds
  readonly timeoutSeconds: number;
}
// message: "Model call for stage 'interviewer' exceeded stages.interviewer.timeout_seconds (<n> s) and was aborted."
// message: "Model call for judge 'judge_1' exceeded stages.content_panel.judges.0.timeout_seconds (<n> s) and was aborted."
```

`ModelTimeoutError` extends the SDK's `ModelError`, so `Model.streamAggregated` rethrows it unchanged (verified with the probe) and callers can check it with `instanceof` (Requirements 2.6, 3.6).

### Model targets and Built_Model (`src/agents/models/targets.ts`)

```ts
/** Stage keys in model-config.yaml file order, without the content_panel section. */
export const STAGE_KEYS = Object.freeze([
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const) satisfies readonly Exclude<
  keyof ModelConfig["stages"],
  "content_panel"
>[];
export type StageKey = (typeof STAGE_KEYS)[number];

export type ModelTarget =
  | { readonly kind: "stage"; readonly stage: StageKey }
  | { readonly kind: "judge"; readonly id: string; readonly index: number };

export interface GenerationSettings {
  readonly temperature: number;
  readonly maxTokens: number;
  readonly timeoutSeconds: number;
}

export interface BuiltModel {
  readonly model: Model; // a BoundedModel
  readonly target: ModelTarget;
  readonly vendor: SupportedVendorKey;
  readonly modelId: string; // the configured value, unchanged
  readonly settings: GenerationSettings; // configured values, unchanged
}
```

A compile-time check in `targets.ts` (the `Expect`/`Equal` pattern of `src/lib/config/__tests__/get.types.ts`) asserts that `StageKey` equals `Exclude<keyof ModelConfig["stages"], "content_panel">`, so a new stage in the schema fails `npm run typecheck` until it is added here.

### Criterion (`src/agents/decision/criterion.ts`)

```ts
export const UNCERTAIN_VALUE = "uncertain"; // the SDK's wire literal for Uncertain

export interface Criterion {
  readonly key: string;
  readonly question: string;
  readonly choices: "boolean" | readonly [string, ...string[]];
  readonly allowUncertain: boolean; // required: no SDK default is relied on
}
```

`validateCriterion` throws `CriterionError` (naming the criterion key) when the key or question is empty, a choice is empty, choices repeat, or `allowUncertain` is true and a choice equals `UNCERTAIN_VALUE` (the SDK would then not distinguish the two). The Decision_Helper takes one `Criterion`, not a map, so Requirement 5.2 holds by type.

### RecordingModel and the rejection classifier (`src/agents/decision/observe.ts`)

`RecordingModel extends Model` wraps the Built_Model's `model` for one Decision_Helper call and records a `StreamObservation` while delegating `stream`:

```ts
export interface StreamObservation {
  forcedToolName: string | null; // options.toolChoice.tool.name, when a tool was forced
  toolUseNames: string[]; // names from modelContentBlockStartEvent.start (toolUseStart)
  stopReason: StopReason | null; // from modelMessageStopEvent
  usage: Usage | null; // from modelMetadataEvent
  completed: boolean; // the provider stream ended without throwing
}

export function isForcedToolChoiceRejection(
  error: unknown,
  obs: StreamObservation,
): boolean;
```

`isForcedToolChoiceRejection` returns true exactly when all of these hold:

- `error` is not a `ModelError` (so not a timeout, a provider HTTP error, `MaxTokensError` or a network error);
- `obs.completed` is true and `obs.forcedToolName !== null`;
- `obs.toolUseNames` does not contain `obs.forcedToolName`;
- `obs.stopReason` is `"endTurn"` or `"toolUse"`.

The classifier uses error classes and the observed response shape, never the error message text (testing.md, "Errors: class for status"). A reply that called the forced tool with an invalid answer is not a rejection: the provider honored the tool choice, so the SDK's validation error is rethrown.

### Fallback_Path (`src/agents/decision/fallback.ts`)

```ts
export function buildFallbackSchema(c: Criterion): z.ZodObject<{
  answer: z.ZodEnum; // c.choices (or "true"/"false"), plus UNCERTAIN_VALUE when allowed
  reason: z.ZodOptional<z.ZodString>; // only when allowed
}>;
export function fallbackInstruction(c: Criterion): string;
export async function runFallback(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  criterion: Criterion;
  config?: LoadOptions; // passed through to runStructuredCall; tests point it at a temp config dir
}): Promise<{ answer: string | boolean | Uncertain; usage: Usage | null }>;
```

- The schema is a strict object. `'boolean'` choices use the enum `["true", "false"]` and convert back to booleans, as the SDK does.
- `fallbackInstruction` returns fixed text built from the criterion: it states the question, lists the allowed values, and says to return exactly one of them in the `answer` field, choosing `uncertain` only when that value is listed and no choice is clearly supported. It contains no numeric literal; it is technical framing like the SDK's own mandatory rules, so it lives in code next to the schema it describes, not in `src/agents/prompts/`.
- `runFallback` calls `runStructuredCall` once (Requirements 6.7, 6.8) with `built`, `systemPrompt: <caller's prompt text> + "\n\n" + fallbackInstruction(c)`, the input, the schema and `config`. It converts the parsed `answer` (Requirement 6.4): `UNCERTAIN_VALUE` becomes `new Uncertain(reason)` (Requirement 6.3) and `"true"` / `"false"` become booleans. A `StructuredCallError` from `runStructuredCall` is the fallback failure of Requirement 6.6; for an Attempts_Limit_Stop its message names `limitStructuredOutputAttempts` and `structured_output_attempts`, and the Decision_Helper copies that message into the Trace_Record (Requirement 6.9).
- A `ConfigError` `unset` for `structured_output_attempts` is thrown by `runStructuredCall` before any model request. `runFallback` does not wrap it: it reaches the Decision_Helper unchanged, which writes the Trace_Record (`fallbackUsed: true`, `answer: null`, the ConfigError message) and rethrows the `ConfigError` so the pipeline stops on the missing owner decision (core rule "Null config stops the run") instead of reporting a provider failure.

### Structured call (`src/agents/structured/structured-call.ts`)

One `Agent` structured-output invocation, bounded in model requests and in time, used by the Fallback_Path and the Structured_Output_Probe. API as verified in [Agent structured output in 1.26.0](#agent-structured-output-in-1260).

```ts
/** Key path of the owner's attempt bound in model-config.yaml (Requirement 17). A key name, not a value. */
export const STRUCTURED_OUTPUT_ATTEMPTS_KEY = "structured_output_attempts";

export class StructuredCallError extends Error {
  readonly target: ModelTarget;
  readonly stopReason: StopReason | null; // set when the agent returned without valid structured output
  readonly configKey: "structured_output_attempts" | null; // set for an Attempts_Limit_Stop
  // cause: the thrown SDK error (StructuredOutputError, ModelError subclass, ...) or the ZodError
}

export async function runStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  schema: S;
  config?: LoadOptions; // tests point it at a temp config dir
}): Promise<{
  value: z.output<S>;
  usage: Usage | null;
  stopReason: StopReason;
}>;
```

Steps:

1. `const attempts = get("model", "structured_output_attempts", config)` on every call (Requirement 17.3). A Null_Value throws the loader's `ConfigError` `unset` with key `structured_output_attempts`; `runStructuredCall` lets it propagate unchanged and has not yet constructed an `Agent` or touched the model (Requirement 17.4). There is no `??`, `||` or default parameter for this value (Requirement 17.5). `get` is typed through `KeyPath<ModelConfig>`, which includes top-level keys, so the read is checked at compile time once the schema has the field.
2. `new Agent({ model: built.model, systemPrompt, tools: [], printer: false, retryStrategy: null, sandbox: false })`. `retryStrategy: null` disables the SDK's model-call retries; `sandbox: false` opts out of the default sandbox; `printer: false` keeps provider output off standard output (Requirement 4.5).
3. `await agent.invoke(input, { structuredOutputSchema: schema, limits: { structuredOutputAttempts: attempts } })`, exactly once, with `attempts` passed unchanged (Requirement 17.6).
4. A thrown error becomes `StructuredCallError` with message `Structured output call for <target> failed: <error message>` and the error as `cause`. `ModelTimeoutError` and other `ModelError`s are wrapped the same way; callers that need the class read `cause`.
5. A returned result with `stopReason === 'limitStructuredOutputAttempts'` and no `structuredOutput` is an Attempts_Limit_Stop. It becomes `StructuredCallError` with `stopReason` and `configKey: "structured_output_attempts"` set and message `Structured output call for <target> stopped after structured_output_attempts=<n> failed attempts (stopReason=limitStructuredOutputAttempts).` (Requirement 17.8).
6. Any other returned result whose `structuredOutput` is `undefined` becomes `StructuredCallError` with `stopReason` set and message `Structured output call for <target> returned no structured output (stopReason=<r>).` (Requirement 17.9).
7. Otherwise `schema.safeParse(result.structuredOutput)`; a failure becomes `StructuredCallError` with message `Structured output call for <target> returned output that fails the schema at <path> (stopReason=<r>).` (Requirement 17.9). Success returns the parsed value, usage from `result.metrics?.accumulatedUsage` (or `null`) and `result.stopReason`.

Steps 5 to 7 are the exported pure function `interpretAgentResult(target, result: { stopReason; structuredOutput?; usage }, schema, attempts)`, which returns the parsed value or throws the `StructuredCallError` above; `runStructuredCall` calls it with `{ stopReason, structuredOutput, usage: result.metrics?.accumulatedUsage }`, so the result handling is tested without an `Agent` (Property 21). `<target>` is `stage '<stage>'` or `judge '<id>'`, from `built.target`. Each model request inside the invocation is bounded by `BoundedModel` (`timeout_seconds`); the number of failed structured-output attempts is bounded by the configured `structured_output_attempts`.

`runStructuredCall` is the only place in `src/agents/` that calls `Agent.invoke` with `structuredOutputSchema` (Requirement 17.7), checked by the source scan in `agents-source-scan.test.ts`.

### Decision_Helper (`src/agents/decision/decide.ts`)

```ts
export type DecisionPrompt =
  | RenderedPrompt // from the Prompt_Registry: { stage, version, text }
  | { readonly kind: "probe"; readonly text: string }; // smoke test only; trace gets null prompt stage/version

export interface CallContext {
  readonly runId: string | null; // null only for the Live_Smoke_Test
  readonly stageResultId: string | null;
  readonly itemId: string | null;
  readonly indicator: string | null;
}

export interface Clock {
  now(): number; // milliseconds, monotonic (performance.now)
  isoNow(): string; // new Date().toISOString()
}

export interface DecisionResult {
  readonly answer: string | boolean | Uncertain;
  readonly trace: TraceRecord;
  readonly fallbackUsed: boolean;
}

export async function decide(args: {
  built: BuiltModel;
  prompt: DecisionPrompt;
  input: string;
  criterion: Criterion;
  context: CallContext;
  sink: TraceSink;
  clock?: Clock; // tests inject a fixed clock; not a config value
  config?: LoadOptions; // forwarded to the Fallback_Path; not a config value itself
}): Promise<DecisionResult>;
```

Steps:

1. `validateCriterion(criterion)`. Record `start = clock.now()`.
2. Wrap `built.model` in a new `RecordingModel`. Construct `new LLMDecisionModel({ model: recording, systemPrompt: prompt.text })` (Requirement 5.1).
3. Call `ask(input, { [criterion.key]: { question, choices, uncertainty: criterion.allowUncertain } })`. `uncertainty` is always passed explicitly; it is `false` when Uncertain is disallowed (Requirement 5.6).
4. **Success:** take `result.answers[criterion.key]` unchanged (Requirements 5.3 to 5.5). Build the Trace_Record with `fallbackUsed: false`, `errorMessage: null`, token usage from `result.usage`, write it once (Requirement 5.8) and return.
5. **Error, classified as Forced_Tool_Choice_Rejection:** call `runFallback` once (Requirement 6.1). On success write a Trace_Record with `fallbackUsed: true` and `errorMessage` set to `Forced tool choice not honored (stopReason=<r>, tool calls=[<names>]): <SDK error message>` (Requirement 6.5), and return `fallbackUsed: true`. On failure write a Trace_Record with `fallbackUsed: true`, `answer: null` and the fallback error message, then throw `DecisionFallbackError` whose message names the Model_Target and the criterion key and whose `cause` is the fallback error (Requirement 6.6). An Attempts_Limit_Stop is such a failure; the trace's `errorMessage` is the `StructuredCallError` message, which names `limitStructuredOutputAttempts` (Requirement 6.9). The one exception is a `ConfigError` from reading `structured_output_attempts`: the helper writes the same failed Trace_Record and rethrows the `ConfigError` unchanged, so the caller sees the missing owner decision by class and key.
6. **Any other error:** write a Trace_Record with `answer: null`, `fallbackUsed: false` and the error message, then rethrow the original error object (Requirement 5.9). This includes every `ModelError`, so a Provider_Error that rejects the forced tool choice or the temperature never reaches the Fallback_Path (Requirement 5.11, owner decision OQ-8). The branch between steps 5 and 6 is `isForcedToolChoiceRejection(error, observation)` only; the helper reads no error message text to choose it (Requirement 5.12).
7. If `sink.write` itself throws, the helper throws `TraceWriteError` with the sink error as `cause` and the call outcome (answer or original error) attached as `callOutcome`, so neither is lost.

`latencyMs` is the clock's elapsed time for the whole helper call, both attempts included. The helper returns no confidence or probability, and the trace has no field for either (Requirement 5.7) and no rationale (Requirements 5.10, 7.2).

### Trace record and sinks (`src/agents/trace/`)

```ts
export interface TraceSink {
  write(record: TraceRecord): Promise<void>; // Requirement 8.1
}

export class MemorySink implements TraceSink {
  write(record: TraceRecord): Promise<void>; // validates, then stores
  records(): readonly TraceRecord[]; // write order (Requirement 8.2)
}

export class TraceRecordInvalidError extends Error {
  readonly field: string; // dotted path of the first failing field
}
```

Both sinks call `validateTraceRecord(record)`, which runs `traceRecordSchema.safeParse` and throws `TraceRecordInvalidError` naming the first issue's path (Requirement 7.9).

**SupabaseSink** (`trace/supabase-sink.ts`):

```ts
/** The part of a supabase-js client the sink uses. */
export interface AgentCallsClient {
  from(relation: "agent_calls"): {
    insert(
      row: AgentCallRow,
    ): PromiseLike<{ error: { message: string } | null }>;
  };
}

export class SupabaseSink implements TraceSink {
  constructor(client: AgentCallsClient);
  write(record: TraceRecord): Promise<void>;
}
```

`write` validates the record, then calls `toAgentCallRow(record)`, which throws `SupabaseSinkError` naming `run_id` when `runId` is null and naming `prompt_version` when `promptVersion` is null (no row is written; Requirement 8.7 and [D9](#d9-prompt-version-required-in-agent_calls)). It then calls `client.from("agent_calls").insert(row)` and, when `error` is not null, throws `SupabaseSinkError` with message `Insert into agent_calls failed: <client error message>` (Requirement 8.8). It writes to no other table (Requirements 8.4, 8.5).

The caller injects the client (Requirement 15.2). A type-level check in `src/agents/__tests__/supabase-sink.types.ts` assigns `ReturnType<typeof createServiceRoleClient>` to `AgentCallsClient`, so a supabase-js upgrade that breaks the structural match fails `npm run typecheck`. That file uses `import type` only, so it loads nothing at runtime.

### Server-only boundary (Requirement 15)

**Evidence from the installed package.** `node_modules/server-only/package.json` (version `0.0.1`) has `"main": "index.js"` and `"exports": { ".": { "react-server": "./empty.js", "default": "./index.js" } }`. `index.js` is one statement: `throw new Error("This module cannot be imported from a Client Component module. It should only be used from a Server Component.")`. `empty.js` is empty. Only a resolver that sets the `react-server` condition (Next.js server bundles) gets the empty file. vitest (`environment: "node"`), `tsx` (the Smoke_Runner, which sets no `react-server` condition) and plain Node.js resolve `default`, so importing `src/lib/supabase/admin.ts` throws in all three. `admin.ts` imports `server-only`, then calls `checkPublicEnv()` and `checkSecretEnv()` from `env.ts`, which read `process.env.NEXT_PUBLIC_SUPABASE_URL` and `process.env.SUPABASE_SECRET_KEY` by literal access.

**Decision.**

1. New module `src/lib/supabase/service-role.ts` holds the body of today's `createClient()` under the name `createServiceRoleClient()`. It does not import `server-only`.
2. `src/lib/supabase/admin.ts` keeps `import "server-only"` and becomes `export { createServiceRoleClient as createClient } from "./service-role";`. Next.js server code keeps the same import and gets a build error if a Client Component reaches it.
3. `SupabaseSink` takes the client in its constructor and imports only types from `@supabase/supabase-js`. The future worker entry point (`src/pipeline/`, graph spec) calls `createServiceRoleClient()` and passes the client in. The Live_Smoke_Test uses `MemorySink` and never creates a Supabase client.
4. No module in `src/agents/` imports `service-role.ts`, `admin.ts` or `server-only`, and none reads `SUPABASE_SECRET_KEY` (Requirement 15.3).

**Guard test** `src/agents/__tests__/client-boundary.test.ts` (Requirement 15.4):

- Lists every `.ts` / `.tsx` file under `src/`, excluding `__tests__/` folders.
- Marks a file as a client module when its first statement, after comments and blank lines, is the directive `"use client"` or `'use client'`.
- Extracts static `import ... from "x"`, `import "x"`, `export ... from "x"` and `import("x")` with a string literal. Relative specifiers and the `@/` alias (tsconfig `paths`) resolve to `x.ts`, `x.tsx`, `x/index.ts` or `x/index.tsx`. Bare package specifiers are leaves.
- Walks the graph breadth-first from every client module and fails, printing the import chain, when it reaches one of: `src/agents/models/factory.ts`, `src/agents/decision/decide.ts`, `src/agents/trace/supabase-sink.ts`, `src/lib/supabase/admin.ts`, `src/lib/supabase/service-role.ts`.
- A second case walks from every file in `src/agents/` and fails if it reaches `server-only`, `src/lib/supabase/admin.ts` or `src/lib/supabase/service-role.ts` (Requirement 15.1).
- The graph functions are pure and take a virtual file map, so the test also runs them on a small in-memory graph with a known violation (Property 15) and proves the failure path once (Requirement 11.12). Today `src/` has no client module; the test asserts the file list is non-empty and reports the number of client modules it found.

**Why this keeps the secrets out of browser bundles.** Next.js inlines only `NEXT_PUBLIC_*` variables into browser code. `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY` and `OPENAI_API_KEY` have no such prefix, so their values never enter a client bundle even if a module that reads them were bundled; such code would only fail at runtime. The guard test stops that import before a build, `admin.ts` keeps the build-time `server-only` error for Next.js server code, and the key-reading modules are named in the forbidden list.

### Prompt_Registry (`src/agents/prompt-registry/`)

**Template file format** (`src/agents/prompts/<Prompt_Stage>.md`):

```text
---
version: <version string>
---
<template body>
```

- The file is read as UTF-8 and CRLF is normalized to LF before parsing.
- The Version_Header is exactly the first three lines: `---`, `version: <v>` where `<v>` matches `[0-9A-Za-z.+-]+`, and `---`. Any other key, a missing line or extra spaces make the header invalid.
- The body is everything after the closing `---` line.
- A Placeholder is `{{name}}` with `name` matching `[a-z][a-z0-9_]*`. Any other `{{` or `}}` in the body makes the template invalid, so the body never holds stray placeholder syntax.

**API**

```ts
export function resolvePromptsDir(
  options?: { promptsDir?: string },
  env = process.env,
  cwd = process.cwd(),
): string;
// precedence: options.promptsDir, then PROMPTS_DIR, then <cwd>/src/agents/prompts (mirrors resolveConfigDir)

export interface PromptTemplate {
  readonly stage: PromptStage;
  readonly version: string;
  readonly path: string;
  readonly body: string;
  readonly placeholders: readonly string[];
}
export interface RenderedPrompt {
  readonly stage: PromptStage;
  readonly version: string;
  readonly text: string;
}

export function loadPrompt(
  stage: string,
  options?: { promptsDir?: string; config?: LoadOptions },
): PromptTemplate;
export function renderPrompt(
  template: PromptTemplate,
  values: Readonly<Record<string, string>>,
): RenderedPrompt;
```

`loadPrompt`:

1. Calls `getPromptVersion(stage, options.config)`; an unknown stage propagates `ConfigError` `unknown_key` (Requirement 9.5).
2. Reads `<promptsDir>/<stage>.md`. A missing file or an invalid header or body throws `PromptTemplateError` naming the stage and the path (Requirement 9.4).
3. Compares the header version with the configured version by exact string equality. A difference throws `PromptTemplateError` with message `Prompt template for '<stage>' at <path> has version '<template>', but prompt_versions.<stage> is '<configured>'.` (Requirements 9.2, 9.3).

`renderPrompt` throws `PromptTemplateError` naming the placeholder and the stage when a body placeholder has no value, when a value is supplied for a name that is not in the body (Requirement 9.7), or when a value itself contains placeholder syntax (so output never contains it; Requirement 9.12). It replaces every placeholder in one pass and returns `{ stage, version, text }` (Requirement 9.6). Values are strings; a caller that fills a placeholder with a config value reads it with `get(...)` first and converts it with `String(...)`, so a Null_Value has already stopped the caller with `unset` (Requirement 9.8). The registry reads only `<promptsDir>` and `model-config.yaml` through the loader, never `.kiro/` (Requirement 9.11).

**Numeric literal scan** (`src/agents/__tests__/prompt-literals.test.ts`, Requirements 9.9, 9.10): for every `*.md` file in `src/agents/prompts/`, the test strips the header and every `{{name}}` placeholder, then reports every match of `/\d+(?:[.,]\d+)*/` that is not in `const NUMERIC_LITERAL_ALLOWLIST: readonly string[] = [];` as `<path>: '<literal>'`. Any `*.md` file whose name is not a Prompt_Stage also fails the test. With no template files yet, the test asserts the folder exists and runs the scanner on in-memory bodies to prove it detects literals.

### Live_Smoke_Test (`src/agents/smoke/`)

**How it runs.** `package.json` gets `"smoke:models": "tsx src/agents/smoke/live-smoke.ts"` (Requirement 10.17). `tsx` (`4.23.15`, exact, devDependency; Requirement 1.9) runs the TypeScript entry file directly and resolves the `@/` alias and the extensionless imports in `src/` (Requirement 10.18; evidence in [Verification](#verification-done-for-this-design)). There is no `.mjs` launcher, no use of Vite's `runnerImport`, and `vite` is not a direct dependency. `vitest.config.mts` includes only `src/**/*.test.ts`, so `npm test` never runs the script (Requirement 10.1).

`live-smoke.ts` is the entry file and holds no logic:

```ts
// PROBE ONLY entry: run with `npm run smoke:models`. Logic lives in ./main so tests import it without running it.
import { EXIT_CODES } from "./plan"; // pure module with no imports beyond types
import("./main")
  .then(({ runSmoke, realSmokeDeps }) => runSmoke(realSmokeDeps()))
  .then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(
        `Smoke test setup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = EXIT_CODES.setupError;
    },
  );
```

The dynamic `import()` (no top-level `await`, because `tsx` runs `src/` as CommonJS) lets a module-load failure end with `setupError` instead of Node's default exit code `1`, which would collide with `pairFailed`. The implementation task confirms this path once under `tsx` by importing a missing module on purpose and reverting. Setting `process.exitCode` is the entry's only effect; `process.exitCode = 3` was confirmed to give shell exit code `3` under `tsx`.

**`runSmoke(deps)` steps** (`deps` = `{ cwd, write, buildModel, clock }`; tests inject a temp cwd, a string collector and a builder that returns Fake_Model-backed Built_Models)

1. If `<cwd>/.env.local` does not exist, print `Missing .env.local at <path>. Create it from .env.example.` and return `EXIT_CODES.envFileMissing` (Requirement 10.3). Otherwise call `process.loadEnvFile(<path>)` (Requirement 10.2). Values already set in the environment are kept (verified under `tsx`).
2. Load the model config with `loadConfig("model")`. A `ConfigError` from loading (missing file, YAML syntax, schema) prints `Smoke test setup failed: <message>` and returns `EXIT_CODES.setupError` (Requirement 10.25).
3. Read the global attempt bound with `get("model", "structured_output_attempts")` (Requirements 10.23, 10.24). A `ConfigError` `unset` prints `Smoke test setup failed: <ConfigError message>` (the message names the key `structured_output_attempts` and the file) and returns `EXIT_CODES.setupError` before any model is built or called. This check runs before the plan, so a null bound gives `setupError` even when every Model_Target is also unset; no pair is skipped because of this key. The value read here is not passed on: every `runStructuredCall` reads it again itself (Requirement 17.3).
4. Build the plan with `collectSmokePlan(data)` (pure):
   - **Targets, in order:** the Stage_Keys in `STAGE_KEYS` order, then the judges in list order (Requirement 10.4).
   - **Fully configured** (Requirement 10.5): a Stage_Key when its five fields are set; a Judge when every Judge_Field of **every** judge is set, because the factory reads all judges through `getJudges`. `structured_output_attempts` is global and is not part of this check (Requirement 10.23). A skipped target lists the key of each Null_Value field it depends on (Requirement 10.6).
   - **Pairs:** for each fully configured target, the pair `(vendor, model)` as exact strings. The first target with a pair is the one called; later targets with the same pair are listed as `covered by <first target>` (Requirement 10.7).
5. For each called pair, in plan order:
   1. `deps.buildModel(target)`. If it throws (unsupported vendor, missing API key, `contract`), both probes of the pair are `failed` with the build error text and no probe runs (Requirement 10.20).
   2. **Decision_Probe** (`runDecisionProbe`, Requirement 10.8): one `decide` call with a `MemorySink` (Requirement 10.10), the probe prompt `{ kind: "probe", text: "PROBE ONLY: ..." }`, input text labeled `PROBE ONLY`, and the criterion `{ key: "probe", question: "PROBE ONLY: ...", choices: ["yes", "no"], allowUncertain: false }`. Outcome: `honored` when `fallbackUsed` is false, `fallback` when it is true, `failed` when `decide` throws. Latency is the Trace_Record's `latencyMs` (also written for a failed call).
   3. **Structured_Output_Probe** (`runStructuredOutputProbe`, Requirement 10.19): runs whatever the Decision_Probe outcome was, with the same Built_Model. One `runStructuredCall` with system prompt and input text labeled `PROBE ONLY` and the schema `PROBE_SCHEMA = z.strictObject({ probe: z.enum(["yes", "no"]) }).describe("PROBE ONLY schema")`. Outcome: `ok` when `runStructuredCall` returns (it has already validated the output with the schema), `failed` when it throws `StructuredCallError`. An Attempts_Limit_Stop is `failed` with the `StructuredCallError` message as error text, which names `limitStructuredOutputAttempts` (Requirement 10.22). Latency is measured with `deps.clock` around the call.
   4. `pairOutcome(decision, structured)` (pure) returns `failed` when either outcome is `failed`, else `succeeded`; `fallback` counts as a succeeded Decision_Probe (Requirement 10.21).
6. Print one block per pair with `formatPairReport` (Requirement 10.9): the Model_Target used, vendor, model, the pairs it covers, `decision: honored|fallback|failed` with the answer and latency in ms, `structured output: ok|failed` with latency in ms, and the error text of each failed probe. A Provider_Error rejecting the forced tool choice or the configured temperature appears here as the error text of a failed probe; the script does not classify it by its text. Every printed string goes through `redactSecrets(text, apiKeySecretsForRedaction())` (Requirement 10.11).
7. Print the skipped targets with their null keys, then return `selectExitCode(outcomes)`. There is no prompt and no confirmation (Requirement 10.12).

**Probe outcomes per pair**

| Decision_Probe | Structured_Output_Probe | Pair      |
| -------------- | ----------------------- | --------- |
| `honored`      | `ok`                    | succeeded |
| `fallback`     | `ok`                    | succeeded |
| `failed`       | `ok`                    | failed    |
| `honored`      | `failed`                | failed    |
| `fallback`     | `failed`                | failed    |
| `failed`       | `failed`                | failed    |
| build error    | (both `failed`)         | failed    |

**Exit codes** (`EXIT_CODES` in `smoke/plan.ts`, documented in `src/agents/README.md`; Requirements 10.13 to 10.16; design choice [D1](#d1-smoke-exit-codes)):

| Code | Name                | Meaning                                                                                                                                                                                                              |
| ---- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `allPassed`         | At least one pair was called and every called pair succeeded.                                                                                                                                                        |
| 1    | `pairFailed`        | At least one called pair failed: its Decision_Probe or its Structured_Output_Probe failed (build error, Provider_Error, timeout, failed fallback, Attempts_Limit_Stop, or no valid structured output).               |
| 2    | `envFileMissing`    | `.env.local` does not exist at the workspace root.                                                                                                                                                                   |
| 3    | `nothingConfigured` | Every Model_Target was skipped; message: `Nothing is configured: every model target has an undecided value.`                                                                                                         |
| 4    | `setupError`        | A smoke module failed to load under `tsx`, `model-config.yaml` could not be loaded (for example a YAML syntax error), or `structured_output_attempts` is `null` (the message names the key); no probe call was made. |

`setupError` is returned by steps 2 and 3 of `runSmoke` and by the entry file, never by `selectExitCode`, so it cannot be confused with a pair outcome (Requirements 10.24, 10.25). `selectExitCode(outcomes: readonly PairOutcome[])` takes the `pairOutcome` of every called pair and returns `nothingConfigured` when the list is empty, `pairFailed` when any entry is `failed`, else `allPassed` (Requirements 10.13 to 10.15). Exit code `1` therefore covers a failed Structured_Output_Probe as well as a failed Decision_Probe.

**Redaction.** `redactSecrets(text, secrets)` replaces every occurrence of every non-empty secret value with `***`, matching longer values first in one left-to-right pass. Real API keys consist of letters, digits, `-` and `_`, none of which appear in `***`, so a replacement can never create or contain a key value.

### Strands steering corrections (Requirement 16)

A later task edits `.kiro/steering/strands-agents.md`; this phase does not. The task keeps the front matter (`inclusion: fileMatch`, `fileMatchPattern: ["src/agents/**", "src/pipeline/**"]`) byte for byte (16.8) and adds no model id and no vendor name beyond what the file holds today, the provider subpaths and class names `tech.md` allows, and `GoogleModel` (16.7). The edits, by section of the current file:

| Section                                      | Current text                                                                                                                                           | Correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Req.       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| "Decision models", code example              | `model: buildModel("language_reviewer")`; `log({ modelId: result.metadata.modelId, provider: result.metadata.providerName, ... })`                     | `const built = buildModel("language_reviewer");` then `new LLMDecisionModel({ model: built.model, systemPrompt })`; the log call becomes `log({ vendor: built.vendor, modelId: built.modelId, latencyMs: result.metadata.latencyMs, usage: result.usage, answer })`. A comment points to the Decision_Helper (`src/agents/decision/decide.ts`) as the normal way to ask.                                                                                                                                                                           | 16.1       |
| "Decision models", bullets                   | (none on metadata)                                                                                                                                     | New bullet: "In SDK 1.26.0 `LLMDecisionModel` sets neither `metadata.modelId` nor `metadata.providerName`; take vendor and model id from the Built_Model."                                                                                                                                                                                                                                                                                                                                                                                         | 16.2       |
| "Decision models", last bullet               | "The model must honor forced `toolChoice`; enable the provider's strict tool mode where it has one. Smoke-test ... fall back to structured output ..." | Replace with: "The `AnthropicModel`, `OpenAIModel` and `GoogleModel` classes have no strict tool mode in SDK 1.26.0, so there is nothing to enable. The Fallback_Path applies only to a Forced_Tool_Choice_Rejection, recognised by error class and response shape (the provider completed its reply without calling the forced tool). A provider HTTP error that rejects the forced tool choice is a failed call: the Trace_Record records it and `npm run smoke:models` reports it. The owner chooses models that honor the forced tool choice." | 16.3, 16.5 |
| "Models: always explicit, built from config" | (no provider-specific options)                                                                                                                         | New bullet: "`GoogleModel` ignores the common `temperature` and `maxTokens` options; the factory passes them through `params` (`temperature`, `maxOutputTokens`)."                                                                                                                                                                                                                                                                                                                                                                                 | 16.4       |
| "Models: always explicit, built from config" | (none on temperature)                                                                                                                                  | New bullet: "The model factory passes the configured temperature unchanged for every vendor and model. When a provider rejects that temperature for a model, the call fails, and `npm run smoke:models` reports the failure; the owner then chooses another temperature or model."                                                                                                                                                                                                                                                                 | 16.6       |
| "Structured output (Zod)"                    | "A failed attempt throws `StructuredOutputError`."                                                                                                     | Replace with: "In SDK 1.26.0 `StructuredOutputError` is thrown only when the forced retry returns text that does not parse against the schema and no attempts limit is set. With `limits.structuredOutputAttempts` set, the call returns an `AgentResult` with `stopReason` `'limitStructuredOutputAttempts'` and no `structuredOutput`; treat that as a failed call." (difference 5 in [Research](#differences-between-dts--package-code-and-context7-or-steering))                                                                               | 16.9       |
| "Structured output (Zod)"                    | (none on the retry bound)                                                                                                                              | New bullet: "Without `limits.structuredOutputAttempts`, an `Agent` structured-output call in SDK 1.26.0 retries without bound when the model keeps calling the structured-output tool with invalid input. This project passes `structured_output_attempts` from `app-config/model-config.yaml` as that limit, through the Structured_Call_Helper (`src/agents/structured/structured-call.ts`); a `null` value stops the call with `ConfigError`."                                                                                                  | 16.10      |

No other line of the steering file changes in that task.

## Data Models

### Trace_Record (`src/agents/trace/record.ts`)

| Field (TS)           | Type                                                            | Source                                                                     |
| -------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `stage`              | `StageKey \| "content_panel"`                                   | Built_Model target (`content_panel` for a judge)                           |
| `judgeId`            | `string \| null`                                                | Built_Model target                                                         |
| `promptStage`        | `PromptStage \| null`                                           | Rendered prompt; `null` for a probe prompt                                 |
| `promptVersion`      | `string \| null`                                                | Rendered prompt (Requirement 7.4); `null` for a probe prompt               |
| `runId`              | `string \| null` (uuid)                                         | Call_Context                                                               |
| `stageResultId`      | `string \| null` (uuid)                                         | Call_Context                                                               |
| `itemId`             | `string \| null`                                                | Call_Context                                                               |
| `criterionKey`       | `string \| null`                                                | Criterion key; `null` for a non-decision agent call of a later spec        |
| `indicator`          | `string \| null`                                                | Call_Context                                                               |
| `vendor`             | `SupportedVendorKey` as string                                  | Built_Model (Requirement 7.3)                                              |
| `modelId`            | `string`                                                        | Built_Model                                                                |
| `modelVersion`       | `string \| null`                                                | Provider-reported version; always `null` with SDK 1.26.0 (Requirement 7.6) |
| `temperature`        | finite number `>= 0`                                            | Built_Model settings                                                       |
| `generationSettings` | `{ maxTokens: positive int, timeoutSeconds: positive number }`  | Built_Model settings                                                       |
| `answer`             | `string \| boolean \| Uncertain \| null`                        | Decision result; `null` when the call failed                               |
| `fallbackUsed`       | `boolean`                                                       | Decision_Helper                                                            |
| `latencyMs`          | integer `>= 0`                                                  | Clock                                                                      |
| `tokenUsage`         | `{ primary: Usage3 \| null, fallback: Usage3 \| null } \| null` | `null` when no attempt reported usage (Requirement 7.5)                    |
| `errorMessage`       | `string \| null`                                                | Error or rejection text                                                    |
| `finishedAt`         | ISO 8601 UTC string (`...Z`)                                    | `clock.isoNow()` when the call finished (Requirement 7.8)                  |

`Usage3` is `{ inputTokens, outputTokens, totalTokens }`, non-negative integers, as reported by the provider. There is no rationale, confidence or probability field (Requirements 5.7, 7.2).

**Answer encoding** (Requirement 7.7). In memory an Uncertain answer is an `Uncertain` instance. In JSON it is the SDK's `Uncertain.toJSON()` form `{ "uncertain": true, "reason"?: string }`, an object, so it cannot equal any string choice or boolean. The schema field is:

```ts
const answerSchema = z.union([
  z.instanceof(Uncertain),
  z
    .strictObject({ uncertain: z.literal(true), reason: z.string().optional() })
    .transform((o) => new Uncertain(o.reason)),
  z.string(),
  z.boolean(),
  z.null(),
]);
```

`traceRecordSchema` is a strict object over all fields above, so it validates in-memory records (sinks) and parses JSON back into records with `Uncertain` restored (Requirement 7.10).

### `agent_calls` row (`src/agents/trace/row.ts`) and field-to-column mapping (Requirement 8.6)

| Trace_Record field   | Column                | Column type                                                                       |
| -------------------- | --------------------- | --------------------------------------------------------------------------------- |
| —                    | `id`                  | `uuid primary key default gen_random_uuid()`                                      |
| `runId`              | `run_id`              | `uuid not null references public.pipeline_runs (id) on delete cascade`            |
| `stageResultId`      | `stage_result_id`     | `uuid references public.stage_results (id) on delete set null`                    |
| `stage`              | `stage`               | `text not null`                                                                   |
| `judgeId`            | `judge_id`            | `text`                                                                            |
| `promptStage`        | `prompt_stage`        | `text not null`                                                                   |
| `promptVersion`      | `prompt_version`      | `text not null`                                                                   |
| `itemId`             | `item_id`             | `text`                                                                            |
| `criterionKey`       | `criterion_key`       | `text`                                                                            |
| `indicator`          | `indicator`           | `text`                                                                            |
| `vendor`             | `vendor`              | `text not null`                                                                   |
| `modelId`            | `model_id`            | `text not null`                                                                   |
| `modelVersion`       | `model_version`       | `text`                                                                            |
| `temperature`        | `temperature`         | `numeric not null`                                                                |
| `generationSettings` | `generation_settings` | `jsonb not null` (`{"max_tokens":…, "timeout_seconds":…}`)                        |
| `tokenUsage`         | `token_usage`         | `jsonb` (`{"primary":…, "fallback":…}` with snake_case token keys, or SQL null)   |
| `answer`             | `answer`              | `jsonb` (JSON string, JSON boolean, `{"uncertain":true,"reason":…}`, or SQL null) |
| `fallbackUsed`       | `fallback_used`       | `boolean not null`                                                                |
| `latencyMs`          | `latency_ms`          | `integer not null`, check `latency_ms >= 0`                                       |
| `errorMessage`       | `error_message`       | `text`                                                                            |
| `finishedAt`         | `finished_at`         | `timestamptz not null`                                                            |
| —                    | `created_at`          | `timestamptz not null default now()`                                              |

`toAgentCallRow` is pure. It returns every column above except `id` and `created_at`, with values copied unchanged (JSON-encoded for the jsonb columns). The `latency_ms >= 0` check is a type rule, not a psychometric threshold. `prompt_stage` and `prompt_version` are `not null` because every pipeline call uses a registered prompt; only probe calls have none, and they never reach Supabase ([D9](#d9-prompt-version-required-in-agent_calls)).

### Agent_Calls_Migration

New file `supabase/migrations/<YYYYMMDDHHMMSS>_create_agent_calls.sql`. The timestamp is the UTC time the task creates the file and must be later than `20261130031605` (the latest migration today). No existing migration changes (Requirement 14.1).

```sql
-- agent-foundation Requirement 14: one row per agent call (NFR-1).
-- Measurements only; decisions with a rationale go to agent_decisions (later specs).

create table public.agent_calls (
  -- columns exactly as in the mapping table above
);

create index agent_calls_run_id_idx on public.agent_calls (run_id);
create index agent_calls_stage_result_id_idx on public.agent_calls (stage_result_id);

alter table public.agent_calls enable row level security;

revoke all on public.agent_calls from public, anon, authenticated;
grant all on public.agent_calls to service_role;
grant select on public.agent_calls to authenticated;

create policy agent_calls_select_own_run on public.agent_calls
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );
```

- No insert, update or delete grant or policy for `authenticated` or `anon` (Requirement 14.8). `anon` gets nothing.
- No function or trigger is created, so the function lists asserted by `security_hardening.test.sql` stay unchanged (Requirement 14.12). `schema_objects.test.sql` checks listed tables only and the RLS-on-every-table count, which the new table satisfies.
- `on delete cascade` on `run_id` removes a run's calls with the run (Requirement 14.9). `stage_result_id` uses `on delete set null`, so removing one stage result keeps the call rows of its run.
- No secret, key, project ref or threshold number (Requirement 14.4).

### pgTAP file `supabase/tests/database/agent_calls.test.sql`

Follows `pipeline_rls.test.sql`: `begin; select plan(N); ... select * from finish(); rollback;`. Fixtures are synthetic and labeled `TEST ONLY` in their text values (`'TEST ONLY stage'`, `'TEST ONLY model'`). Users `aaaaaaaa-…` (Creator A) and `bbbbbbbb-…` (Creator B), one run of Creator A, one `agent_calls` row inserted as the test's superuser setup.

| Case                | Role                                                              | Assertion                                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| table exists        | —                                                                 | `has_table('public', 'agent_calls', …)`                                                                                                                                          |
| columns             | —                                                                 | `columns_are('public', 'agent_calls', array[…])` with the 22 columns of the mapping table                                                                                        |
| not-null columns    | —                                                                 | `col_not_null` for `run_id`, `stage`, `prompt_stage`, `prompt_version`, `vendor`, `model_id`, `temperature`, `generation_settings`, `fallback_used`, `latency_ms`, `finished_at` |
| index               | —                                                                 | `has_index('public', 'agent_calls', 'agent_calls_run_id_idx', …)`                                                                                                                |
| RLS enabled         | —                                                                 | `relrowsecurity` is true for `public.agent_calls`                                                                                                                                |
| own rows            | Creator A (`set local role authenticated` + `request.jwt.claims`) | `count(*) = 1`                                                                                                                                                                   |
| insert denied       | Creator A                                                         | `throws_ok(insert …, '42501')`                                                                                                                                                   |
| update denied       | Creator A                                                         | `throws_ok(update … set error_message = 'x', '42501')`                                                                                                                           |
| delete denied       | Creator A                                                         | `throws_ok(delete …, '42501')`                                                                                                                                                   |
| other Creator       | Creator B                                                         | `count(*) = 0`                                                                                                                                                                   |
| anon                | `set local role anon`                                             | `throws_ok(select …, '42501')`                                                                                                                                                   |
| service_role insert | `set local role service_role`                                     | `lives_ok(insert …)`                                                                                                                                                             |
| cascade             | setup role                                                        | after `delete from public.pipeline_runs where id = …`, `count(*) = 0` for that run                                                                                               |

Every case runs inside the one rolled-back transaction (Requirement 14.11).

### Config contract change (Requirement 13)

**`src/lib/config/schemas/model.ts`**

```ts
const judgeSchema = z.strictObject({
  id: nonEmptyString(),
  vendor: methodName(),
  model: methodName(),
  temperature: nonNegativeNumber(),
  max_tokens: positiveInt(), // same builder as stageSchema
  timeout_seconds: positiveNumber(), // same builder as stageSchema
});
```

The field builders already accept a Null_Value (Requirement 13.1).

**`src/lib/config/models.ts`**: `Judge` gains `max_tokens: number` and `timeout_seconds: number`; `JUDGE_FIELDS` becomes `["vendor", "model", "temperature", "max_tokens", "timeout_seconds"]`; the narrowing check covers the two new fields; the returned object copies them unchanged (Requirements 13.4, 13.5). The doc comments that name the three fields are updated.

**`app-config/model-config.yaml`**: in each of the two judge entries, after `temperature`, add `max_tokens: null # positive integer` and `timeout_seconds: null # positive number`. No other line changes except the `structured_output_attempts` addition below (Requirements 13.2, 13.3).

**Config_Test_Suite** (Requirement 13.6):

| File                                 | Change                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__tests__/committed-config.test.ts` | `JUDGE_KEYS = ["id", "vendor", "model", "temperature", "max_tokens", "timeout_seconds"]`; the test title naming the judge keys is updated.                                                                                                                                                                                                                                                                                                        |
| `__tests__/models.property.test.ts`  | `JUDGE_FIELDS` gets the two fields; `RawSlots` gets `max_tokens` and `timeout_seconds`; `arbJudgesWithNull` adds `max_tokens: arbSlot(arbValidNumber("positiveInt"))` and `timeout_seconds: arbSlot(arbValidNumber("positiveNumber"))`; `arbFullySetJudges` adds `arbValidNumber("positiveInt")` and `arbValidNumber("positiveNumber")`. Property 11 and 12 bodies are unchanged; the oracle `firstNullKey` iterates the extended `JUDGE_FIELDS`. |
| `__tests__/arbitraries.ts`           | `arbJudge` adds `{ key: "max_tokens", arb: arbValidNumber("positiveInt"), nullable: true }` and `{ key: "timeout_seconds", arb: arbValidNumber("positiveNumber"), nullable: true }`.                                                                                                                                                                                                                                                              |
| `__tests__/parse.property.test.ts`   | `judgeField?: "temperature" \| "max_tokens" \| "timeout_seconds"`; `NUMERIC_TARGETS` gets two judge entries with categories `positiveInt` and `positiveNumber`.                                                                                                                                                                                                                                                                                   |

If a config property finds a counterexample after this change, the implementer reports the shrunk example and changes neither the property nor the generator (Requirement 13.9).

### Config contract change: `structured_output_attempts` (Requirement 17)

**`src/lib/config/schemas/model.ts`**

```ts
export const modelSchema = z.strictObject({
  stages: stagesSchema,
  structured_output_attempts: positiveInt(), // owner's bound on failed structured-output attempts per Agent call
  embedding: embeddingSchema,
  prompt_versions: promptVersionsSchema,
});
```

`positiveInt()` from `schemas/fields.ts` already accepts a Null_Value (Requirement 17.1). The field sits after `stages` in the shape, matching its place in the file, so `leafPathsOf("model")` keeps schema shape order. `ModelConfig` gains the field by inference, and `KeyPath<ModelConfig>` includes `"structured_output_attempts"`, so `get("model", "structured_output_attempts")` type-checks and returns `number`.

**`app-config/model-config.yaml`**: one new top-level line after the `stages` section and before the `embedding` comment:

```yaml
# Bound on failed structured-output attempts per agent call (owner decision).
structured_output_attempts: null # positive integer
```

No other line changes, apart from the judge keys of Requirement 13.2 (Requirements 13.3, 17.2). The comment line is part of the addition; its wording is for the owner's review.

**Config_Test_Suite** (Requirement 17.10):

| File                                 | Change                                                                                                                                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__tests__/arbitraries.ts`           | `MODEL_LEAVES` gets `["structured_output_attempts", "positiveInt"]` right after the stage leaves (after `...MODEL_STAGES.slice(4).flatMap(stageLeaves)`, before `embedding.provider`). `arbModelConfig` and every generator built from `LEAF_TABLE` then produce the key, set or null.                |
| `__tests__/committed-config.test.ts` | New case in "committed model-config.yaml structure": `missingKeys(readRaw("model"), ["structured_output_attempts"])` is empty (17.2).                                                                                                                                                                 |
| `__tests__/parse.property.test.ts`   | No code change: `NUMERIC_TARGETS` is derived from `LEAF_TABLE`, so the new `positiveInt` leaf becomes a numeric target automatically. The task confirms this by checking that `NUMERIC_TARGETS` contains the path `structured_output_attempts`, and adds that assertion if no test lists the targets. |

Any other Config_Test_Suite file that enumerates model leaves reads `LEAF_TABLE`; the implementer greps the suite for hard-coded model leaf lists and extends any it finds. Requirement 13.9 applies to any counterexample (Requirement 17.11).

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

Every property below is about a pure function or an in-memory, offline step (provider constructors and temp-dir config files, as in config-structure Property 13). No property makes a provider call. Property 20 runs the SDK `Agent` against a Fake_Model, offline; all other decision behaviour through `LLMDecisionModel` is covered by example tests with a Fake_Model, as `testing.md` requires. The judge-field properties of Requirement 13 are the existing config-structure Properties 11 and 12, extended to five fields; they keep their numbers in `models.property.test.ts` and are not repeated here. The schema rule of Requirement 17.1 is covered by the existing config-structure parse properties once `structured_output_attempts` is a `positiveInt` leaf in `LEAF_TABLE`.

### Property 1: Stage builds stop at the first undecided field

_For any_ Stage_Key and any assignment of the five fields `vendor`, `model`, `temperature`, `max_tokens`, `timeout_seconds` in which at least one is a Null_Value (`null`, `""` or absent) and the others are valid, `buildStageModel` throws a `ConfigError` with reason `unset` whose key is `stages.<Stage_Key>.<field>` for the first null field in that order.

**Validates: Requirements 2.2, 2.3**

### Property 2: Built models carry the configured values unchanged

_For any_ Model_Target (Stage_Key or Judge) whose fields are all set with a Supported_Vendor_Key, any non-empty model id, any temperature `>= 0`, any positive integer max_tokens and any positive timeout, and with the mapped API_Key_Variable set to a test value, the Built_Model's `vendor`, `modelId`, `settings.temperature`, `settings.maxTokens` and `settings.timeoutSeconds` equal the configured values, its `model` is a `BoundedModel` whose wrapped model is an instance of the class mapped to that vendor, and the options passed to that class carry the same model id, temperature and max tokens (inside `params` as `temperature` and `maxOutputTokens` for the vendor whose class reads only `params`).

The generator covers every Supported_Vendor_Key and temperatures including `0`, fractional values and large finite values, so the property also states that no vendor or model id changes, removes or substitutes the temperature.

**Validates: Requirements 2.4, 2.5, 2.11, 2.12, 3.1, 3.5**

### Property 3: Only exact Supported_Vendor_Keys resolve

_For any_ string `v` and any vendor key path (`stages.<Stage_Key>.vendor` or `stages.content_panel.judges.<i>.vendor`), vendor resolution succeeds exactly when `v` is an own key of the Vendor_Key_Map; otherwise it throws a `ConfigError` with reason `invalid_value`, that key path, and a message listing all Supported_Vendor_Keys. Generated strings include case variants, padded variants, prototype names (`toString`, `__proto__`) and arbitrary strings.

**Validates: Requirements 2.7, 3.4**

### Property 4: Unknown target keys are rejected

_For any_ string that is neither a Stage_Key nor a judge id of the loaded config (including near misses of both, `content_panel`, prototype names and the empty string), `buildModel` throws a `ConfigError` with reason `unknown_key` whose message contains that string.

**Validates: Requirements 2.8**

### Property 5: Trace records survive a JSON round trip

_For any_ valid Trace_Record, including answers that are booleans, arbitrary strings (also the string `"uncertain"`), `null`, and `Uncertain` instances with and without a reason, `traceRecordSchema.parse(JSON.parse(JSON.stringify(record)))` is equivalent to the record: every field is equal, and an answer is an `Uncertain` instance with the same reason exactly when the original answer was one. The JSON form of an `Uncertain` answer is an object and the JSON form of every string answer is a string.

**Validates: Requirements 7.7, 7.10**

### Property 6: Invalid trace records are rejected with the failing field

_For any_ valid Trace_Record and any single field replaced by a value of the wrong type or outside its rule (negative latency, non-integer token count, non-UTC timestamp, extra field such as `rationale` or `confidence`), `validateTraceRecord` throws `TraceRecordInvalidError` whose `field` is that field's path, and both sinks reject the record without storing or inserting it.

**Validates: Requirements 5.7, 5.10, 7.2, 7.9**

### Property 7: Memory sink preserves order and values

_For any_ sequence of valid Trace_Records written one after another to a new `MemorySink`, `records()` returns a list of the same length in write order whose elements are equivalent (as in Property 5) to the records written.

**Validates: Requirements 8.2**

### Property 8: Trace-to-row mapping is complete and guarded

_For any_ valid Trace_Record, `toAgentCallRow` either returns a row whose columns equal the record's fields under the mapping table (jsonb columns hold the encoding the table defines, with snake_case keys for `generation_settings` and `token_usage`; `null` fields map to SQL null), and decoding the row's jsonb columns gives back the record's values, when `runId` and `promptVersion` are both non-null; or throws `SupabaseSinkError` naming `run_id` (when `runId` is null) or `prompt_version` (when only `promptVersion` is null), in which case `SupabaseSink.write` makes no insert on the fake client.

**Validates: Requirements 8.4, 8.6, 8.7**

### Property 9: Forced_Tool_Choice_Rejection is recognised by class and shape only

_For any_ error value (plain `Error`, `ModelError`, `MaxTokensError`, `ModelTimeoutError`, non-Error values) and any `StreamObservation`, `isForcedToolChoiceRejection` returns true exactly when the error is not a `ModelError`, the stream completed, a tool was forced, no tool use carried the forced name, and the stop reason is `endTurn` or `toolUse`. In particular it returns false for every `ModelError` (including a Provider_Error that rejects the forced tool choice) even when the observation would otherwise qualify. The result does not change when the error message text changes.

**Validates: Requirements 5.11, 5.12, 6.1**

### Property 10: The fallback schema accepts exactly one allowed choice

_For any_ valid Criterion, `buildFallbackSchema` accepts `{ answer: c }` exactly for each `c` in the Criterion's choices (`"true"` / `"false"` for `'boolean'`), plus `UNCERTAIN_VALUE` (with an optional reason) exactly when `allowUncertain` is true, and rejects every other string, every non-string, and every object with extra keys. Converting an accepted value yields the choice string, the boolean, or an `Uncertain` instance carrying the reason.

**Validates: Requirements 6.2, 6.3**

### Property 11: Template header round trip

_For any_ version string matching `[0-9A-Za-z.+-]+` and any valid template body, `parseTemplate(formatTemplate(version, body))` returns the same version and body, also when the formatted text uses CRLF line endings.

**Validates: Requirements 9.2, 9.4**

### Property 12: Rendering fills every placeholder and keeps the text

_For any_ template body built from placeholder-free text segments interleaved with placeholders, and any value map whose keys are exactly the body's placeholder names and whose values contain no placeholder syntax, `renderBody` returns the concatenation of the segments with each placeholder replaced by its value, and the output contains no placeholder syntax.

**Validates: Requirements 9.6, 9.12**

### Property 13: Placeholder mismatches are rejected

_For any_ template body and any value map whose key set differs from the body's placeholder set (a missing name, an extra name, or both), and _for any_ map in which a value contains placeholder syntax, `renderBody` throws `PromptTemplateError` naming one of the differing or offending placeholders and the Prompt_Stage.

**Validates: Requirements 9.7**

### Property 14: The numeric literal finder reports exactly the inserted literals

_For any_ template body built from digit-free text, placeholders (whose names may contain digits) and inserted numeric literals, the scanner used by the prompt source-scan test reports exactly the inserted literals, in order, and reports nothing for a body without inserted literals.

**Validates: Requirements 9.9, 9.10**

### Property 15: Client-boundary reachability matches a reference walk

_For any_ generated virtual file map (files with or without the `"use client"` directive, relative and `@/` imports, cycles, bare package imports) and any set of forbidden files, the boundary checker reports a violation exactly when a reference breadth-first search finds a forbidden file reachable from a client module, and each reported chain is a valid import path from a client module to a forbidden file.

**Validates: Requirements 15.4**

### Property 16: Smoke plan covers every target once

_For any_ model config (generated as in config-structure `arbModelConfig`, with set and null stage and judge fields and repeated (vendor, model) pairs), `collectSmokePlan` returns: called pairs that are pairwise distinct; for each called pair, the first fully configured target in Stage_Key order then judge order that has it; every other fully configured target listed as covered by that first target; every target that is not fully configured listed as skipped with exactly the keys of its Null_Value fields (for a judge, those of every judge); and every target appears in exactly one of the three lists. The plan is the same whether `structured_output_attempts` is set or a Null_Value, and no skipped target lists that key.

**Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.23**

### Property 17: Exit code selection from probe outcomes

_For any_ list of called pairs, each with a Decision_Probe outcome in `honored | fallback | failed` and a Structured_Output_Probe outcome in `ok | failed`, `selectExitCode(list.map(p => pairOutcome(p.decision, p.structured)))` returns `nothingConfigured` when the list is empty, `pairFailed` when some pair has a `failed` Decision_Probe or a `failed` Structured_Output_Probe, and `allPassed` otherwise (so `fallback` with `ok` counts as success). `allPassed` is `0`, `pairFailed`, `nothingConfigured`, `envFileMissing` and `setupError` are pairwise distinct and non-zero, and `selectExitCode` never returns `setupError`.

**Validates: Requirements 10.13, 10.14, 10.15, 10.21, 10.24**

### Property 18: Redaction removes every key value

_For any_ text and any list of secret values made of letters, digits, `-` and `_` (non-empty), `redactSecrets` returns a text that contains none of the secret values, and returns the text unchanged when it contains none of them.

**Validates: Requirements 4.5, 10.11**

### Property 19: Pair reports contain every required field

_For any_ pair result (Model_Target, vendor, model id, covered targets, Decision_Probe outcome with answer and latency, Structured_Output_Probe outcome with latency, and an error text for each failed probe, error texts drawn from arbitrary strings), `formatPairReport` returns text that contains the Model_Target, both outcome words (`honored`/`fallback`/`failed` and `ok`/`failed`), both latencies, the answer when the Decision_Probe did not fail, and every error text of a failed probe; and for a build failure it reports both probes as `failed` with the build error text.

**Validates: Requirements 10.9, 10.20**

### Property 20: The attempt bound is passed unchanged or stops the call

_For any_ temp config whose `structured_output_attempts` is a positive integer `n`, and any Built*Model backed by a Fake_Model that answers with valid structured output, `runStructuredCall` passes exactly `n` as `limits.structuredOutputAttempts` to `Agent.invoke` (observed through an injected spy on the invoke options). \_For any* Null_Value form of the key (`null`, `""`, absent), `runStructuredCall` throws a `ConfigError` with reason `unset` and key `structured_output_attempts`, and the Fake_Model records zero `stream` calls. The config fixtures use a small pool of temp dirs written once, as in Properties 1, 2 and 4.

**Validates: Requirements 17.3, 17.4, 17.6**

### Property 21: Agent results without valid structured output are failures that name the cause

_For any_ Model_Target, any attempt bound `n`, any `StopReason`, any Zod schema from a small generated family and any `structuredOutput` value (absent, matching the schema, or not matching it), `interpretAgentResult` returns the parsed value exactly when `structuredOutput` is present and matches the schema; otherwise it throws `StructuredCallError` whose message names the Model_Target and the stop reason, and whose `configKey` is `structured_output_attempts` and message contains `structured_output_attempts` exactly when the stop reason is `limitStructuredOutputAttempts` and no output is present.

**Validates: Requirements 6.9, 10.22, 17.8, 17.9**

## Error Handling

| Situation                                                                              | Where                             | Error                                                                            | Message names                                                                             | Caller sees                                                                                       |
| -------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A stage or judge field is null                                                         | factory (via `get` / `getJudges`) | `ConfigError` `unset`                                                            | the key, the file, "Owner decision required"                                              | The run stops at that stage                                                                       |
| Fewer than two judge vendors                                                           | `getJudges`                       | `ConfigError` `contract`                                                         | `stages.content_panel.judges`, FR-PANEL-3                                                 | Panel stage stops                                                                                 |
| Unsupported vendor                                                                     | factory                           | `ConfigError` `invalid_value`                                                    | vendor key path, the three Supported_Vendor_Keys, the value                               | Stage stops                                                                                       |
| Unknown Stage_Key / target / judge id                                                  | factory                           | `ConfigError` `unknown_key`                                                      | the requested key (judge: `stages.content_panel.judges` and the id)                       | Programming error, fails fast                                                                     |
| Key is both a Stage_Key and a judge id                                                 | `buildModel`                      | `ConfigError` `contract`                                                         | the key                                                                                   | Owner renames the judge                                                                           |
| API key variable unset or empty                                                        | factory                           | `MissingApiKeyError`                                                             | the variable name, `.env.example`; never the value                                        | Stage stops                                                                                       |
| Model request exceeds the timeout                                                      | `BoundedModel`                    | `ModelTimeoutError` (a `ModelError`)                                             | target, `…timeout_seconds` key, seconds                                                   | Trace written, error rethrown                                                                     |
| Invalid Criterion                                                                      | Decision_Helper                   | `CriterionError`                                                                 | criterion key and the rule                                                                | No model call, no trace                                                                           |
| Provider ignored the forced tool choice                                                | Decision_Helper                   | (handled)                                                                        | trace `errorMessage` holds stop reason and tool names                                     | Fallback runs once                                                                                |
| Fallback fails or output invalid                                                       | Decision_Helper                   | `DecisionFallbackError` (cause: SDK or Zod error)                                | Model_Target, criterion key                                                               | Trace written with `fallbackUsed: true`                                                           |
| Provider rejects the forced tool choice or the temperature (HTTP error)                | Decision_Helper                   | original `ModelError`, unchanged                                                 | (provider text)                                                                           | Trace written with `fallbackUsed: false`, error rethrown, no fallback (5.11, 2.13)                |
| `structured_output_attempts` is null                                                   | `runStructuredCall` (via `get`)   | `ConfigError` `unset`, unchanged                                                 | `structured_output_attempts`, the file, "Owner decision required"                         | No model request; Decision_Helper writes the trace and rethrows; smoke: exit `4` before any probe |
| Structured-output call hits the attempt bound (Attempts_Limit_Stop)                    | `runStructuredCall`               | `StructuredCallError` (`stopReason`, `configKey: "structured_output_attempts"`)  | Model_Target, `limitStructuredOutputAttempts`, `structured_output_attempts` and its value | Fallback: `DecisionFallbackError`, trace message names the stop reason; probe: `failed`           |
| Structured-output call fails (thrown error, no `structuredOutput`, or schema mismatch) | `runStructuredCall`               | `StructuredCallError` (cause: SDK error or ZodError; `stopReason` when returned) | Model_Target, stop reason or failing path                                                 | Fallback: `DecisionFallbackError`; probe: `failed`                                                |
| Any other model error                                                                  | Decision_Helper                   | original error, unchanged                                                        | (provider text)                                                                           | Trace written, error rethrown                                                                     |
| Sink write fails                                                                       | Decision_Helper                   | `TraceWriteError` (cause: sink error, `callOutcome`)                             | —                                                                                         | Nothing is lost silently                                                                          |
| Trace record fails the schema                                                          | both sinks                        | `TraceRecordInvalidError`                                                        | the failing field path                                                                    | No row, no stored record                                                                          |
| Missing run id / prompt version                                                        | `SupabaseSink`                    | `SupabaseSinkError`                                                              | `run_id` / `prompt_version`                                                               | No row                                                                                            |
| Supabase insert error                                                                  | `SupabaseSink`                    | `SupabaseSinkError`                                                              | `agent_calls` and the client message                                                      | Caller decides; the worker stops the run                                                          |
| Template missing or header invalid                                                     | Prompt_Registry                   | `PromptTemplateError`                                                            | stage and path                                                                            | Stage stops                                                                                       |
| Template version ≠ configured version                                                  | Prompt_Registry                   | `PromptTemplateError`                                                            | stage, path, both versions                                                                | Owner updates one of them                                                                         |
| Placeholder missing / extra / unsafe value                                             | Prompt_Registry                   | `PromptTemplateError`                                                            | placeholder name and stage                                                                | Programming error                                                                                 |
| `.env.local` missing                                                                   | smoke                             | exit `2`                                                                         | the file path                                                                             | Owner creates the file                                                                            |
| Nothing configured                                                                     | smoke                             | exit `3`                                                                         | "Nothing is configured"                                                                   | Owner fills `model-config.yaml`                                                                   |
| Config unreadable                                                                      | smoke                             | exit `4`                                                                         | the loader's error message                                                                | Owner fixes the file                                                                              |
| `structured_output_attempts` is null                                                   | smoke                             | exit `4`, no probe call                                                          | "Smoke test setup failed:" and the ConfigError naming `structured_output_attempts`        | Owner sets the value in `model-config.yaml`                                                       |
| Smoke module fails to load under `tsx`                                                 | smoke entry                       | exit `4`                                                                         | "Smoke test setup failed: <message>"                                                      | Fix the import                                                                                    |
| Model build fails for a pair                                                           | smoke                             | both probes `failed`, exit `1`                                                   | the build error text (redacted)                                                           | Owner sets the key or fixes the vendor                                                            |
| Decision_Probe or Structured_Output_Probe fails                                        | smoke                             | probe `failed`, exit `1`                                                         | the error text (redacted)                                                                 | Owner changes the model or temperature                                                            |

General rules:

- Errors are chosen and tested by class (`instanceof`) and by fields (`reason`, `key`, `variable`, `configKey`, `field`), never by matching message text. Tests also assert the exact message where this design promises one (the `ModelTimeoutError`, version mismatch and Supabase insert messages).
- No error message, trace field or printed line contains an API key value. The factory never puts a key in a message; the smoke script additionally passes every printed string through `redactSecrets`.
- Nothing swallows an error. The Decision_Helper writes a trace for every failed call and then rethrows or throws a named error.

## Testing Strategy

### Tools and conventions

- `vitest run` through `npm test`; `fast-check` (installed `^4.11.0`) for properties. Each property file sets `const SEED = 20260101; // TEST ONLY` and passes `{ seed: SEED, numRuns }` with `numRuns >= 100` to every `fc.assert`. Arbitrary names used (`fc.record`, `fc.uniqueArray`, `fc.constantFrom`, `fc.oneof`, `fc.string`, `fc.stringMatching`, `fc.nat`, `fc.integer`, `fc.double`, `fc.boolean`, `fc.subarray`, `fc.option`) are checked against the installed `fast-check` types before use, and the file records that check in a comment (`testing.md`).
- Each property test is one `it` inside a `describe` named after the property and is tagged with a comment `// Feature: agent-foundation, Property <n>: <title>` plus `/** **Validates: Requirements x.y** */`, following `models.property.test.ts`.
- Config fixtures are written to temp directories through `useTempDirs()` from `src/lib/config/__tests__/fixtures.ts` and passed with `LoadOptions`. Every fixture value carries a `TEST ONLY` label (model ids like `TEST ONLY model a`, vendor values only as the three Supported_Vendor_Keys or obvious fakes for the invalid cases). No test reads or writes `app-config/` except the committed-config tests, which only read.
- API keys in tests are fake strings set with `vi.stubEnv` and restored with `vi.unstubAllEnvs()`. No test makes a network call; every model call goes to a Fake_Model.

### Fake_Model

`src/agents/__tests__/fake-model.ts` exports `FakeModel extends Model<BaseModelConfig>`, scripted per call with one of: a forced-tool answer (emits `toolUseStart` with the forced tool name read from `options.toolChoice`, the JSON input, `stopReason: 'toolUse'` and a metadata event with usage), a text-only reply (`stopReason: 'endTurn'`), a thrown error, or a stream that never yields (for timeouts; it resolves when its `cancelSignal` aborts). It records the `StreamOptions` of each call (tool specs, tool choice, schema enum) so tests can assert one call with one question and the `uncertainty` handling. The probe for this design used the same pattern and confirmed the SDK accepts such a model.

### Unit and example tests (`src/agents/__tests__/`)

| File                         | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ----------------------------------------------------------------------------------------- |
| `factory.test.ts`            | Each Supported_Vendor_Key maps to its class (2.4); errors of 2.3, 2.7, 2.8, 3.2 (`unset` and `contract`), 3.3, 3.4, 4.2 (unset and `""`, message contains the variable and `.env.example`, not the value) with exact reason and key (11.4); only the mapped variable is read (4.3, via an access-recording proxy over `process.env`); for each Supported_Vendor_Key, the built provider model carries the configured temperature and max_tokens unchanged in the option its class reads (`getConfig()` of the wrapped model; `params.temperature` / `params.maxOutputTokens` for `google`), including temperature `0` (2.11, 2.12, 11.13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `bounded-model.test.ts`      | Timeout for a stage and a judge with a non-responding Fake_Model and a `TEST ONLY` timeout of a few milliseconds; asserts `instanceof ModelTimeoutError`, `configKey` and the exact message (2.6, 3.6, 11.5); a caller abort still aborts; the timer is cleared after a normal stream                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `decide.test.ts`             | One `ask` with one question (5.1, 5.2); answer unchanged for a tuple, `'boolean'` and Uncertain with reason (5.3 to 5.5, 11.6); `uncertainty: false` removes `uncertain` from the tool enum (5.6); full Trace_Record content after a primary call with a fixed clock (5.8, 7.1, 7.3 to 7.6, 7.8, 11.9); other error: trace written and the same error object rethrown (5.9); a scripted `ModelError` thrown by the Fake_Model for the forced-tool request: the same error rethrown, no `Agent` invocation (spy on `runStructuredCall`), one Trace_Record with `fallbackUsed: false` and the error message (2.13, 5.11, 11.14); `CriterionError` cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `fallback.test.ts`           | Scripted rejection (text-only reply) then a valid structured answer: answer, `fallbackUsed: true` and full trace content (6.1, 6.4, 6.5, 11.7, 11.9); Uncertain through the fallback (6.3, 11.6); fallback failure: `DecisionFallbackError` naming target and key, trace written (6.6); exactly one fallback `invoke`, made through `runStructuredCall` (spy) (6.7, 6.8); fallback ending in an Attempts_Limit_Stop: `DecisionFallbackError`, trace `fallbackUsed: true` and `errorMessage` containing `limitStructuredOutputAttempts` (6.9, 17.12); `structured_output_attempts: null` in the fixture: the `ConfigError` `unset` is rethrown unchanged, one trace written, no fallback model request (17.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `structured-call.test.ts`    | With a Fake_Model and temp config dirs: valid tool answer returns the parsed value and usage; `invoke` receives `structuredOutputSchema` and `limits.structuredOutputAttempts` equal to the fixture's `structured_output_attempts` (`TEST ONLY` value) (17.6); `structured_output_attempts: null` throws `ConfigError` `unset` with key `structured_output_attempts` and the Fake_Model has zero `stream` calls (17.4); changing the fixture between two calls changes the passed limit, so the key is read per call (17.3); a Fake_Model that keeps calling the tool with invalid input ends in an Attempts_Limit_Stop: `StructuredCallError` with `stopReason: 'limitStructuredOutputAttempts'`, `configKey: 'structured_output_attempts'` and the exact message (17.8); a thrown `StructuredOutputError` and a thrown `ModelTimeoutError` become `StructuredCallError` with the original as `cause`; another result without `structuredOutput` and output failing the schema become `StructuredCallError` naming the target and `stopReason` (6.4, 6.6, 10.19, 17.9)                                                                                                              |
| `trace.test.ts`              | Schema fields and strictness (7.1, 7.2); token usage null when not reported (7.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `supabase-sink.test.ts`      | Fake client records every `from(...)` call: exactly one insert into `agent_calls` with the exact row object (8.3, 8.4, 8.5, 8.9); missing run id: error and no insert (8.7); client error message is wrapped with `agent_calls` (8.8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `supabase-sink.types.ts`     | Type-level: the service-role client type is assignable to `AgentCallsClient` (15.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `prompt-registry.test.ts`    | Load from a temp prompts dir (9.1); version mismatch names both versions and the path (9.3, 11.8); missing file and invalid header (9.4); unknown stage propagates `unknown_key` (9.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `prompt-literals.test.ts`    | Numeric-literal scan of `src/agents/prompts/` with the empty `NUMERIC_LITERAL_ALLOWLIST` (9.9, 9.10); unknown `.md` names fail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `smoke-plan.test.ts`         | Exit code examples for 10.13 to 10.15 (11.10); `pairOutcome` for all six combinations of the probe outcome table in the Live_Smoke_Test section (10.21, 11.15); README lists every `EXIT_CODES` entry (10.16)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `smoke-main.test.ts`         | `runSmoke` with injected deps and Fake_Model-backed Built_Models, no network: temp cwd without `.env.local` returns `2` and prints the path (10.3); all-null fixture config returns `3` with the "nothing configured" message (10.15); a builder that throws for the only pair returns `1` and reports both probes `failed` with the build error text (10.20, 11.15); a Decision_Probe that fails still runs the Structured_Output_Probe on the same model instance (10.19); `honored`/`ok` returns `0`; `fallback`/`ok` returns `0`; `honored`/structured `failed` returns `1` (10.13, 10.14, 10.21); the MemorySink holds the Decision_Probe trace and no Supabase client is created (10.10); a fake key value inside an error text is printed as `***` (10.11); a Structured_Output_Probe ending in an Attempts_Limit_Stop is reported `failed` with `limitStructuredOutputAttempts` in its error text and returns `1` (10.22); `structured_output_attempts: null` returns `4`, prints the key, and the builder spy has zero calls, both with fully configured targets and with an all-null fixture (10.23, 10.24, 17.12); a fixture with a YAML syntax error returns `4` (10.25) |
| `client-boundary.test.ts`    | Real-tree scan of `src/` (15.4) and of `src/agents/` (15.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `agents-source-scan.test.ts` | No explicit `any` with the four forms of `no-any.test.ts` (12.1); no Supported_Vendor_Key as a whole word outside `factory.ts` (12.2); no committed `model` / `vendor` / `provider` value of `model-config.yaml` in any `src/agents/` file, reading the committed file and asserting the mechanism on an injected sample set because all values are null today (12.3); no `??`, `\|\|` or default parameter in an expression that reads `get(`, `getByPath(` or `getJudges(` (12.4); no `.kiro` or `notes` path and no `SUPABASE_SECRET_KEY` in `src/agents/` (12.5, 15.3); only `factory.ts` imports `@strands-agents/sdk/models/` (2.1); only `structured/structured-call.ts` contains `structuredOutputSchema` in an `invoke(` call or constructs `Agent` (17.7); the `??`, `                                                                                                                                                                                                                                                                                                                                                                                                     |     | `and default-parameter check also covers every read of`structured_output_attempts` (17.5) |
| `package-pins.test.ts`       | `@strands-agents/sdk` is exactly `1.26.0`, `@anthropic-ai/sdk` is exactly `0.137.0`, `openai` and `@google/genai` have no range prefix (1.1, 1.3, 1.8); `tsx` is in `devDependencies` with no range prefix and `vite` is not a direct dependency (1.9); `scripts["smoke:models"]` is `tsx src/agents/smoke/live-smoke.ts` (10.17); no file under `src/` contains `runnerImport` and `src/agents/smoke/` has no `.mjs` file (10.17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Config changes are covered by the extended config-structure tests listed under [Config contract change](#config-contract-change-requirement-13) and [Config contract change: `structured_output_attempts`](#config-contract-change-structured_output_attempts-requirement-17); `vitest run` must pass in full afterwards (13.8, 17.11).

### Property tests

| File                               | Properties                                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `factory.property.test.ts`         | 1, 2, 3, 4 (Properties 1, 2 and 4 use a small pool of temp config dirs written once, as config-structure Property 13 does) |
| `trace.property.test.ts`           | 5, 6, 7, 8                                                                                                                 |
| `decision.property.test.ts`        | 9, 10                                                                                                                      |
| `prompt-registry.property.test.ts` | 11, 12, 13, 14                                                                                                             |
| `client-boundary.property.test.ts` | 15                                                                                                                         |
| `smoke-plan.property.test.ts`      | 16, 17, 18, 19                                                                                                             |
| `structured-call.property.test.ts` | 20 (small pool of temp config dirs, Fake_Model), 21 (pure `interpretAgentResult`)                                          |

Each correctness property is implemented by exactly one property-based test with at least 100 runs. A counterexample is reported to the owner with the shrunk input; neither the property nor the generator is weakened (`testing.md`).

### Database tests

`supabase/tests/database/agent_calls.test.sql` as specified above, run with `supabase test db` on the local stack after `supabase db reset`. The run must also show every existing pgTAP file passing unchanged (14.12).

### Failure path proof

For each new kind of test (TypeScript property tests in `src/agents/`, the source scans, the boundary test, and the pgTAP file), the implementer makes one assertion fail on purpose once, confirms `npm test` (or `supabase test db`) exits non-zero and reports the failure, then reverts the change (11.12).

### Live smoke test

`npm run smoke:models` is run by the owner after filling `model-config.yaml` and `.env.local`. It is not part of `npm test`. Its output tells the owner, per configured (vendor, model) pair, whether the pair honors the forced tool choice (`honored`), needed the Fallback_Path (`fallback`), returns valid structured output (`ok`), or rejects a request parameter such as the forced tool choice or the configured temperature (`failed` with the provider's error text).

### Steering corrections

Requirement 16 is checked by review, not by a test: product code and tests read no file under `.kiro/` (`structure.md`). The implementing task compares the edited `.kiro/steering/strands-agents.md` against the table in [Strands steering corrections](#strands-steering-corrections-requirement-16), confirms the front matter is unchanged with `git diff`, and searches the file for model ids and vendor names (16.7).

## Open questions for the owner

No open question remains in this design.

1. **Structured-output attempt bound (former open question 1). Owner decided (OQ-10):** option (b). The bound is the new top-level key `structured_output_attempts` in `app-config/model-config.yaml`, committed as `null`, validated as nullable `positiveInt` in `src/lib/config/schemas/model.ts`, and read with `get()` inside `runStructuredCall` on every call, so a `null` value throws `ConfigError` `unset` before any model request. The value is passed unchanged as `limits.structuredOutputAttempts`; an Attempts_Limit_Stop is a failed call whose error names the key; the smoke test exits `setupError` naming the key when it is `null` and skips no pair for it. The former constant `STRUCTURED_OUTPUT_ATTEMPTS` is removed from the design. See [Structured call](#structured-call-srcagentsstructuredstructured-callts), [Config contract change: `structured_output_attempts`](#config-contract-change-structured_output_attempts-requirement-17) and Requirements 6.8, 6.9, 10.22 to 10.25, 13.3, 17. The owner still sets the value itself in `model-config.yaml` before a fallback or smoke probe can run; that is a config entry, not a design question.
2. **Steering sentence on `StructuredOutputError` (former open question 2). Owner decided (OQ-11):** yes. The Requirement 16 task also corrects the "Structured output (Zod)" section; the two rows for 16.9 and 16.10 are in [Strands steering corrections](#strands-steering-corrections-requirement-16).

### Resolved in earlier revisions

- **Anthropic SDK line (first-draft open question 1).** Owner decision OQ-7: `@anthropic-ai/sdk@0.137.0`. Recorded in [D3](#d3-peer-package-versions).
- **Provider HTTP rejection of `tool_choice` (first-draft open question 2).** Owner decision OQ-8: a failed call, recorded in the trace and reported by the smoke test; no error-text matching. Recorded in [D6](#d6-forced_tool_choice_rejection).
- **Smoke runner (first-draft open question 3).** Owner decision OQ-9: `tsx`, installed as `4.23.15`; the Vite launcher is removed. Recorded in [D2](#d2-smoke-script-runner).

## Design decisions

These are technical choices made for this design. None is a psychometric value. Each is open to the owner's review.

### D1. Smoke exit codes

`0` all passed, `1` a pair failed, `2` `.env.local` missing, `3` nothing configured, `4` setup error. `1` matches Node's default for "something failed", so CI scripts that test for non-zero still work; `2` and `3` are distinct as Requirements 10.13 and 10.15 demand; `4` keeps a config-file crash, a module-load failure and a `null` `structured_output_attempts` apart from a provider failure (Requirements 10.24, 10.25).

### D2. Smoke script runner

Owner decision OQ-9. The smoke script runs with `tsx`, installed during this design phase with `npm install --save-dev --save-exact tsx@4.23.15` (`4.23.15` was npm's `latest` tag). `package.json` `devDependencies` holds `"tsx": "4.23.15"`. The npm script is `"smoke:models": "tsx src/agents/smoke/live-smoke.ts"`. The Vite `runnerImport` launcher of the first draft is removed, and `vite` is not added as a direct dependency (it stays a transitive dependency of `vitest`).

Evidence that `tsx` resolves what `src/` uses (Requirement 10.18) is in [Verification](#verification-done-for-this-design): the `@/` alias from `tsconfig.json` `paths`, extensionless relative imports, the SDK root and provider subpaths, `process.loadEnvFile`, and `process.exitCode`. Extensionless resolution depends on `package.json` having no `"type": "module"`; a later change to that field requires re-running the smoke script. Node's built-in type stripping remains unsuitable because it ignores `tsconfig.json` `paths` and needs explicit extensions (Context7 lookup 13).

### D3. Peer package versions

The SDK declares optional peers `@anthropic-ai/sdk >=0.109.1 <2.0.0`, `openai ^6.45.0`, `@google/genai ^2.6.0`. Installed exact: `openai@6.49.0` and `@google/genai@2.32.0` (the newest versions inside the declared ranges; npm's `latest` tags, `7.65.0` and `3.6.1`, are outside them). For Anthropic, the owner confirmed `0.137.0` (newest 0.x) over `1.14.0` (newest 1.x) (owner decision OQ-7, Requirement 1.8). The reason in full:

- With the 1.x SDK the provider sends API version `2026-10-21`, which rejects `temperature` on every model; the Strands provider throws before any request when `temperature` is set (`anthropic.js`, `SAMPLING_PARAMS_REMOVED_VERSION`, `_rejectRemovedSamplingParams`). The config contract requires a temperature for every stage and judge, so every call of that vendor would fail.
- With 0.x the provider sends API version `2023-06-01`, which accepts `temperature`. On that version the newest Claude models still reject any non-default temperature, so the owner's temperature choice for those models is constrained.
- The Live_Smoke_Test reports such a rejection as a failed probe with the provider's error text (Requirement 10.9). The factory does not change or drop a configured temperature (Requirements 2.11 to 2.13); the owner adjusts the temperature or the model in `model-config.yaml`. `npm` also reported that the install scripts of `@google/genai` (a no-op), `protobufjs` and, after the `tsx` install, `esbuild` were not run because of the `allowScripts` policy. Nothing in this design depends on the first two; `esbuild` (used by `tsx`) worked without its postinstall because its platform package was installed (see [Verification](#verification-done-for-this-design)).

### D4. One string entry point plus two typed ones

`buildModel(key)` serves callers that hold a Model_Target key; `buildStageModel` and `buildJudgeModel` give the exact errors of Requirements 2.8 and 3.3. A key that is both a Stage_Key and a judge id is a `contract` error instead of a silent precedence.

### D5. Timeouts

The factory wraps every provider model in `BoundedModel`, which enforces `timeout_seconds` per model request for all three vendors in the same way and produces the error of Requirements 2.6 and 3.6. The provider clients' own timeouts (`clientConfig.timeout`, `HttpOptions.timeout`) are left at their SDK defaults. A `runStructuredCall` invocation (Fallback_Path or Structured_Output_Probe) can make more than one model request (the SDK's structured-output retry), and each is bounded separately; the number of failed attempts is bounded by the owner's `structured_output_attempts` value from `model-config.yaml` (owner decision OQ-10, Requirement 17).

### D6. Forced_Tool_Choice_Rejection

Recognised by response shape only (see `isForcedToolChoiceRejection`). A provider that refuses the `tool_choice` parameter with an HTTP 400 surfaces as a `ModelError`; recognising that case would require matching the provider's message text, which `testing.md` rules out. Owner decision OQ-8 keeps this design: such a call is rethrown, recorded in the Trace_Record with `fallbackUsed: false`, and shown as a failed Decision_Probe by the Live_Smoke_Test (Requirements 5.11, 5.12). The owner picks models that honor the forced tool choice. The SDK's own internal message-substring handling (`FORCED_TOOL_CHOICE_UNSUPPORTED_MESSAGES` in `models/native-output.d.ts`) runs only when a request carries `structuredOutputSchema`, which `LLMDecisionModel` never sends; this project adds no text matching of its own.

### D7. Prompt template header and placeholders

YAML-style front matter with a single `version` key, and `{{name}}` placeholders. Both are plain text, easy to diff, and need no parser dependency.

### D8. `PROMPTS_DIR`

The prompts folder is resolved like `APP_CONFIG_DIR`: option, then `PROMPTS_DIR`, then `<cwd>/src/agents/prompts`. The implementation task adds `PROMPTS_DIR=./src/agents/prompts` to `.env.example` and a row to the environment table in `.kiro/steering/tech.md`.

### D9. Prompt version required in `agent_calls`

`prompt_stage` and `prompt_version` are `not null` in the table, and the `SupabaseSink` rejects a record without a prompt version before the insert, with an error naming `prompt_version`. This goes slightly beyond Requirement 8.7 (which names only the run id) and enforces NFR-1 for every stored call.

### D10. Test seed

Every new fast-check file uses the fixed seed `20260101` (TEST ONLY), the same value the config property tests use, documented at the top of each file.
