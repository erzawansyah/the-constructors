# Requirements Document

> **Superseded in part:** Requirement 5.11, the Provider_Error sentence of the Forced_Tool_Choice_Rejection glossary entry, and test requirement 11.14 are superseded by Requirement 1 of `.kiro/specs/interviewer-agent/requirements.md`. A provider rejection of the forced tool choice now follows that requirement, not the "failed call, no Fallback_Path" rule written below.

## Introduction

Agent-foundation is the base layer that every pipeline agent of The Constructors uses. It contains no pipeline agent; the interviewer gets its own spec next.

The layer has six parts plus three supporting changes:

1. The Strands Agents TypeScript SDK, installed at the exact version the steering was verified against.
2. A Model_Factory that builds a Strands `Model` for a stage or a content-panel judge of `app-config/model-config.yaml`.
3. A Decision_Helper that wraps `LLMDecisionModel` for one criterion per call, keeps `Uncertain` as a class and falls back to structured output when a provider rejects the forced tool choice.
4. A Trace_Record type with a TraceSink interface, an in-memory sink for tests and a Supabase sink that writes one row per call to a new `agent_calls` table.
5. A Prompt_Registry that loads versioned prompt templates from `src/agents/prompts/` and checks each version against `prompt_versions` in `model-config.yaml`.
6. A Live_Smoke_Test script, outside `npm test` and run with `tsx`, that makes two cheap probe calls per fully configured (vendor, model) pair: one Decision_Probe and one Structured_Output_Probe.

Supporting changes:

- `.kiro/steering/strands-agents.md` is corrected to match SDK 1.26.0 as installed (Requirement 16).

- The judge entries of `model-config.yaml` gain `max_tokens` and `timeout_seconds`, so judge models get the same generation settings as stage models (Requirement 13). This extends the config-structure contract (config-structure Requirements 6.8 and 6.11).
- One new migration adds the `agent_calls` table with its RLS rules and a pgTAP test file (Requirement 14). No existing migration changes.
- `model-config.yaml` gains one global key, `structured_output_attempts`, with the value `null`, that bounds the structured-output retries of every SDK `Agent` structured-output call (Requirement 17). This also extends the config-structure contract.

The requirements build on code that exists today:

- Config loader in `src/lib/config/`: `get`, `getByPath`, `isSet`, `loadConfig`, `getJudges` (and the pure `getJudgesFrom`) in `models.ts`, `getPromptVersion`, `PROMPT_STAGES`, `getConfigHash`, and `ConfigError` with the reasons `unset`, `unknown_key`, `invalid_type`, `invalid_value`, `file_missing`, `yaml_syntax` and `contract`.
- Judge schema `judgeSchema` in `src/lib/config/schemas/model.ts` with `id`, `vendor`, `model`, `temperature`; the stage schema `stageSchema` with `vendor`, `model`, `temperature` (`nonNegativeNumber`), `max_tokens` (`positiveInt`), `timeout_seconds` (`positiveNumber`).
- Judge field lists in the config tests: `JUDGE_FIELDS` in `src/lib/config/models.ts` and `src/lib/config/__tests__/models.property.test.ts` (Property 11, generators `arbJudgesWithNull` and `arbFullySetJudges`), `JUDGE_KEYS` in `committed-config.test.ts`, `arbJudge` in `arbitraries.ts`, and the judge numeric target (`judgeField: "temperature"`) in `parse.property.test.ts`.
- `app-config/model-config.yaml`: `stages.<stage>.{vendor, model, temperature, max_tokens, timeout_seconds}` for `interviewer`, `literature`, `item_writer`, `language_reviewer`, `persona_simulator` and `reporter`; `stages.content_panel.judges[]` with `{id, vendor, model, temperature}`; `embedding.provider`; `prompt_versions.<prompt stage>`. All vendor, model and generation values are `null` today.
- Service-role client `createClient()` in `src/lib/supabase/admin.ts` (imports `server-only`, reads `SUPABASE_SECRET_KEY` through `checkSecretEnv()`).
- Migrations in `supabase/migrations/`: `pipeline_runs` (with `creator_id`) and `stage_results` in `20261130030918_create_pipeline_traceability.sql`; grants and RLS in `20261130031236_rls_and_privileges.sql` (revoke from `public, anon, authenticated`, grant to `service_role`, `select` to `authenticated` with a policy on `run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))`).
- pgTAP tests in `supabase/tests/database/`, among them `pipeline_rls.test.sql`, `anon_denied.test.sql`, `schema_objects.test.sql` and `security_hardening.test.sql` (RLS enabled on every public table).

No requirement in this document sets a threshold, loop bound, vendor-to-stage mapping, model id or generation setting. Every such value stays an owner decision read through the config loader.

## Glossary

- **SDK**: the Strands Agents TypeScript SDK, npm package `@strands-agents/sdk`.
- **SDK_Types**: the `.d.ts` files of the installed SDK under `node_modules/@strands-agents/sdk`. Primary source of truth for every SDK API used.
- **Context7**: the Context7 MCP server, the secondary source for SDK and provider-package documentation.
- **Model_Config**: the file `app-config/model-config.yaml`, read only through the config loader in `src/lib/config/`.
- **Config_Loader**: the module `src/lib/config/` and its public functions (`get`, `getByPath`, `isSet`, `loadConfig`, `getJudges`, `getPromptVersion`, `getConfigHash`).
- **ConfigError**: the error class exported by `src/lib/config/errors.ts`, with a `key`, a `reason` and a `file`.
- **Null_Value**: `null`, an absent key or `""` in a config file; the owner has not decided the value (config-structure Requirement 10.7).
- **Stage_Key**: one of the keys under `stages` in Model_Config that holds generation settings directly: `interviewer`, `literature`, `item_writer`, `language_reviewer`, `persona_simulator`, `reporter`.
- **Judge**: one entry of `stages.content_panel.judges` in Model_Config, identified by its `id`.
- **Judge_Fields**: the fields of a Judge other than `id`, in this order: `vendor`, `model`, `temperature`, `max_tokens`, `timeout_seconds`.
- **Model_Target**: either a Stage_Key or a Judge id; the unit the Model_Factory builds a model for.
- **Vendor_Key**: the string value of a `vendor` field, or of `embedding.provider`, in Model_Config.
- **Supported_Vendor_Key**: one of exactly three Vendor_Keys, `anthropic`, `google` and `openai`, matching the SDK provider subpaths `@strands-agents/sdk/models/anthropic`, `@strands-agents/sdk/models/google` and `@strands-agents/sdk/models/openai`. The same spelling applies to `embedding.provider`.
- **Vendor_Key_Map**: the constant inside the Model_Factory that maps each Supported_Vendor_Key to its provider class and its API_Key_Variable. The only place in code where a vendor name appears.
- **API_Key_Variable**: the environment variable holding the API key of a vendor: `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY` or `OPENAI_API_KEY`.
- **Model_Factory**: the single module in `src/agents/` that builds a Strands `Model` for a Model_Target.
- **Built_Model**: the value the Model_Factory returns: the Strands `Model` instance plus the resolved Generation_Settings, the Vendor_Key and the model id, for tracing.
- **Generation_Settings**: the values read from Model_Config for a Model_Target: `temperature`, `max_tokens` and `timeout_seconds`, for a Stage_Key and for a Judge alike.
- **Decision_Helper**: the module in `src/agents/` that asks one criterion per call through `LLMDecisionModel` and returns a Decision_Result.
- **Criterion**: one closed-choice question: a key, a question text and choices that are either `'boolean'` or a tuple of strings, plus whether `Uncertain` is allowed.
- **Uncertain**: the `Uncertain` class exported by the SDK, used for an answer the model marks as uncertain.
- **Forced_Tool_Choice_Rejection**: a failure of an `LLMDecisionModel` call in which the provider completed its response without calling the forced tool. It is recognised by error class and the observed response shape only, never by error message text. A provider HTTP error that refuses the forced tool choice is a Provider_Error, not a Forced_Tool_Choice_Rejection.
- **Provider_Error**: an error raised by the provider while handling a request, including an HTTP rejection of a request parameter such as the forced tool choice or the temperature. In SDK 1.26.0 it surfaces as a `ModelError`.
- **Fallback_Path**: the second attempt the Decision_Helper makes after a Forced_Tool_Choice_Rejection: an SDK `Agent` call with a Zod structured-output schema that allows exactly one of the Criterion's choices.
- **Decision_Result**: the Decision_Helper's return value: the answer, the Trace_Record of the call, and whether the Fallback_Path was used.
- **Trace_Record**: the one record type written for every agent call, including every Decision_Helper call. A Decision_Helper call is a measurement, not a decision taken without asking the Creator.
- **Call_Context**: the execution context given by the caller: run id (optional for the Live_Smoke_Test), stage result id (optional), Model_Target, prompt stage, and item id, criterion key or indicator when present.
- **TraceSink**: the interface that accepts Trace_Records.
- **Memory_Sink**: the TraceSink implementation that keeps Trace_Records in memory, for tests.
- **Supabase_Sink**: the TraceSink implementation that writes Trace_Records to the Agent_Calls_Table through a Supabase client running as `service_role`.
- **Agent_Calls_Table**: the new table `public.agent_calls`, one row per Trace_Record.
- **Agent_Calls_Migration**: the new migration file in `supabase/migrations/` that creates the Agent_Calls_Table, its grants and its RLS policies.
- **Creator**: a signed-in user with the database role `authenticated` who owns pipeline runs through `pipeline_runs.creator_id`.
- **Prompt_Stage**: one value of `PROMPT_STAGES` in `src/lib/config/prompt-stages.ts`.
- **Prompt_Template**: a file `src/agents/prompts/<Prompt_Stage>.md` with a Version_Header and a template body.
- **Version_Header**: the header block at the top of a Prompt_Template that states the template's version string. The design fixes the exact syntax.
- **Placeholder**: a named slot in a template body that the Prompt_Registry fills with a value read through the Config_Loader or given by the caller.
- **Prompt_Registry**: the module in `src/agents/` that loads and renders Prompt_Templates.
- **Numeric_Literal_Allowlist**: the explicit list, kept in the prompt source-scan test, of numeric literals permitted in a template body. The list is empty; only the owner adds entries.
- **Live_Smoke_Test**: the script that probes each fully configured (vendor, model) pair against the real provider API with one Decision_Probe and one Structured_Output_Probe.
- **Decision_Probe**: the Live_Smoke_Test's one Decision_Helper call per Model_Pair. Its outcome is `honored` (the primary path answered), `fallback` (the Fallback_Path answered) or `failed`.
- **Structured_Output_Probe**: the Live_Smoke_Test's one SDK `Agent` call per Model_Pair, through the same Built_Model as the Decision_Probe, with a small Zod structured-output schema labeled `PROBE ONLY`. Its outcome is `ok` or `failed`.
- **Smoke_Runner**: the npm package `tsx`, which runs the Live_Smoke_Test's TypeScript source directly.
- **Strands_Steering**: the steering file `.kiro/steering/strands-agents.md`.
- **Model_Pair**: a distinct combination of Vendor_Key and model id found in Model_Config, across Stage_Keys and Judges.
- **Fake_Model**: a test double that implements the SDK `Model` interface and returns scripted responses without a network call.
- **Server_Only_Package**: the npm package `server-only`, which throws when imported outside a Next.js server bundle.
- **Config_Test_Suite**: all test files under `src/lib/config/__tests__/`.
- **Structured_Output_Attempts_Key**: the top-level key `structured_output_attempts` in Model_Config. Its value is the owner's bound on failed structured-output attempts per SDK `Agent` structured-output call, passed to the SDK as `InvokeOptions.limits.structuredOutputAttempts`.
- **Structured_Call_Helper**: the one module in `src/agents/` that makes a single SDK `Agent` structured-output invocation. The Fallback_Path and the Structured_Output_Probe both call the SDK through it.
- **Attempts_Limit_Stop**: an `AgentResult` with `stopReason` `'limitStructuredOutputAttempts'` and no `structuredOutput`.

## Requirements

### Requirement 1: SDK installation and API sources

**User Story:** As the owner, I want the SDK pinned to the version the steering was checked against, so that every API used in this spec matches the documented signatures.

#### Acceptance Criteria

1. THE project SHALL declare `@strands-agents/sdk` in `package.json` `dependencies` with the exact version `1.26.0`, without a range prefix.
2. IF `@strands-agents/sdk@1.26.0` cannot be installed, THEN THE implementer SHALL stop the task and report the npm error to the owner, without installing any other version.
3. WHERE a provider subpath used by the Model_Factory requires a peer package, THE project SHALL declare that peer package with an exact version that satisfies the SDK's declared peer range, and THE implementer SHALL report each chosen peer version to the owner.
4. THE implementation SHALL use only SDK members whose signatures are confirmed in SDK_Types.
5. WHEN SDK_Types and Context7 disagree on an API, THE implementation SHALL follow SDK_Types, and THE implementer SHALL report the difference to the owner.
6. THE design document SHALL list every Context7 lookup made for the SDK and for each provider package the Model_Factory touches, with what each lookup settled.
7. THE implementation SHALL use no example or API taken from the Python SDK documentation.
8. THE project SHALL declare the peer package `@anthropic-ai/sdk` in `package.json` `dependencies` with the exact version `0.137.0`, without a range prefix (owner decision OQ-7).
9. THE project SHALL declare the Smoke_Runner `tsx` in `package.json` `devDependencies` with an exact version, without a range prefix, and THE implementer SHALL report the chosen version to the owner.

### Requirement 2: Model factory for stages

**User Story:** As an agent developer, I want one factory that builds a Strands model for a stage from Model_Config, so that no agent constructs a provider model inline and every missing owner decision stops the run.

#### Acceptance Criteria

1. THE Model_Factory SHALL be one module in `src/agents/` and SHALL be the only module in `src/` that imports a provider class from an SDK provider subpath.
2. WHEN the Model_Factory is asked for a Stage_Key, THE Model_Factory SHALL read `stages.<Stage_Key>.vendor`, `stages.<Stage_Key>.model`, `stages.<Stage_Key>.temperature`, `stages.<Stage_Key>.max_tokens` and `stages.<Stage_Key>.timeout_seconds` through the Config_Loader `get` function.
3. IF any of the five fields of requirement 2.2 is a Null_Value, THEN THE Model_Factory SHALL propagate the ConfigError with reason `unset` and the key `stages.<Stage_Key>.<field>` raised by the Config_Loader.
4. WHEN all five fields are set and the vendor is a Supported_Vendor_Key, THE Model_Factory SHALL return a Built_Model whose `Model` is an instance of the provider class mapped to that vendor in the Vendor_Key_Map.
5. THE Model_Factory SHALL pass the configured model id, temperature and max_tokens to the provider class, and SHALL return them unchanged in the Built_Model.
6. WHEN a model call built for a Stage_Key runs longer than `stages.<Stage_Key>.timeout_seconds`, THE Model_Factory's model SHALL abort the call with an error that names the Stage_Key and the key `stages.<Stage_Key>.timeout_seconds`.
7. IF the vendor value is not a Supported_Vendor_Key, THEN THE Model_Factory SHALL throw a ConfigError with reason `invalid_value`, the key `stages.<Stage_Key>.vendor`, and a message that lists the Supported_Vendor_Keys.
8. IF the Model_Factory is asked for a key that is not a Stage_Key or a Judge id, THEN THE Model_Factory SHALL throw a ConfigError with reason `unknown_key` that names the requested key.
9. THE Model_Factory SHALL supply no default, fallback or literal value for any vendor, model id or Generation_Settings field.
10. THE Model_Factory SHALL contain no model id; model ids SHALL come only from Model_Config values.
11. THE Model_Factory SHALL pass the configured temperature of every Model_Target to the provider class unchanged for every Supported_Vendor_Key, and SHALL apply no vendor-specific or model-specific change, removal or substitution to the temperature.
12. WHERE a provider class reads temperature and maximum output tokens from a provider-specific options field instead of the SDK's common model options, THE Model_Factory SHALL pass the configured temperature and max_tokens through that provider-specific field.
13. IF a provider rejects the configured temperature for a model, THEN THE Model_Factory SHALL leave the temperature unchanged, and the rejection SHALL surface as a Provider_Error of the model call (Requirements 5.9 and 10.9).

### Requirement 3: Model factory for content-panel judges

**User Story:** As an agent developer, I want the factory to build a model for each content-panel judge, so that the panel uses the judges and generation settings the owner configured.

#### Acceptance Criteria

1. WHEN the Model_Factory is asked for a Judge id, THE Model_Factory SHALL read the judges through the Config_Loader `getJudges` function and SHALL build the model from the Judge with that id.
2. IF `getJudges` throws a ConfigError (reason `unset` with key `stages.content_panel.judges.<i>.<field>` for any of the Judge_Fields, or reason `contract` for fewer than two distinct vendors), THEN THE Model_Factory SHALL propagate that ConfigError unchanged.
3. IF the requested Judge id is not present in `stages.content_panel.judges`, THEN THE Model_Factory SHALL throw a ConfigError with reason `unknown_key` and the key `stages.content_panel.judges`, naming the requested id.
4. IF a Judge's vendor is not a Supported_Vendor_Key, THEN THE Model_Factory SHALL throw a ConfigError with reason `invalid_value` and the key `stages.content_panel.judges.<i>.vendor`.
5. WHEN the Model_Factory builds a Judge model, THE Model_Factory SHALL pass the Judge's model id, temperature and max_tokens to the provider class and SHALL return them unchanged in the Built_Model.
6. WHEN a model call built for a Judge runs longer than the Judge's `timeout_seconds`, THE Model_Factory's model SHALL abort the call with an error that names the Judge id and the key `stages.content_panel.judges.<i>.timeout_seconds`.

### Requirement 4: API keys

**User Story:** As the owner, I want API keys read only from server-side environment variables, so that no key reaches the browser, the config files or the logs.

#### Acceptance Criteria

1. WHEN the Model_Factory builds a model for a Supported_Vendor_Key, THE Model_Factory SHALL read the API key from the API_Key_Variable mapped to that vendor in the Vendor_Key_Map, by literal `process.env.<NAME>` access.
2. IF the API_Key_Variable is unset or an empty string, THEN THE Model_Factory SHALL throw an error whose message names the variable and refers to `.env.example`, and whose message contains no key value.
3. THE Model_Factory SHALL read an API_Key_Variable only when it builds a model for the vendor mapped to that variable.
4. THE Model_Factory and the Decision_Helper SHALL be importable only from server code, and no module marked `"use client"` SHALL import either of them directly or indirectly; Requirement 15 governs how this boundary is enforced.
5. THE Model_Factory, the Decision_Helper, the TraceSinks and the Live_Smoke_Test SHALL write no API key value into a Trace_Record, a log line, an error message or standard output.

### Requirement 5: Decision helper, primary path

**User Story:** As an agent developer, I want one call per criterion that returns the model's answer exactly as given, so that panel ratings, language flags and checklist judgements are never reinterpreted.

#### Acceptance Criteria

1. WHEN the Decision_Helper is called with a Built_Model, a system prompt, an input text, one Criterion and a Call_Context, THE Decision_Helper SHALL construct an `LLMDecisionModel` with the Built_Model's `Model` and call `ask` once with a question map that contains exactly that one Criterion.
2. THE Decision_Helper SHALL accept exactly one Criterion per call.
3. WHEN `ask` returns, THE Decision_Helper SHALL return the answer of the Criterion's key unchanged in the Decision_Result.
4. WHEN the answer is an instance of Uncertain, THE Decision_Helper SHALL return that Uncertain instance, including its `reason` when present.
5. THE Decision_Helper SHALL return an answer that is either one of the Criterion's choices or an instance of Uncertain, and SHALL coerce no answer into another choice, a string label or a number.
6. WHERE the Criterion disallows Uncertain, THE Decision_Helper SHALL pass `uncertainty: false` to the question.
7. THE Decision_Helper SHALL return no confidence or probability value, and SHALL write none into the Trace_Record.
8. WHEN the call completes, THE Decision_Helper SHALL write exactly one Trace_Record for the call to the TraceSink given by the caller, with `fallback_used` set to false.
9. IF the `ask` call fails with an error other than a Forced_Tool_Choice_Rejection, THEN THE Decision_Helper SHALL write a Trace_Record with the error message and SHALL rethrow the original error.
10. THE Decision_Helper SHALL write no rationale into a Trace_Record.
11. IF the `ask` call fails with a Provider_Error that rejects the forced tool choice, THEN THE Decision_Helper SHALL treat the call as a failed call under requirement 5.9, with `fallback_used` set to false, and SHALL make no Fallback_Path call (owner decision OQ-8).
12. THE Decision_Helper SHALL classify an error as a Forced_Tool_Choice_Rejection by error class and observed response shape only, and SHALL inspect no error message text for the classification.

### Requirement 6: Decision helper, fallback path

**User Story:** As the owner, I want a defined fallback when a provider rejects the forced tool choice, so that the panel can still use that provider and the report shows that the fallback was used.

#### Acceptance Criteria

1. WHEN the `ask` call fails with a Forced_Tool_Choice_Rejection, THE Decision_Helper SHALL make one Fallback_Path call with the same Built_Model, system prompt, input text and Criterion.
2. THE Fallback_Path SHALL use a Zod structured-output schema whose answer field accepts exactly one value from the Criterion's choices, and the instruction text of the Fallback_Path SHALL ask the model to choose exactly one of those choices.
3. WHERE the Criterion allows Uncertain, THE Fallback_Path schema SHALL also accept a dedicated uncertain value, and THE Decision_Helper SHALL return that value as an instance of Uncertain.
4. WHEN the Fallback_Path returns, THE Decision_Helper SHALL validate the structured output with the Zod schema and return the parsed answer in the Decision_Result.
5. WHEN the Fallback_Path is used, THE Decision_Helper SHALL write a Trace_Record with `fallback_used` set to true and the text of the Forced_Tool_Choice_Rejection.
6. IF the Fallback_Path call fails or its output fails Zod validation, THEN THE Decision_Helper SHALL write a Trace_Record with `fallback_used` set to true and the error message, and SHALL throw an error that names the Model_Target and the Criterion key.
7. THE Decision_Helper SHALL make at most one Fallback_Path call per Decision_Helper call.
8. THE Decision_Helper SHALL make the Fallback_Path call through the Structured_Call_Helper, so that the Fallback_Path is bounded by the Structured_Output_Attempts_Key (Requirement 17).
9. IF the Fallback_Path call ends in an Attempts_Limit_Stop, THEN THE Decision_Helper SHALL treat the Fallback_Path call as failed under requirement 6.6, and the Trace_Record error message SHALL name the stop reason `limitStructuredOutputAttempts`.

### Requirement 7: Trace record

**User Story:** As the owner, I want one record type for every agent call, so that reports can cite the model, settings and prompt behind every answer (NFR-1).

#### Acceptance Criteria

1. THE Trace_Record type SHALL contain the following fields: stage (Stage_Key, or `content_panel` for a Judge), judge id when the Model_Target is a Judge, prompt stage, run id, stage result id, item id, criterion key, indicator, vendor, model id, model version, temperature, the other Generation_Settings, prompt version, answer, `fallback_used`, latency in milliseconds, token usage, error message, and timestamp.
2. THE Trace_Record type SHALL contain no rationale field.
3. THE Trace_Record SHALL take vendor, model id and Generation_Settings from the Built_Model used for the call.
4. THE Trace_Record SHALL take the prompt version from the Prompt_Registry result used for the call.
5. WHEN the provider reports token usage, THE Trace_Record SHALL hold the reported values; WHEN the provider reports no token usage, THE Trace_Record SHALL hold null for token usage.
6. WHEN the provider reports a model id or version in the call metadata, THE Trace_Record SHALL hold the reported value; WHEN the provider reports no model version, THE Trace_Record SHALL hold null for model version.
7. WHEN the answer is an instance of Uncertain, THE Trace_Record SHALL store the answer in a form that marks it as Uncertain and keeps its reason, distinct from every string choice.
8. THE Trace_Record SHALL record the timestamp as an ISO 8601 UTC string taken when the call finished.
9. THE Trace_Record type SHALL be validated by a Zod schema, and every TraceSink SHALL reject a record that fails the schema with an error naming the failing field.
10. FOR ALL valid Trace_Records, serializing a record to JSON and parsing the JSON with the Trace_Record schema SHALL produce an equivalent record, with Uncertain answers restored as Uncertain (round-trip property).

### Requirement 8: Trace sinks

**User Story:** As an agent developer, I want a sink interface with an in-memory and a Supabase implementation, so that tests read traces without a database and the worker persists one row per call.

#### Acceptance Criteria

1. THE TraceSink interface SHALL expose one asynchronous write operation that accepts one Trace_Record.
2. WHEN the Memory_Sink receives Trace_Records, THE Memory_Sink SHALL return them in write order and with field values equal to the records written.
3. THE Supabase_Sink SHALL write through a Supabase client that runs as `service_role`, using the Supabase client query builder; Requirement 15 governs how the Supabase_Sink obtains that client.
4. THE Supabase_Sink SHALL write only to the Agent_Calls_Table, one row per Trace_Record.
5. THE Supabase_Sink SHALL write no row to `stage_results` or `agent_decisions`; `stage_results` rows belong to the stage runner of a later spec, and `agent_decisions` rows belong to later agent specs that make FR-ASK-3 decisions with an explicit rationale.
6. THE Supabase_Sink SHALL map every Trace_Record field to the Agent_Calls_Table column defined for that field in Requirement 14.2, and THE design SHALL list the field-to-column mapping.
7. IF a Trace_Record has no run id, THEN THE Supabase_Sink SHALL throw an error that names the missing run id and SHALL write no row.
8. IF the Supabase client returns an error, THEN THE Supabase_Sink SHALL throw an error that includes the table name `agent_calls` and the client error message.
9. THE Supabase_Sink SHALL be covered by unit tests that use a fake Supabase client and assert the exact table name and row objects; THE Supabase_Sink SHALL make no database call in `npm test`.

### Requirement 9: Prompt registry

**User Story:** As the owner, I want prompt templates versioned in files and checked against Model_Config, so that the report cites the prompt actually used and thresholds never hide inside prompt text.

#### Acceptance Criteria

1. THE Prompt_Registry SHALL load a Prompt_Template for a Prompt_Stage from `src/agents/prompts/<Prompt_Stage>.md`.
2. WHEN a Prompt_Template is loaded, THE Prompt_Registry SHALL compare the version in its Version_Header with the value returned by `getPromptVersion(<Prompt_Stage>)`.
3. IF the two versions differ, THEN THE Prompt_Registry SHALL throw an error that names the Prompt_Stage, the template file path, the template version and the configured version.
4. IF the Prompt_Template file does not exist or has no valid Version_Header, THEN THE Prompt_Registry SHALL throw an error that names the Prompt_Stage and the file path.
5. IF the requested stage is not a Prompt_Stage, THEN THE Prompt_Registry SHALL propagate the ConfigError with reason `unknown_key` raised by `getPromptVersion`.
6. WHEN a Prompt_Template is rendered, THE Prompt_Registry SHALL replace every Placeholder with the value supplied for it and SHALL return the rendered text together with the Prompt_Stage and the version.
7. IF a Placeholder in the template body has no supplied value, or a supplied value names no Placeholder in the body, THEN THE Prompt_Registry SHALL throw an error that names the Placeholder and the Prompt_Stage.
8. WHERE a Placeholder stands for a config value, THE caller SHALL read that value through the Config_Loader `get` function, so that a Null_Value stops rendering with ConfigError reason `unset`.
9. THE template body of every file in `src/agents/prompts/` SHALL contain no numeric literal outside the Numeric_Literal_Allowlist; thresholds, loop limits and option counts SHALL enter the text only through Placeholders.
10. THE prompt source-scan test SHALL hold the Numeric_Literal_Allowlist as an explicit, empty list, and SHALL fail with the file path and the literal for every numeric literal in a template body that the list does not contain.
11. THE Prompt_Registry SHALL read no file under `.kiro/`.
12. FOR ALL template bodies and Placeholder value maps that match the body's Placeholders, rendering SHALL leave no Placeholder syntax in the output and SHALL keep every text segment outside the Placeholders unchanged.

### Requirement 10: Live smoke test

**User Story:** As the owner, I want one script that probes every configured provider with two cheap calls, so that I learn before a real run whether each (vendor, model) pair works, whether it honors the forced tool choice, and whether it returns valid structured output.

#### Acceptance Criteria

1. THE Live_Smoke_Test SHALL be a script that `npm test` does not run, started by a dedicated npm script whose command the README in `src/agents/` documents.
2. WHEN the Live_Smoke_Test starts, THE Live_Smoke_Test SHALL load environment variables from `.env.local` at the workspace root.
3. IF `.env.local` does not exist, THEN THE Live_Smoke_Test SHALL exit with a non-zero code and a message that names the file.
4. WHEN the Live_Smoke_Test reads Model_Config, THE Live_Smoke_Test SHALL collect every distinct Model_Pair over the Stage_Keys in file order, then the Judges in list order.
5. THE Live_Smoke_Test SHALL treat a Model_Target as fully configured when every Model_Config field the Model_Factory reads for that Model_Target is set, including all five Judge_Fields for a Judge.
6. WHEN a Model_Target is not fully configured, THE Live_Smoke_Test SHALL skip the Model_Target and list it in the output with the key of each Null_Value field.
7. WHEN a Model_Pair occurs in more than one fully configured Model_Target, THE Live_Smoke_Test SHALL call the pair once, with the model built by the Model_Factory for the first such Model_Target, and SHALL report the Model_Target used.
8. WHEN a Model_Pair is called, THE Live_Smoke_Test SHALL make one Decision_Probe: one Decision_Helper call with one neutral Criterion with choices `yes` and `no`, whose question and input text are labeled `PROBE ONLY` in the script.
9. WHEN the probes of a Model_Pair finish, THE Live_Smoke_Test SHALL report for the Model_Pair: the Model_Target used, the Decision_Probe outcome (`honored`, `fallback` or `failed`) with its answer, the Structured_Output_Probe outcome (`ok` or `failed`), the latency in milliseconds of each probe, and the error text of each failed probe, including a Provider_Error that rejects the forced tool choice or the configured temperature.
10. THE Live_Smoke_Test SHALL write the Trace_Records of its Decision_Probes to a Memory_Sink and SHALL write nothing to Supabase.
11. THE Live_Smoke_Test SHALL print no API key value; WHEN an error text contains the value of an API_Key_Variable, THE Live_Smoke_Test SHALL replace that value before printing.
12. THE Live_Smoke_Test SHALL run without asking for confirmation or any other input.
13. WHEN at least one called Model_Pair fails under requirement 10.21, THE Live_Smoke_Test SHALL exit with a non-zero code (`pairFailed` in the design).
14. WHEN at least one Model_Pair is called and every called Model_Pair succeeds under requirement 10.21, THE Live_Smoke_Test SHALL exit with code zero.
15. IF every Model_Target is skipped, THEN THE Live_Smoke_Test SHALL print a message stating that nothing is configured and SHALL exit with a non-zero code that differs from the exit code of requirement 10.13 and from the exit code of requirement 10.3.
16. THE README in `src/agents/` SHALL document every exit code of the Live_Smoke_Test and its meaning.
17. THE dedicated npm script of requirement 10.1 SHALL run the Live_Smoke_Test's TypeScript entry file with the Smoke_Runner, and THE project SHALL contain no separate launcher file for the Live_Smoke_Test and no use of Vite's `runnerImport` (owner decision OQ-9).
18. WHEN the Smoke_Runner loads the Live_Smoke_Test, THE Smoke_Runner SHALL resolve the `@/` path alias and the extensionless relative imports used in `src/`.
19. WHEN a Model_Pair is called, THE Live_Smoke_Test SHALL make one Structured_Output_Probe through the same Built_Model as the Decision_Probe, SHALL label its Zod schema and input text `PROBE ONLY` in the script, SHALL validate the structured output with that schema, and SHALL run the Structured_Output_Probe whatever the outcome of the Decision_Probe.
20. IF the Model_Factory fails to build the model for a Model_Pair, THEN THE Live_Smoke_Test SHALL report both probes of that Model_Pair as `failed` with the build error text.
21. THE Live_Smoke_Test SHALL count a Model_Pair as failed when the Decision_Probe outcome is `failed` or the Structured_Output_Probe outcome is `failed`, and as succeeded otherwise; a Decision_Probe outcome of `fallback` counts as a succeeded Decision_Probe.
22. THE Live_Smoke_Test SHALL make the Structured_Output_Probe through the Structured_Call_Helper, and SHALL report a Structured_Output_Probe that ends in an Attempts_Limit_Stop as `failed` with the stop reason `limitStructuredOutputAttempts`.
23. THE Live_Smoke_Test SHALL treat the Structured_Output_Attempts_Key as a global setting, and SHALL leave the Structured_Output_Attempts_Key out of the per-Model_Target check of requirement 10.5.
24. IF the Structured_Output_Attempts_Key is a Null_Value, THEN THE Live_Smoke_Test SHALL make no probe call, SHALL print the ConfigError with reason `unset` and the key `structured_output_attempts`, and SHALL exit with the setup-error exit code (`setupError` in the design), which differs from the exit codes of requirements 10.3, 10.13 and 10.15.
25. IF Model_Config cannot be loaded or a Live_Smoke_Test module fails to load, THEN THE Live_Smoke_Test SHALL exit with the setup-error exit code of requirement 10.24 and a message that names the failure.

### Requirement 11: Unit tests

**User Story:** As the owner, I want the foundation covered by fast unit tests that never call a real API, so that `npm test` stays free, offline and deterministic.

#### Acceptance Criteria

1. THE unit tests SHALL run under `vitest run` as part of `npm test` and SHALL use a Fake_Model for every model call.
2. THE unit tests SHALL make no network call and SHALL read no real API key.
3. THE unit tests SHALL use temporary config directories with fixture YAML through `LoadOptions`, label every fixture config value `TEST ONLY`, and modify no file in `app-config/`.
4. THE unit tests SHALL cover the Model_Factory mapping of each Supported_Vendor_Key to its provider class, and the errors of requirements 2.3, 2.7, 2.8, 3.2, 3.3, 3.4 and 4.2 with their exact ConfigError reason and key.
5. THE unit tests SHALL cover the timeout errors of requirements 2.6 and 3.6 with a Fake_Model that does not respond, and assert the key named in the error.
6. THE unit tests SHALL cover the preservation of Uncertain (requirements 5.4 and 6.3) by asserting `instanceof Uncertain` and the reason.
7. THE unit tests SHALL cover the Fallback_Path by scripting a Forced_Tool_Choice_Rejection in the Fake_Model and asserting the returned answer and `fallback_used` set to true in the Trace_Record.
8. THE unit tests SHALL cover a Prompt_Template version mismatch (requirement 9.3) and assert the error names both versions.
9. THE unit tests SHALL assert the full content of the Trace_Records in the Memory_Sink after a primary-path call and after a Fallback_Path call.
10. THE unit tests SHALL cover the selection of the exit code of requirements 10.13, 10.14 and 10.15 without a real provider call.
11. THE property tests of requirements 7.10 and 9.12 SHALL use fast-check with a fixed, documented seed and SHALL be tagged with the feature name and the requirements they validate.
12. WHEN a new kind of test is added, THE implementer SHALL make one test fail on purpose once, confirm that `npm test` exits non-zero, and revert the change.
13. THE unit tests SHALL assert, for each Supported_Vendor_Key, that the provider model built by the Model_Factory carries the configured temperature and max_tokens unchanged in the provider option the provider class reads (requirements 2.11 and 2.12).
14. THE unit tests SHALL cover requirement 5.11 by scripting a Provider_Error in the Fake_Model for a forced-tool request and asserting that the Decision_Helper rethrows the error, makes no Fallback_Path call, and writes a Trace_Record with `fallback_used` set to false and the error message.
15. THE unit tests SHALL cover the pair outcome of requirement 10.21 for every combination of Decision_Probe outcome and Structured_Output_Probe outcome, and the build-failure report of requirement 10.20, without a real provider call.

### Requirement 12: Code constraints

**User Story:** As the owner, I want the steering rules enforced by tests, so that vendor names, model ids, thresholds and `any` cannot slip into agent code.

#### Acceptance Criteria

1. THE modules in `src/agents/` SHALL compile under TypeScript `"strict": true` and SHALL contain no explicit `any` type, checked by a source-scan test over `src/agents/` that uses the same four forbidden forms as `src/lib/config/__tests__/no-any.test.ts`.
2. THE files in `src/agents/` other than the Model_Factory SHALL contain no string equal to a Supported_Vendor_Key, checked by a source-scan test.
3. THE files in `src/agents/` SHALL contain no string equal to a `model`, `vendor` or `provider` value set in the committed Model_Config, except the Supported_Vendor_Keys inside the Vendor_Key_Map, checked by a self-referential source-scan test that reads the committed Model_Config.
4. THE modules in `src/agents/` SHALL read every threshold, loop bound and generation setting through the Config_Loader, and SHALL use no `??`, `||` or default parameter to supply a value for a config field.
5. THE modules in `src/agents/` SHALL read no file under `.kiro/` or `notes/`.

### Requirement 13: Judge generation settings in the config contract

**User Story:** As the owner, I want every content-panel judge to carry its own max-tokens and timeout settings, so that judge calls are bounded by values I decide, like stage calls.

#### Acceptance Criteria

1. THE `judgeSchema` in `src/lib/config/schemas/model.ts` SHALL contain the fields `max_tokens` and `timeout_seconds`, with the same field validators as `stageSchema` uses for those fields (`positiveInt` and `positiveNumber`), and each field SHALL accept a Null_Value.
2. THE committed Model_Config SHALL contain the keys `max_tokens` and `timeout_seconds` with the value `null` in every entry of `stages.content_panel.judges`, each with the same type comment that the stage entries carry for those keys.
3. THE implementer SHALL change no other value in the committed Model_Config, apart from adding the Structured_Output_Attempts_Key under Requirement 17.2.
4. WHEN `getJudges` or `getJudgesFrom` checks a Judge, THE Config_Loader SHALL check the Judge_Fields in the order `vendor`, `model`, `temperature`, `max_tokens`, `timeout_seconds`, and SHALL throw ConfigError reason `unset` with key `stages.content_panel.judges.<i>.<field>` at the first Null_Value.
5. WHEN every Judge_Field of every Judge is set, THE `Judge` value returned by `getJudges` SHALL include `max_tokens` and `timeout_seconds` with the configured values unchanged.
6. THE Config_Test_Suite SHALL treat `max_tokens` and `timeout_seconds` like `vendor`, `model` and `temperature` wherever it lists judge fields: `JUDGE_KEYS` in `committed-config.test.ts`, `JUDGE_FIELDS` and the generators `arbJudgesWithNull` and `arbFullySetJudges` in `models.property.test.ts` (Property 11 and Property 12), `arbJudge` in `arbitraries.ts`, and the judge numeric targets in `parse.property.test.ts`.
7. FOR ALL judge lists with at least one Null_Value among the Judge_Fields, `getJudgesFrom` SHALL throw ConfigError reason `unset` naming the first null Judge_Field in list order, then Judge_Fields order (Property 11, extended to five fields).
8. WHEN the change of this requirement is complete, THE Config_Test_Suite SHALL pass in full under `vitest run`.
9. IF a Config_Test_Suite property finds a counterexample after this change, THEN THE implementer SHALL report the shrunk example to the owner and SHALL neither weaken the property nor narrow the generator.

### Requirement 14: Agent calls table

**User Story:** As the owner, I want one database row per agent call, readable only by the Creator who owns the run, so that the report can cite every call without mixing measurements into stage results or decisions.

#### Acceptance Criteria

1. THE Agent_Calls_Migration SHALL be one new file in `supabase/migrations/` named `YYYYMMDDHHMMSS_description.sql` with a timestamp later than every existing migration, and THE implementer SHALL edit no existing migration.
2. THE Agent_Calls_Migration SHALL create the Agent_Calls_Table with:
   - a primary key `id`;
   - `run_id` not null, with a foreign key to `public.pipeline_runs (id)` `on delete cascade`;
   - `stage_result_id` nullable, with a foreign key to `public.stage_results (id)`;
   - one column per scalar Trace_Record field (stage, judge id, prompt stage, item id, criterion key, indicator, vendor, model id, model version, temperature, prompt version, `fallback_used`, latency in milliseconds, error message, timestamp);
   - one jsonb column each for the Generation_Settings other than temperature, the token usage and the answer.
3. THE Agent_Calls_Migration SHALL create an index on `run_id`, following the `<table>_run_id_idx` naming of the existing traceability tables.
4. THE Agent_Calls_Migration SHALL contain no secret, key, project ref or psychometric threshold number.
5. THE Agent_Calls_Migration SHALL enable Row-Level Security on the Agent_Calls_Table.
6. THE Agent_Calls_Migration SHALL revoke all privileges on the Agent_Calls_Table from `public`, `anon` and `authenticated` explicitly, grant all privileges to `service_role`, and grant `select` to `authenticated`.
7. THE Agent_Calls_Migration SHALL create a `select` policy for `authenticated` that admits a row only when its `run_id` belongs to a `pipeline_runs` row whose `creator_id` equals `(select auth.uid())`.
8. THE Agent_Calls_Migration SHALL create no insert, update or delete policy and no insert, update or delete grant for `authenticated` or `anon`.
9. WHEN a `pipeline_runs` row is deleted, THE database SHALL delete every Agent_Calls_Table row that references the run.
10. THE project SHALL contain one new pgTAP file in `supabase/tests/database/` for the Agent_Calls_Table that asserts: the table and its columns exist; RLS is enabled; Creator A reads the rows of an own run; Creator B reads no row of Creator A's run; a Creator insert, update and delete each fail; anon has no access; `service_role` inserts a row; deleting the run removes its rows.
11. THE new pgTAP file SHALL run each case as the real role with `set local role` and `set local request.jwt.claims`, inside a rolled-back transaction, with synthetic fixtures labeled `TEST ONLY`.
12. WHEN the Agent_Calls_Migration is applied, THE existing pgTAP files in `supabase/tests/database/` SHALL pass under `supabase test db` without modification.
13. WHEN the Agent_Calls_Migration is added, THE same task SHALL update the traceability table list in `.kiro/steering/supabase-database.md` to name `agent_calls` and its access rules.

### Requirement 15: Server-only boundary

**User Story:** As the owner, I want the agent modules and the Supabase_Sink to run under vitest, the Live_Smoke_Test and a plain Node.js worker, so that tests and the worker work while browser code still cannot reach a secret key.

#### Acceptance Criteria

1. THE Supabase_Sink, the Model_Factory, the Decision_Helper, the Prompt_Registry and the Memory_Sink SHALL load under `vitest run`, under the Live_Smoke_Test and in a plain Node.js process without importing the Server_Only_Package, directly or indirectly.
2. THE Supabase_Sink SHALL obtain its `service_role` client by a mechanism the design chooses; the owner prefers that the caller injects the client into the Supabase_Sink.
3. THE modules in `src/agents/` SHALL read `SUPABASE_SECRET_KEY` nowhere.
4. THE project SHALL contain a test that fails when a module marked `"use client"` imports, directly or indirectly, the Model_Factory, the Decision_Helper, the Supabase_Sink or `src/lib/supabase/admin.ts`.
5. THE design document SHALL state how the boundary of requirement 15.4 is checked and why the chosen mechanism keeps `SUPABASE_SECRET_KEY` and every API_Key_Variable out of browser bundles.

### Requirement 16: Strands steering corrections

**User Story:** As the owner, I want the Strands steering file to match SDK 1.26.0 as installed, so that later agent specs do not copy calls that return nothing or advice that does not apply.

#### Acceptance Criteria

1. THE decision-model example in Strands_Steering SHALL take the vendor and the model id from the Built_Model, SHALL pass the Built_Model's `model` to `LLMDecisionModel`, and SHALL read neither `result.metadata.modelId` nor `result.metadata.providerName`.
2. THE Strands_Steering SHALL state that `LLMDecisionModel` in SDK 1.26.0 sets neither `metadata.modelId` nor `metadata.providerName`.
3. THE Strands_Steering SHALL state that the three provider classes the Model_Factory maps have no strict tool mode in SDK 1.26.0, and SHALL contain no instruction to enable a strict tool mode for them.
4. THE Strands_Steering SHALL state that `GoogleModel` takes temperature and maximum output tokens through its `params` option.
5. THE Strands_Steering SHALL state that a Provider_Error rejecting the forced tool choice is a failed call that the Trace_Record records and the Live_Smoke_Test reports, that the Fallback_Path applies only to a Forced_Tool_Choice_Rejection recognised by error class and response shape, and that the owner chooses models that honor the forced tool choice.
6. THE Strands_Steering SHALL state that the Model_Factory passes the configured temperature unchanged, and that a provider rejection of the temperature surfaces as a failed call reported by the Live_Smoke_Test.
7. THE Strands_Steering SHALL contain no model id and no vendor name beyond the SDK provider subpaths and class names allowed by `.kiro/steering/tech.md`, the SDK class name `GoogleModel`, and the content that the file held before this change.
8. THE same task that changes Strands_Steering SHALL keep the file's front matter (`inclusion` and `fileMatchPattern`) unchanged.
9. THE "Structured output (Zod)" section of Strands_Steering SHALL replace the statement that a failed attempt throws `StructuredOutputError` with the SDK 1.26.0 behaviour: `StructuredOutputError` is thrown only when the forced retry returns text that does not parse against the schema and no attempts limit is set; with `limits.structuredOutputAttempts` set, the call returns an `AgentResult` with `stopReason` `'limitStructuredOutputAttempts'` and no `structuredOutput`.
10. THE "Structured output (Zod)" section of Strands_Steering SHALL state that without `limits.structuredOutputAttempts` an `Agent` structured-output call in SDK 1.26.0 retries without bound, and that this project passes the Structured_Output_Attempts_Key from Model_Config as that limit.

### Requirement 17: Structured-output attempt bound

**User Story:** As the owner, I want the number of structured-output retries per call to be a value I decide in Model_Config, so that no fallback call or smoke probe can make an unbounded number of model requests and no loop bound is chosen in code.

#### Acceptance Criteria

1. THE `modelSchema` in `src/lib/config/schemas/model.ts` SHALL contain the top-level field `structured_output_attempts`, validated with the existing `positiveInt` field validator and accepting a Null_Value.
2. THE committed Model_Config SHALL contain the top-level key `structured_output_attempts` with the value `null` and the type comment `# positive integer`, placed after the `stages` section.
3. THE Structured_Call_Helper SHALL read the Structured_Output_Attempts_Key through the Config_Loader `get` function for every structured-output call.
4. IF the Structured_Output_Attempts_Key is a Null_Value, THEN THE Structured_Call_Helper SHALL propagate the ConfigError with reason `unset` and the key `structured_output_attempts`, and SHALL make no model call.
5. THE Structured_Call_Helper SHALL supply no default, fallback or literal value for the Structured_Output_Attempts_Key, and the modules in `src/agents/` SHALL use no `??`, `||` or default parameter for that key.
6. WHEN the Structured_Call_Helper invokes an SDK `Agent` structured-output call, THE Structured_Call_Helper SHALL pass the configured value unchanged as `limits.structuredOutputAttempts` in the `InvokeOptions` of that call.
7. THE Fallback_Path of the Decision_Helper and the Structured_Output_Probe of the Live_Smoke_Test SHALL make their SDK `Agent` structured-output calls only through the Structured_Call_Helper, and no other module in `src/agents/` SHALL call `Agent.invoke` with a structured-output schema.
8. IF a structured-output call ends in an Attempts_Limit_Stop, THEN THE Structured_Call_Helper SHALL throw an error that names the Model_Target, the stop reason `limitStructuredOutputAttempts` and the key `structured_output_attempts`.
9. IF a structured-output call returns any other `AgentResult` without `structuredOutput`, or a `structuredOutput` that fails the call's Zod schema, THEN THE Structured_Call_Helper SHALL throw an error that names the Model_Target and the `stopReason`.
10. THE Config_Test_Suite SHALL treat `structured_output_attempts` like every other Model_Config leaf wherever it enumerates Model_Config keys or leaves, including the committed-config key checks in `committed-config.test.ts`, the leaf table in `arbitraries.ts` (as a `positiveInt` leaf) and the numeric targets in `parse.property.test.ts`.
11. WHEN the change of this requirement is complete, THE Config_Test_Suite SHALL pass in full under `vitest run`, and requirement 13.9 SHALL apply to any counterexample found.
12. THE unit tests SHALL cover, with a Fake_Model: the ConfigError of requirement 17.4 with its exact reason and key; the value passed as `limits.structuredOutputAttempts` (requirement 17.6); the Attempts_Limit_Stop error of requirement 17.8 for the Fallback_Path and for the Structured_Output_Probe; and the setup-error exit code of requirement 10.24 without a real provider call.

## Resolved owner decisions

The six open questions of the first draft, the three open questions of the first design draft and the two open questions of the second design draft are closed. No open question remains in this document.

- **OQ-1: Judge max tokens and timeout.** Owner decided: option (a). Both keys are added to the judge schema and to `model-config.yaml` as `null`; the config tests and generators are updated and stay green (Requirements 3.5, 3.6, 10.5, 13).
- **OQ-2: `agent_decisions.rationale`.** Owner decided: option (b). Decision calls are measurements and never go to `agent_decisions`; that table is left to later agent specs that make FR-ASK-3 decisions with an explicit rationale. The Trace_Record carries no rationale (Requirements 5.10, 7.2, 8.5).
- **OQ-3: Row granularity.** Owner decided: a new `agent_calls` table, one row per call, in a new migration with RLS and a pgTAP test. The Supabase_Sink writes only to `agent_calls`; `stage_results` rows belong to the stage runner in a later spec (Requirements 8.4 to 8.6, 14).
- **OQ-4: Supported_Vendor_Key spelling.** Owner decided: `anthropic`, `google` and `openai`, with the same spelling for `embedding.provider` (Glossary).
- **OQ-5: Smoke test exit code when everything is skipped.** Owner decided: a distinct non-zero exit code with a "nothing configured" message (Requirements 10.15, 10.16).
- **OQ-6: Numeric literals in prompt bodies.** Owner decided: keep the strict rule, with an explicit Numeric_Literal_Allowlist in the test, empty for now; only the owner adds entries (Requirements 9.9, 9.10).
- **OQ-7: Peer package line for one provider (design D3).** Owner decided: pin `@anthropic-ai/sdk` at `0.137.0`. The factory passes the configured temperature unchanged and never drops it; when a provider rejects a non-default temperature for a model, the call fails and the Live_Smoke_Test reports it, so the owner's temperature choice for that model is constrained (Requirements 1.8, 2.11 to 2.13, 10.9, 16.6).
- **OQ-8: HTTP rejection of the forced tool choice (design D6).** Owner decided: keep the current design. Such a rejection is a failed call, recorded in the Trace_Record and reported by the Live_Smoke_Test; no error-text matching. The owner picks models that honor the forced tool choice (Requirements 5.11, 5.12, 16.5).
- **OQ-9: Smoke runner (design D2).** Owner decided: use `tsx`, exact-pinned as a dev dependency; the Vite `runnerImport` launcher is dropped (Requirements 1.9, 10.17, 10.18).
- **Addition A: second smoke probe.** Owner decided: each called Model_Pair also gets a Structured_Output_Probe through the same Built_Model; either failed probe makes the pair fail and yields the `pairFailed` exit code (Requirements 10.9, 10.13, 10.19 to 10.21).
- **Addition B: steering correction.** Owner decided: this spec corrects `.kiro/steering/strands-agents.md` (Requirement 16).
- **OQ-10: Structured-output attempt bound (design open question 1, `STRUCTURED_OUTPUT_ATTEMPTS`).** Owner decided: option (b). The bound is a new `null` key in Model_Config, read through the Config_Loader with no fallback; a Null_Value stops the call with ConfigError naming the key, and the Live_Smoke_Test reports it with the setup-error exit code instead of skipping pairs. Every structured-output call passes the value as `limits.structuredOutputAttempts` through the Structured_Call_Helper, and an Attempts_Limit_Stop is a failed call. The owner sets the value; this document chooses none (Requirements 6.8, 6.9, 10.22 to 10.25, 17). Chosen name and location, for owner review: the top-level key `structured_output_attempts`, after the `stages` section. A top-level key was chosen because the bound applies to every Model_Target alike; placing it under `stages` would make it look like a Stage_Key, and no existing section groups cross-stage agent settings.
- **OQ-11: Steering sentence on `StructuredOutputError` (design open question 2).** Owner decided: yes. The Requirement 16 task also corrects the "Structured output (Zod)" section (Requirements 16.9, 16.10).

## Constraint for design

- **Server_Only_Package import.** `src/lib/supabase/admin.ts` imports `server-only`, which throws outside a Next.js server bundle. The design decides how the Supabase_Sink gets its client so that vitest, the Live_Smoke_Test and a future plain-Node worker run without that import, while browser code still cannot reach `SUPABASE_SECRET_KEY`. The owner prefers injecting the client into the sink (Requirement 15).
