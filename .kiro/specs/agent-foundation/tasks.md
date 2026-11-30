# Implementation Plan: agent-foundation

## Overview

This plan builds the shared agent base layer in TypeScript, in the order the design layers it:

1. Package pins are verified.
2. The config contract gains the judge `max_tokens` / `timeout_seconds` fields and the top-level `structured_output_attempts` key.
3. The Supabase service-role client is split out of `server-only`, and the `"use client"` import-graph guard is added.
4. The model factory is built: targets, `BoundedModel`, the Fake_Model test double and the factory itself.
5. Trace record, `MemorySink`, `SupabaseSink`, the `agent_calls` migration and its pgTAP test follow.
6. The structured-call helper, the decision helper with its fallback and the prompt registry come next.
7. The live smoke test is wired last, then the source scans, the steering correction and the failure-path proofs.

Every task cites the requirement clauses it implements. Design sections are referenced by their headings in `design.md`.

**Guardrails (they apply to every task and are repeated in each task):** never run `git add`, `git commit` or `git push`; never write to `notes/`; invent no threshold or numeric config value (undecided values stay `null` and are read through the config loader); write no vendor or model name outside the factory's `VENDOR_KEY_MAP` and config values; use no explicit `any`. Unit tests use the Fake_Model and never call a real API. No task runs `npm run smoke:models`; the owner runs it.

## Tasks

- [ ] 1. Verify package pins with a test
  - Do not reinstall anything. The packages are already installed and pinned.
  - Create `src/agents/__tests__/package-pins.test.ts`. It reads `package.json` and asserts that `@strands-agents/sdk` is exactly `1.26.0` and `@anthropic-ai/sdk` is exactly `0.137.0` in `dependencies`, that `openai` and `@google/genai` are in `dependencies` with no range prefix (`^`, `~`, `>`, `<`, `*`, `x`), that `tsx` is in `devDependencies` with no range prefix, and that `vite` is not a direct dependency or devDependency.
  - If a pin is not exact in `package.json`, stop and report it to the owner instead of changing versions (1.2).
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
  - _Requirements: 1.1, 1.2, 1.3, 1.8, 1.9_

- [ ] 2. Extend the config contract
  - [ ] 2.1 Add judge generation settings and `structured_output_attempts` to the schema, the loader and the committed YAML
    - `src/lib/config/schemas/model.ts`: `judgeSchema` gains `max_tokens: positiveInt()` and `timeout_seconds: positiveNumber()`; `modelSchema` gains top-level `structured_output_attempts: positiveInt()` right after `stages` (design "Config contract change (Requirement 13)" and "Config contract change: `structured_output_attempts` (Requirement 17)").
    - `src/lib/config/models.ts`: `Judge` gains `max_tokens` and `timeout_seconds`; `JUDGE_FIELDS` becomes `vendor, model, temperature, max_tokens, timeout_seconds`; the narrowing check and the returned object cover both new fields unchanged; update the doc comments.
    - `app-config/model-config.yaml`: in both judge entries, after `temperature`, add `max_tokens: null # positive integer` and `timeout_seconds: null # positive number`; after the `stages` section and before the `embedding` comment, add the comment line and `structured_output_attempts: null # positive integer`. Change no other line.
    - Add no fallback (`??`, `||`, default parameter) for any of the new fields.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (all new values are `null`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 17.1, 17.2_

  - [ ] 2.2 Update the config test suite and fixtures for the new fields
    - `src/lib/config/__tests__/committed-config.test.ts`: `JUDGE_KEYS` adds `max_tokens` and `timeout_seconds`, the test title naming the judge keys is updated, and a new case asserts `missingKeys(readRaw("model"), ["structured_output_attempts"])` is empty.
    - `src/lib/config/__tests__/models.property.test.ts`: `JUDGE_FIELDS`, `RawSlots`, `arbJudgesWithNull` and `arbFullySetJudges` cover the two judge fields as the design table lists. Leave the bodies of Properties 11 and 12 unchanged.
    - `src/lib/config/__tests__/arbitraries.ts`: `arbJudge` adds both judge fields; `MODEL_LEAVES` adds `["structured_output_attempts", "positiveInt"]` after the stage leaves and before `embedding.provider`.
    - `src/lib/config/__tests__/parse.property.test.ts`: `judgeField` union and `NUMERIC_TARGETS` gain the two judge entries; confirm `NUMERIC_TARGETS` contains `structured_output_attempts` and add that assertion if no test lists the targets.
    - Grep the config suite for any other hard-coded judge-field or model-leaf list and extend it.
    - Run `npx vitest run src/lib/config` and `npm run typecheck`; both must pass. If a property finds a counterexample, report the shrunk example to the owner and change neither the property nor the generator.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixture values come from the existing `arbValidNumber` generators and are labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 13.6, 13.7, 13.8, 13.9, 17.10, 17.11_

- [ ] 3. Split the service-role client and guard the client boundary
  - [ ] 3.1 Create `src/lib/supabase/service-role.ts` and make `admin.ts` a re-export
    - Move the body of today's `createClient()` from `src/lib/supabase/admin.ts` into `createServiceRoleClient()` in `service-role.ts`, without `import "server-only"`.
    - `admin.ts` keeps `import "server-only"` and becomes `export { createServiceRoleClient as createClient } from "./service-role";`.
    - Confirm every existing import of `admin.ts` still type-checks (`npm run typecheck`) and existing tests pass.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`; no secret value in code.
    - _Requirements: 15.1, 15.2, 15.5_

  - [ ] 3.2 Implement the import-graph checker and the client-boundary guard test
    - Pure graph functions over a virtual file map in `src/agents/__tests__/import-graph.ts`: detect the `"use client"` / `'use client'` directive as the first statement after comments and blank lines; extract static `import … from`, side-effect `import`, `export … from` and string-literal `import()` specifiers; resolve relative and `@/` specifiers to `x.ts`, `x.tsx`, `x/index.ts`, `x/index.tsx`; treat bare packages as leaves; breadth-first walk that returns the import chain to a forbidden file.
    - `src/agents/__tests__/client-boundary.test.ts`: case 1 walks from every client module under `src/` (excluding `__tests__/`) and fails with the chain when it reaches `src/agents/models/factory.ts`, `src/agents/decision/decide.ts`, `src/agents/trace/supabase-sink.ts`, `src/lib/supabase/admin.ts` or `src/lib/supabase/service-role.ts`; case 2 walks from every file in `src/agents/` and fails when it reaches `server-only`, `admin.ts` or `service-role.ts`; assert the scanned file list is non-empty and report the client-module count; one in-memory graph with a known violation proves the failure path.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 4.4, 15.1, 15.4, 15.5_

  - [ ] 3.3 Write property test for client-boundary reachability
    - **Property 15: Client-boundary reachability matches a reference walk**
    - File `src/agents/__tests__/client-boundary.property.test.ts`; fixed seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment `// Feature: agent-foundation, Property 15: …`; check arbitrary names against the installed fast-check types and record that check in a comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 15.4**

- [ ] 4. Build the model factory
  - [ ] 4.1 Create `src/agents/models/targets.ts` with stage keys, targets and settings types
    - `STAGE_KEYS` (frozen, file order, no `content_panel`), `StageKey`, `ModelTarget`, `GenerationSettings`; the compile-time `Expect`/`Equal` check that `StageKey` equals `Exclude<keyof ModelConfig["stages"], "content_panel">`, following `src/lib/config/__tests__/get.types.ts`.
    - `BuiltModel` is added in task 4.4, once `SupportedVendorKey` exists.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 2.2, 3.1, 7.3_

  - [ ] 4.2 Implement `BoundedModel` and `ModelTimeoutError` in `src/agents/models/bounded-model.ts`
    - Extends the SDK `Model`, delegates `updateConfig`, `getConfig`, `modelInfo`, `countTokens`; `stream` aborts via an `AbortController` (linked to a caller `cancelSignal`) after `timeoutSeconds * 1000` ms for the whole call, races each `iterator.next()`, calls `iterator.return?.()`, clears the timer in `finally`.
    - `ModelTimeoutError extends ModelError` with `target`, `configKey`, `timeoutSeconds` and the exact messages of design section "BoundedModel".
    - The timeout value always comes from the caller (the factory reads it from config); no literal timeout in this module.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 2.6, 3.6_

  - [ ] 4.3 Create the Fake_Model test double in `src/agents/__tests__/fake-model.ts`
    - `FakeModel extends Model<BaseModelConfig>`, scripted per call: forced-tool answer (tool name read from `options.toolChoice`, JSON input, `stopReason: 'toolUse'`, metadata usage), text-only reply (`endTurn`), thrown error, or a stream that never yields and resolves on `cancelSignal` abort. It records every call's `StreamOptions` and the number of `stream` calls.
    - Also covers the `Agent` structured-output tool loop (valid tool input, repeated invalid tool input), so it serves the structured-call tests.
    - Never makes a network call.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values (fixture model ids are `TEST ONLY` strings); no `any`.
    - _Requirements: 11.1, 11.2_

  - [ ] 4.4 Implement the Model_Factory in `src/agents/models/factory.ts`
    - `VENDOR_KEY_MAP` (the only place with Supported_Vendor_Key strings and the only import of `@strands-agents/sdk/models/*`), `SupportedVendorKey`, `buildModel`, `buildStageModel`, `buildJudgeModel`, `MissingApiKeyError`, `apiKeySecretsForRedaction`, as in design section "Model_Factory".
    - Stage fields are read with `get("model", …)` in the order vendor, model, temperature, max_tokens, timeout_seconds; judges through `loadConfig` (id check) and `getJudges`; ConfigErrors propagate unchanged.
    - Exact own-key vendor match with an `invalid_value` error listing `Object.keys(VENDOR_KEY_MAP)`; `unknown_key` and the both-stage-and-judge `contract` error.
    - API keys are read by literal `process.env.<NAME>` only for the mapped vendor; an empty or unset key throws `MissingApiKeyError` naming the variable and `.env.example`, never the value.
    - Temperature and max_tokens are passed unchanged (Google through `params.temperature` / `params.maxOutputTokens`; OpenAI with `api: "responses"`). The result is wrapped in `BoundedModel`.
    - Add `BuiltModel` to `targets.ts`.
    - No `??`, `||` or default parameter for config fields; no model id.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; vendor names only inside `VENDOR_KEY_MAP`, model names only from config values; no `any`.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.5_

  - [ ] 4.5 Write unit tests for the factory and `BoundedModel`
    - `src/agents/__tests__/factory.test.ts`: each Supported_Vendor_Key maps to its class; the errors of 2.3, 2.7, 2.8, 3.2 (`unset` and `contract`), 3.3, 3.4, 4.2 with exact reason and key; only the mapped env variable is read (access-recording proxy over `process.env`); per vendor, the wrapped model's `getConfig()` carries temperature (including `0`) and max_tokens unchanged in the option its class reads.
    - `src/agents/__tests__/bounded-model.test.ts`: a stage timeout and a judge timeout with a non-responding Fake_Model and a few-millisecond `TEST ONLY` timeout; assert `instanceof ModelTimeoutError`, `configKey` and the exact message; caller abort still aborts; the timer is cleared after a normal stream.
    - Temp config dirs through `useTempDirs()` and `LoadOptions`; fake keys via `vi.stubEnv` / `vi.unstubAllEnvs()`; no file in `app-config/` is modified.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixture values labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.13_

  - [ ] 4.6 Write property test for stage builds stopping at the first undecided field
    - **Property 1: Stage builds stop at the first undecided field**
    - File `src/agents/__tests__/factory.property.test.ts`; small pool of temp config dirs written once; seed `20260101` (TEST ONLY), `numRuns >= 100`, feature/property tag comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 2.2, 2.3**

  - [ ] 4.7 Write property test for built models carrying configured values
    - **Property 2: Built models carry the configured values unchanged**
    - Same file as 4.6; covers every Supported_Vendor_Key and temperatures including `0`, fractions and large finite values.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 2.4, 2.5, 2.11, 2.12, 3.1, 3.5**

  - [ ] 4.8 Write property test for exact vendor key resolution
    - **Property 3: Only exact Supported_Vendor_Keys resolve**
    - Same file as 4.6; generators include case and padding variants, `toString`, `__proto__` and arbitrary strings.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 2.7, 3.4**

  - [ ] 4.9 Write property test for unknown target keys
    - **Property 4: Unknown target keys are rejected**
    - Same file as 4.6.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 2.8**

- [ ] 5. Implement the trace record and sinks
  - [ ] 5.1 Create `traceRecordSchema`, `TraceRecord` and the answer encoding in `src/agents/trace/record.ts`
    - Strict Zod object over every field of design section "Trace_Record", with the `answerSchema` union restoring `Uncertain` from `{ uncertain: true, reason? }`; `traceAnswerToJson`; no rationale, confidence or probability field; `finishedAt` must be an ISO 8601 UTC string.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 5.7, 5.10, 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10_

  - [ ] 5.2 Implement `TraceSink`, `MemorySink`, `validateTraceRecord` and `TraceRecordInvalidError` in `src/agents/trace/sink.ts`
    - `validateTraceRecord` throws `TraceRecordInvalidError` with the dotted path of the first failing field; `MemorySink.write` validates, then stores; `records()` returns write order.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 7.9, 8.1, 8.2_

  - [ ] 5.3 Implement `toAgentCallRow` and `SupabaseSink`
    - `src/agents/trace/row.ts`: pure mapping to every column of design table "`agent_calls` row" (snake_case jsonb keys); throws `SupabaseSinkError` naming `run_id` or `prompt_version` when either is null.
    - `src/agents/trace/supabase-sink.ts`: `AgentCallsClient` structural type, `SupabaseSink` with the client injected in the constructor, one `from("agent_calls").insert(row)` per record, `Insert into agent_calls failed: <message>` on client error; type-only imports from `@supabase/supabase-js`; no import of `admin.ts`, `service-role.ts` or `server-only`; no read of `SUPABASE_SECRET_KEY`.
    - `src/agents/__tests__/supabase-sink.types.ts`: type-only check that `ReturnType<typeof createServiceRoleClient>` is assignable to `AgentCallsClient` (picked up by `npm run typecheck`).
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`; no secret value in code.
    - _Requirements: 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 15.1, 15.2, 15.3_

  - [ ] 5.4 Write unit tests for the trace schema and sinks
    - `src/agents/__tests__/trace.test.ts`: schema fields and strictness; token usage `null` when not reported.
    - `src/agents/__tests__/supabase-sink.test.ts`: a fake client records every `from(...)` call; exactly one insert into `agent_calls` with the exact row object; missing run id gives an error and no insert; the client error is wrapped with `agent_calls`; no database call.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixtures labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 7.1, 7.2, 7.5, 8.3, 8.4, 8.5, 8.7, 8.8, 8.9_

  - [ ] 5.5 Write property test for the trace JSON round trip
    - **Property 5: Trace records survive a JSON round trip**
    - File `src/agents/__tests__/trace.property.test.ts`; seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment. Required by Requirement 11.11, so not optional.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 7.7, 7.10, 11.11**

  - [ ] 5.6 Write property test for invalid trace records
    - **Property 6: Invalid trace records are rejected with the failing field**
    - Same file as 5.5.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 5.7, 5.10, 7.2, 7.9**

  - [ ] 5.7 Write property test for memory sink order and values
    - **Property 7: Memory sink preserves order and values**
    - Same file as 5.5.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 8.2**

  - [ ] 5.8 Write property test for the trace-to-row mapping
    - **Property 8: Trace-to-row mapping is complete and guarded**
    - Same file as 5.5.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 8.4, 8.6, 8.7**

- [ ] 6. Add the `agent_calls` table
  - [ ] 6.1 Create the Agent_Calls_Migration
    - New file `supabase/migrations/<YYYYMMDDHHMMSS>_create_agent_calls.sql`, with the current UTC time as timestamp, later than `20261130031605`. Never edit an existing migration.
    - Columns, constraints, the `agent_calls_run_id_idx` and `agent_calls_stage_result_id_idx` indexes, RLS, revoke/grant and the `agent_calls_select_own_run` policy exactly as design section "Agent_Calls_Migration"; no insert/update/delete grant or policy for `authenticated` or `anon`; no function or trigger; no secret, key, project ref or threshold number.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 8.6, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9_

  - [ ] 6.2 Write the pgTAP test `supabase/tests/database/agent_calls.test.sql`
    - Follows `pipeline_rls.test.sql`: `begin; select plan(N); … select * from finish(); rollback;`; every case from design table "pgTAP file" (table, 22 columns, not-null columns, index, RLS, own rows, insert/update/delete denied with `42501`, Creator B sees none, anon denied, `service_role` insert, cascade on run delete); roles via `set local role` and `set local request.jwt.claims`; fixtures labeled `TEST ONLY`.
    - Run `supabase db reset` then `supabase test db` on the local stack; the new file and every existing pgTAP file must pass unchanged. If the local stack is not running, ask the owner to start it instead of skipping.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 14.10, 14.11, 14.12_

  - [ ] 6.3 Update the traceability table list in `.kiro/steering/supabase-database.md`
    - Name `agent_calls` and its access rules (service_role writes; `authenticated` selects rows of own runs only; anon none; cascade on run delete). Change nothing else in the file.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 14.13_

- [ ] 7. Checkpoint: run `npm test` and `npm run typecheck`
  - Ensure all tests pass, ask the user if questions arise.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.

- [ ] 8. Implement the Structured_Call_Helper
  - [ ] 8.1 Implement `runStructuredCall`, `interpretAgentResult` and `StructuredCallError` in `src/agents/structured/structured-call.ts`
    - `STRUCTURED_OUTPUT_ATTEMPTS_KEY` holds the key path string only. Read `get("model", "structured_output_attempts", config)` on every call before constructing the `Agent`; a `ConfigError` propagates unchanged with no model request.
    - `new Agent({ model: built.model, systemPrompt, tools: [], printer: false, retryStrategy: null, sandbox: false })`; one `invoke(input, { structuredOutputSchema: schema, limits: { structuredOutputAttempts: attempts } })` with the value unchanged.
    - Thrown errors, Attempts_Limit_Stop, missing `structuredOutput` and schema failures become `StructuredCallError` with the exact messages of design section "Structured call"; steps 5 to 7 live in the pure `interpretAgentResult`.
    - No `??`, `||` or default parameter for the attempt bound.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (the attempt bound comes only from config); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 6.8, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_

  - [ ] 8.2 Write unit tests for the structured-call helper
    - `src/agents/__tests__/structured-call.test.ts` with Fake_Model and temp config dirs: valid answer returns the parsed value and usage; `invoke` receives the schema and the fixture's `TEST ONLY` attempt value; `null` gives `ConfigError` `unset` with key `structured_output_attempts` and zero `stream` calls; changing the fixture between calls changes the passed limit; repeated invalid tool input ends in an Attempts_Limit_Stop with the exact `StructuredCallError`; thrown `StructuredOutputError` and `ModelTimeoutError` are wrapped with the original `cause`; other missing output and schema failures name the target and `stopReason`.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixture values labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 6.4, 6.6, 10.19, 17.3, 17.4, 17.6, 17.8, 17.9, 17.12_

  - [ ] 8.3 Write property test for the attempt bound
    - **Property 20: The attempt bound is passed unchanged or stops the call**
    - File `src/agents/__tests__/structured-call.property.test.ts`; small pool of temp config dirs; Fake_Model; spy on invoke options; seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 17.3, 17.4, 17.6**

  - [ ] 8.4 Write property test for agent results without valid structured output
    - **Property 21: Agent results without valid structured output are failures that name the cause**
    - Same file as 8.3; pure `interpretAgentResult`.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 6.9, 10.22, 17.8, 17.9**

- [ ] 9. Implement the Decision_Helper
  - [ ] 9.1 Implement `Criterion`, `validateCriterion`, `CriterionError` and `UNCERTAIN_VALUE` in `src/agents/decision/criterion.ts`
    - Rejects an empty key, question or choice, repeated choices, and a choice equal to `UNCERTAIN_VALUE` when `allowUncertain` is true; `allowUncertain` is required.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 5.2, 5.6_

  - [ ] 9.2 Implement `RecordingModel`, `StreamObservation` and `isForcedToolChoiceRejection` in `src/agents/decision/observe.ts`
    - Records the forced tool name, tool-use names, stop reason, usage and completion while delegating `stream`.
    - The classifier uses error class and observed shape only (not a `ModelError`, stream completed, tool forced, forced name not called, stop reason `endTurn` or `toolUse`); it reads no message text.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 5.11, 5.12, 6.1_

  - [ ] 9.3 Implement the Fallback_Path in `src/agents/decision/fallback.ts`
    - `buildFallbackSchema` (strict object; `"true"`/`"false"` for boolean; `UNCERTAIN_VALUE` and optional `reason` only when allowed), `fallbackInstruction` (fixed text with no numeric literal), `runFallback` making exactly one `runStructuredCall` and converting the answer to a string, boolean or `Uncertain`; a `ConfigError` passes through unwrapped.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 6.2, 6.3, 6.4, 6.7, 6.8_

  - [ ] 9.4 Implement `decide`, `DecisionFallbackError` and `TraceWriteError` in `src/agents/decision/decide.ts`
    - Follow steps 1 to 7 of design section "Decision_Helper": one `LLMDecisionModel` with the `RecordingModel`, one `ask` with exactly one question and explicit `uncertainty`; answer returned unchanged; one Trace_Record per call built from the Built_Model, prompt and Call_Context (`modelVersion` `null`, latency from the injected clock); fallback only on a classified Forced_Tool_Choice_Rejection; any other error, including every `ModelError`, is recorded and rethrown; a `ConfigError` from the attempt bound is recorded and rethrown unchanged; a sink failure throws `TraceWriteError` with `callOutcome`.
    - No confidence, probability or rationale anywhere.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 6.1, 6.5, 6.6, 6.7, 6.9, 7.3, 7.4, 7.6, 7.8, 4.5_

  - [ ] 9.5 Write unit tests for the decision helper and fallback
    - `src/agents/__tests__/decide.test.ts`: one `ask` with one question; answer unchanged for a tuple, `'boolean'` and `Uncertain` with reason (`instanceof Uncertain`); `uncertainty: false` removes `uncertain` from the tool enum; full Trace_Record content after a primary call with a fixed clock; other errors recorded and the same object rethrown; a scripted `ModelError` on the forced-tool request is rethrown with no `runStructuredCall` call (spy) and a trace with `fallbackUsed: false`; `CriterionError` cases.
    - `src/agents/__tests__/fallback.test.ts`: text-only rejection then a valid structured answer (answer, `fallbackUsed: true`, full trace); `Uncertain` through the fallback; fallback failure gives `DecisionFallbackError` naming target and key; exactly one fallback invoke through `runStructuredCall`; Attempts_Limit_Stop gives a trace message containing `limitStructuredOutputAttempts`; `structured_output_attempts: null` rethrows the `ConfigError` with one trace and no fallback model request.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixtures labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.8, 5.9, 5.11, 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.3, 7.4, 7.5, 7.6, 7.8, 11.6, 11.7, 11.9, 11.14, 17.4, 17.12_

  - [ ] 9.6 Write property test for the forced-tool-choice classifier
    - **Property 9: Forced_Tool_Choice_Rejection is recognised by class and shape only**
    - File `src/agents/__tests__/decision.property.test.ts`; seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 5.11, 5.12, 6.1**

  - [ ] 9.7 Write property test for the fallback schema
    - **Property 10: The fallback schema accepts exactly one allowed choice**
    - Same file as 9.6.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 6.2, 6.3**

- [ ] 10. Implement the Prompt_Registry
  - [ ] 10.1 Implement the template parser and the registry
    - `src/agents/prompt-registry/template.ts`: pure `parseTemplate` (CRLF normalized, exact three-line header, version `[0-9A-Za-z.+-]+`), `formatTemplate`, `listPlaceholders` (`{{name}}`, `name` matching `[a-z][a-z0-9_]*`; any other `{{` or `}}` invalid), `renderBody` (one pass; rejects missing, extra and placeholder-bearing values).
    - `src/agents/prompt-registry/registry.ts`: `resolvePromptsDir` (option, then `PROMPTS_DIR`, then `<cwd>/src/agents/prompts`), `loadPrompt` (calls `getPromptVersion` first, then reads the file, then compares versions exactly with the message of design section "Prompt_Registry"), `renderPrompt`, `PromptTemplateError`; reads nothing under `.kiro/`.
    - Create `src/agents/prompts/.gitkeep`. Add `PROMPTS_DIR=./src/agents/prompts` to `.env.example` and a `PROMPTS_DIR` row to the environment table in `.kiro/steering/tech.md` (design D8).
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.11, 9.12_

  - [ ] 10.2 Write unit tests and the numeric-literal scan for prompts
    - `src/agents/__tests__/prompt-registry.test.ts`: load from a temp prompts dir; version mismatch names both versions and the path; missing file and invalid header; unknown stage propagates `unknown_key`.
    - `src/agents/__tests__/prompt-literals.test.ts`: `const NUMERIC_LITERAL_ALLOWLIST: readonly string[] = [];` (empty; only the owner adds entries); strip header and placeholders, report every `/\d+(?:[.,]\d+)*/` match as `<path>: '<literal>'`; any `*.md` not named after a Prompt_Stage fails; with no templates yet, assert the folder exists and prove detection on in-memory bodies. Export the scanner for Property 14.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 9.1, 9.3, 9.4, 9.5, 9.9, 9.10, 11.8_

  - [ ] 10.3 Write property test for the template header round trip
    - **Property 11: Template header round trip**
    - File `src/agents/__tests__/prompt-registry.property.test.ts`; seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 9.2, 9.4**

  - [ ] 10.4 Write property test for rendering
    - **Property 12: Rendering fills every placeholder and keeps the text**
    - Same file as 10.3. Required by Requirement 11.11, so not optional.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 9.6, 9.12, 11.11**

  - [ ] 10.5 Write property test for placeholder mismatches
    - **Property 13: Placeholder mismatches are rejected**
    - Same file as 10.3.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 9.7**

  - [ ] 10.6 Write property test for the numeric literal finder
    - **Property 14: The numeric literal finder reports exactly the inserted literals**
    - Same file as 10.3.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 9.9, 9.10**

- [ ] 11. Checkpoint: run `npm test` and `npm run typecheck`
  - Ensure all tests pass, ask the user if questions arise.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.

- [ ] 12. Implement the Live_Smoke_Test
  - [ ] 12.1 Implement the pure smoke plan module `src/agents/smoke/plan.ts`
    - `EXIT_CODES` (`allPassed` 0, `pairFailed` 1, `envFileMissing` 2, `nothingConfigured` 3, `setupError` 4, design D1), `collectSmokePlan` (stage keys then judges; fully configured check that excludes `structured_output_attempts`; skipped targets with their null keys; first target per distinct pair, later ones as covered), `pairOutcome`, `selectExitCode` (never returns `setupError`), `redactSecrets` (longest first, `***`), `formatPairReport`.
    - The module has no imports beyond types, so the entry file can load it safely.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.9, 10.11, 10.13, 10.14, 10.15, 10.20, 10.21, 10.23, 10.24_

  - [ ] 12.2 Implement the probes in `src/agents/smoke/probes.ts`
    - `runDecisionProbe`: one `decide` call with a `MemorySink`, prompt `{ kind: "probe", text: "PROBE ONLY: …" }`, `PROBE ONLY` input, criterion `{ key: "probe", choices: ["yes", "no"], allowUncertain: false }`; outcome `honored`, `fallback` or `failed` with answer and trace latency.
    - `runStructuredOutputProbe`: one `runStructuredCall` with `PROBE ONLY` prompt and input and `PROBE_SCHEMA = z.strictObject({ probe: z.enum(["yes", "no"]) }).describe("PROBE ONLY schema")`; outcome `ok` or `failed` (the Attempts_Limit_Stop message is kept); latency from the injected clock.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 10.8, 10.10, 10.19, 10.22_

  - [ ] 12.3 Implement `runSmoke(deps)` and `realSmokeDeps()` in `src/agents/smoke/main.ts`
    - Steps 1 to 7 of design section "Live_Smoke_Test": `.env.local` check and `process.loadEnvFile`; `loadConfig("model")` errors give `setupError`; `structured_output_attempts` read before the plan, `null` gives `setupError` naming the key with no model build; plan; per called pair build (a build failure marks both probes `failed`), Decision_Probe, then Structured_Output_Probe regardless; redacted report via `apiKeySecretsForRedaction`; skipped list; `selectExitCode`. No prompt for input, no Supabase client, no side effect at import time.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`; never print a key value.
    - _Requirements: 4.5, 10.2, 10.3, 10.5, 10.6, 10.7, 10.9, 10.10, 10.11, 10.12, 10.19, 10.20, 10.23, 10.24, 10.25_

  - [ ] 12.4 Add the `tsx` entry file and the npm script
    - `src/agents/smoke/live-smoke.ts`: only the dynamic `import("./main")` chain from the design, setting `process.exitCode` and mapping a load failure to `EXIT_CODES.setupError`; no top-level `await`.
    - `package.json` `scripts` gains `"smoke:models": "tsx src/agents/smoke/live-smoke.ts"`. Add no launcher file (`.mjs` or other) and no `runnerImport`.
    - Do not run `npm run smoke:models` or the entry file. The design's one-off `tsx` check of the module-load failure path is left to the owner; list it in the task report.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 10.1, 10.17, 10.18, 10.25_

  - [ ] 12.5 Write `src/agents/README.md`
    - Purpose of each module; how to run the smoke test (create `.env.local` from `.env.example`, set the needed values in `app-config/model-config.yaml`, run `npm run smoke:models`; not part of `npm test`); the output fields per pair; every `EXIT_CODES` entry with its number and meaning.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 10.1, 10.16_

  - [ ] 12.6 Write unit tests for the smoke modules and extend the pin test
    - `src/agents/__tests__/smoke-plan.test.ts`: exit-code examples for 10.13 to 10.15; `pairOutcome` for all six probe combinations; README lists every `EXIT_CODES` entry.
    - `src/agents/__tests__/smoke-main.test.ts` with injected deps and Fake_Model-backed Built_Models: missing `.env.local` gives `2` with the path; all-null config gives `3`; a throwing builder gives `1` with both probes `failed`; a failed Decision_Probe still runs the Structured_Output_Probe on the same model; `honored`/`ok` and `fallback`/`ok` give `0`; `honored`/structured `failed` gives `1`; the MemorySink holds the probe trace and no Supabase client is created; a fake key in an error text prints as `***`; an Attempts_Limit_Stop is `failed` with `limitStructuredOutputAttempts`; `structured_output_attempts: null` gives `4`, names the key, and the builder spy has zero calls (with configured and with all-null targets); a YAML syntax error gives `4`.
    - `src/agents/__tests__/package-pins.test.ts`: add that `scripts["smoke:models"]` is `tsx src/agents/smoke/live-smoke.ts`, that no file under `src/` contains `runnerImport`, and that `src/agents/smoke/` has no `.mjs` file.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values (fixtures labeled `TEST ONLY`); no vendor/model names outside the factory map and config values; no `any`.
    - _Requirements: 10.3, 10.10, 10.11, 10.13, 10.14, 10.15, 10.16, 10.17, 10.19, 10.20, 10.21, 10.22, 10.23, 10.24, 10.25, 11.10, 11.15, 17.12_

  - [ ] 12.7 Write property test for the smoke plan
    - **Property 16: Smoke plan covers every target once**
    - File `src/agents/__tests__/smoke-plan.property.test.ts`, generators based on config-structure `arbModelConfig`; seed `20260101` (TEST ONLY), `numRuns >= 100`, tag comment.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.23**

  - [ ] 12.8 Write property test for exit code selection
    - **Property 17: Exit code selection from probe outcomes**
    - Same file as 12.7.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 10.13, 10.14, 10.15, 10.21, 10.24**

  - [ ] 12.9 Write property test for redaction
    - **Property 18: Redaction removes every key value**
    - Same file as 12.7.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 4.5, 10.11**

  - [ ] 12.10 Write property test for pair reports
    - **Property 19: Pair reports contain every required field**
    - Same file as 12.7.
    - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
    - **Validates: Requirements 10.9, 10.20**

- [ ] 13. Write the agents source-scan test
  - `src/agents/__tests__/agents-source-scan.test.ts` over every file in `src/agents/`: no explicit `any` (the four forms of `src/lib/config/__tests__/no-any.test.ts`); no Supported_Vendor_Key as a whole word outside `models/factory.ts`; no committed `model` / `vendor` / `provider` value of `model-config.yaml` (read the committed file; prove the mechanism on an injected sample set because all values are `null` today); no `??`, `||` or default parameter in an expression that reads `get(`, `getByPath(` or `getJudges(`, including every read of `structured_output_attempts`; no `.kiro` or `notes` path and no `SUPABASE_SECRET_KEY`; only `factory.ts` imports `@strands-agents/sdk/models/`; only `structured/structured-call.ts` constructs `Agent` or passes `structuredOutputSchema` to `invoke(`.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
  - _Requirements: 2.1, 2.9, 2.10, 12.1, 12.2, 12.3, 12.4, 12.5, 15.3, 17.5, 17.7_

- [ ] 14. Correct `.kiro/steering/strands-agents.md`
  - Apply exactly the seven rows of design table "Strands steering corrections (Requirement 16)", including the "Structured output (Zod)" rows for 16.9 and 16.10. Change no other line.
  - Keep the front matter (`inclusion: fileMatch`, `fileMatchPattern`) byte for byte; confirm with `git diff` (read-only).
  - Search the edited file for model ids and vendor names; allow only the SDK provider subpaths and class names allowed by `tech.md`, `GoogleModel`, and content the file already held.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10_

- [ ] 15. Prove the failure path of each new kind of test
  - For each new kind of test (TypeScript unit tests, property tests in `src/agents/`, the source scans, the client-boundary test and the pgTAP file), make one assertion fail on purpose once, confirm that `npm test` (or `supabase test db`) exits non-zero and reports the failure, then revert the change and confirm green again. Report each proof.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.
  - _Requirements: 11.12_

- [ ] 16. Final checkpoint: run `npm test`, `npm run typecheck` and `supabase test db`
  - Ensure all tests pass, ask the user if questions arise. Then list the files for the owner to commit; do not commit them.
  - Guardrails: no git add/commit/push; no writes to `notes/`; no invented thresholds or numeric values; no vendor/model names outside the factory map and config values; no `any`.

## Notes

- Tasks marked with `*` are optional property tests and can be skipped for a faster MVP. Properties 5 and 12 are not optional because Requirement 11.11 requires them. Unit tests, source scans, the client-boundary test and the pgTAP file are required by Requirements 11, 12, 14.10 and 15.4, so they are not marked optional.
- The config-suite properties for judge fields (config-structure Properties 11 and 12) are extended in task 2.2, not repeated here.
- Each property test uses fast-check with the fixed seed `20260101` (TEST ONLY, design D10) and `numRuns >= 100`. A counterexample is reported to the owner with its shrunk input. Neither the property nor the generator is weakened.
- Property tasks that share a file are placed in separate waves.
- `npm run smoke:models` is never run by a task. The owner runs it after filling `model-config.yaml` and `.env.local`. The one-off `tsx` module-load check from the design is also left to the owner (task 12.4).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2.1", "3.1", "4.1"] },
    { "id": 1, "tasks": ["2.2", "3.2", "4.2", "4.3"] },
    { "id": 2, "tasks": ["3.3", "4.4", "6.1"] },
    { "id": 3, "tasks": ["4.5", "4.6", "5.1", "6.2", "6.3"] },
    { "id": 4, "tasks": ["4.7", "5.2"] },
    { "id": 5, "tasks": ["4.8", "5.3"] },
    { "id": 6, "tasks": ["4.9", "5.4", "5.5"] },
    { "id": 7, "tasks": ["5.6"] },
    { "id": 8, "tasks": ["5.7"] },
    { "id": 9, "tasks": ["5.8"] },
    { "id": 10, "tasks": ["7"] },
    { "id": 11, "tasks": ["8.1", "9.1", "10.1"] },
    { "id": 12, "tasks": ["8.2", "8.3", "9.2", "10.2", "10.3"] },
    { "id": 13, "tasks": ["8.4", "9.3", "10.4"] },
    { "id": 14, "tasks": ["9.4", "10.5"] },
    { "id": 15, "tasks": ["9.5", "9.6", "10.6"] },
    { "id": 16, "tasks": ["9.7"] },
    { "id": 17, "tasks": ["11"] },
    { "id": 18, "tasks": ["12.1"] },
    { "id": 19, "tasks": ["12.2", "12.7"] },
    { "id": 20, "tasks": ["12.3", "12.8"] },
    { "id": 21, "tasks": ["12.4", "12.9"] },
    { "id": 22, "tasks": ["12.5", "12.10"] },
    { "id": 23, "tasks": ["12.6", "13", "14"] },
    { "id": 24, "tasks": ["15"] },
    { "id": 25, "tasks": ["16"] }
  ]
}
```
