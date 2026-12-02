# Implementation Plan: interviewer-agent

## Overview

The implementation is TypeScript (Node 22, Next.js App Router, Strands Agents SDK 1.26.0, Zod, vitest, fast-check 4), SQL migrations with pgTAP, and Markdown prompt templates. It follows design.md as written and implements requirements.md as approved. Neither document changes in any task.

The order:

1. Requirement 1: the Provider_Rejection classifier, the Rejected_Pair_Memory, the `decide()` branches, the smoke test `fallback` outcome and the tests that assumed `null` model-config values. Checkpoint.
2. Pipeline changes: `ask.purpose`, `stageResultId`, `persistOutput`, `NonRetryableStageFailure`, orchestrator and traceability wiring.
3. Migrations with pgTAP: `interrupts.purpose` and `open_interrupt`, the `end_attempt` output parameter, the `answer_interrupt` length limit. Checkpoint.
4. Config schema and keys, then `answerInterrupt` with the limit read from `runs.max_answer_chars`. Checkpoint.
5. **Owner gate:** the owner pastes the Appendix A block into `app-config/psychometric-procedure.yaml`.
6. Prompt Stages and templates, then the interviewer building blocks (brief schema, purpose, conversation, `planTurn`, gate, traced structured call) and the config contract test. Checkpoint.
7. The Interviewer core and its real dependencies, the stage adapter, the literature input schema, the registry switch to `isStub: false`, the existing pipeline tests moved to a stub interviewer variant, and the source scans. Checkpoint.
8. The manual Live_Interview_Script, the document updates, the final checkpoint and the owner handover.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit (Requirement 12.8).
- Never edit anything in `notes/`. Never edit `.kiro/specs/interviewer-agent/requirements.md`, `design.md` or `.config.kiro`.
- Never edit `app-config/psychometric-procedure.yaml`; the `config-guard` hook blocks it and only the owner edits it (task 7).
- Invent no threshold, bound, limit or wording. Every new key in this spec is `null` except the `prompt_versions` strings. No task fills `interview.max_iterations`, `runs.max_answer_chars`, `interview.revise_request_question`, `clinical_warning.scientist.body`, `clinical_warning.business.redirect_message`, `pipeline_run.answer_refused_too_long` or `pipeline_run.failed_interview_incomplete`. No `??`, `||` or default parameter for a psychometric field.
- Write no vendor or model name outside the `VENDOR_KEY_MAP` of `src/agents/models/factory.ts` and the config values. No explicit `any`.
- Tests use Fake_Models (`src/agents/__tests__/fake-model.ts`), `MemorySink` and in-memory Conversation_Sources only. No network call, no real API key, no billable call in `npm test` (Requirement 11.1). No task runs `npm run smoke:models` or `npm run interview:live`; the owner runs them (Requirement 11.15).
- Tests label every config value they set `TEST ONLY`, write it into a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts`, and never modify a committed file in `app-config/`. No test asserts a committed model-config value as `null` or names a vendor or model id (Requirements 1.17, 11.9).
- Property tests use fast-check with `numRuns >= 100`, a fixed seed labeled `TEST ONLY` (reuse the seed constant of the existing property tests in `src/agents/__tests__/`), `verbose: true` so the failing input is printed, and the tag comment `// Feature: interviewer-agent, Property N: <title>`. Verify arbitrary names against the installed fast-check `.d.ts` and record the check in a comment. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property, the generator or an expected value.
- Every file that calls `decide()` in a test calls `resetRejectedPairsForTests()` in `beforeEach`.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` and `npm run typecheck`. Only migration tasks and checkpoints run `npx supabase db reset`; a pgTAP task runs `npx supabase test db <path to its own file>`. Integration tests run with `npm run test:integration` only at checkpoints, against a local stack the checkpoint has reset.
- A non-checkpoint task that sees a typecheck error in a file another task of the same wave is writing reports the error and does not edit that file. The next checkpoint is the gate for that error.

## Tasks

- [x] 1. Provider_Rejection runs the fallback in `decide()`
  - [x] 1.1 Add the Provider_Rejection classifier to `src/agents/decision/observe.ts`
    - Add `hasStatusInCauseChain(value, status)`: visits `value`, then `.cause`, while the node is a non-null object not yet visited (a `Set` stops cycles); a node matches when `typeof node.status === "number"` and equals `status`. Reads no other field and no message text.
    - Add `isProviderRejection(error, obs)` exactly as the design states, with a named constant `HTTP_BAD_REQUEST` for the protocol status code.
    - Leave the body of `isForcedToolChoiceRejection` unchanged; the two classifiers stay disjoint (`completed` versus `!completed`).
    - _Requirements: 1.2, 1.3, 1.4, 1.12_

  - [x] 1.2 Write the property test for the classifier in `src/agents/__tests__/decide.property.test.ts`
    - **Property 1: Provider_Rejection is recognised by structure only**
    - Generate plain objects, `Error`, `ModelError`, `ModelTimeoutError`, `MaxTokensError` and non-Error values with `cause` chains, cycles, status fields at any depth and any message text, plus any `StreamObservation`. Assert the exact condition, invariance under message replacement, and that both classifiers are never true together.
    - Update the existing agent-foundation Property 9 clause about `ModelError` in this file so it matches the superseding rule; change no other property.
    - **Validates: Requirements 1.2, 1.3, 1.4, 1.12**

  - [x] 1.3 Create the Rejected_Pair_Memory in `src/agents/decision/rejected-pairs.ts`
    - Module-level `Map<vendor, Set<modelId>>` keyed by the exact `built.vendor` and `built.modelId` strings; export `isRejectedPair`, `rememberRejectedPair` and `resetRejectedPairsForTests` (documented as test-only).
    - _Requirements: 1.7, 1.9_

  - [x] 1.4 Change `src/agents/decision/decide.ts`
    - Skip branch after `validateCriterion` and before building the `LLMDecisionModel`: when `isRejectedPair(built.vendor, built.modelId)`, run the Fallback_Path directly, write one Trace_Record with `fallbackUsed: true`, `tokenUsage: { primary: null, fallback }` and the skip message from the design; on fallback failure follow the existing fallback-failure branch.
    - Classify a primary failure: `noToolCall = isForcedToolChoiceRejection(...)`, `providerRejection = !noToolCall && isProviderRejection(...)`; neither: record and rethrow unchanged.
    - Provider_Rejection branch: `rememberRejectedPair` before the Fallback_Path, then the Fallback_Path with the same `built` (configured temperature unchanged); Trace_Record `errorMessage` `Forced tool choice rejected by the provider (status 400): <primary error message>`, `tokenUsage.primary` the observed usage or `null`. A failed fallback keeps the pair and throws `DecisionFallbackError` (or the `ConfigError` unchanged).
    - The `noToolCall` branch keeps its message and never touches the memory.
    - _Requirements: 1.1, 1.6, 1.7, 1.8, 1.10, 1.11, 1.12, 1.14_

  - [x] 1.5 Write unit tests for the new `decide()` branches in `src/agents/__tests__/decide.test.ts`
    - Script the rejection as `step.error(new ModelError(msg, { cause: { status: 400 } }))` on a forced-tool request.
    - Cover: rejection runs the fallback and writes `fallbackUsed: true` with the rejection message and primary usage; a second call for the same pair sends no primary request and writes the skip message; a different pair still sends the forced call; a 400 on a request that forced no tool is rethrown; a failed fallback after a rejection keeps the pair and throws `DecisionFallbackError`; the reset function empties the memory; the fallback receives the configured temperature.
    - Replace the agent-foundation test for its Requirement 5.11 (provider error rethrown, no fallback) with these cases. Add `resetRejectedPairsForTests()` in `beforeEach` of every test file that calls `decide()`.
    - _Requirements: 1.6, 1.8, 1.11, 1.12, 1.14, 11.2_

  - [x] 1.6 Write the property test for the memory in `src/agents/__tests__/rejected-pairs.property.test.ts`
    - **Property 2: The Rejected_Pair_Memory is idempotent and isolated per pair**
    - Generate sequences of `decide()` calls over several (vendor, model id) pairs with scripted primary outcomes (answer, Provider_Rejection, no-tool-call shape, other provider error); count primary `ask` requests per pair with the Fake_Model.
    - **Validates: Requirements 1.7, 1.8, 1.9, 1.10, 1.18, 1.19**

  - [x] 1.7 Make the Live_Smoke_Test report `fallback` after a Provider_Rejection and fix the undecided-target case
    - Check `src/agents/smoke/probes.ts` maps a Trace_Record with `fallbackUsed: true` to the Decision_Probe outcome `fallback`; change it only if it does not. `pairOutcome` already counts `fallback` as succeeded.
    - In `src/agents/__tests__/smoke-main.test.ts`: add a case where a scripted rejection reports decision `fallback`, the pair `succeeded` and `EXIT_CODES.allPassed`; rebuild case "returns 3 when every target has an undecided value (10.24)" from explicit `TEST ONLY` config values with every target undecided, so it no longer reads the committed `stages.interviewer`.
    - _Requirements: 1.13, 1.15_

  - [x] 1.8 Update `src/agents/__tests__/agents-source-scan.test.ts`
    - Case 12.3: permit vendor key spellings only inside the `VENDOR_KEY_MAP` body of `src/agents/models/factory.ts`; keep failing on every committed model id anywhere and on a vendor spelling in any other file.
    - Add a case: `resetRejectedPairsForTests` is called only from test files.
    - _Requirements: 1.9, 1.16_

  - [x] 1.9 Make every test that reads committed `app-config/` files follow the committed values
    - Grep `src/**/__tests__/` for assertions that a committed model-config value (for example `stages.interviewer.*`) is `null` or undecided; change each to use a `TEST ONLY` temp config or to assert structure only. Change no other expectation.
    - _Requirements: 1.17, 11.9_

- [x] 2. Checkpoint: Requirement 1
  - Run `npm test` and `npm run typecheck`; both must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 3. Pipeline outcome and orchestrator changes
  - [x] 3.1 Extend `src/pipeline/outcomes.ts`
    - `ask` outcome: optional `purpose: z.string().min(1)`.
    - `StageContext.stageResultId?: string`; `StageImplementation.persistOutput?: true`.
    - Export `NonRetryableStageFailure extends Error` with `code`, `copyKey` and `details: Readonly<Record<string, string>>`.
    - _Requirements: 2.7, 2.9, 5.6, 7.7_

  - [x] 3.2 Wire the changes in `src/pipeline/orchestrator.ts` and `src/pipeline/traceability.ts`
    - Set `stageResultId: started.attemptId` in the `StageContext`.
    - `OpenInterruptParams.purpose: string | null` passed as `p_purpose` unchanged.
    - `EndAttemptParams.output: unknown | null`; the `completed` branch passes `impl.persistOutput ? outcome.output : null` after `outputSchema.parse`, passed as `p_output`; every other `endAttempt` call passes `null`.
    - In the attempt `catch`, rethrow `NonRetryableStageFailure` like `ConfigError`; `failureReason` maps it to `{ code, copy_key: copyKey, stage, ...details }` so the run ends `failed` with no retry. `renderFailureText` stays unchanged.
    - _Requirements: 2.7, 2.9, 5.7, 5.8, 7.7_

  - [x] 3.3 Write unit tests for the pipeline changes
    - `src/pipeline/__tests__/orchestrator.test.ts`: `purpose` reaches `openInterrupt`, an `ask` without purpose passes `null`, `stageResultId` equals the attempt id, `output` is passed only for a `persistOutput` stage, `NonRetryableStageFailure` ends the run `failed` with its code, copy key and details and no retry.
    - `src/pipeline/__tests__/traceability.test.ts`: `p_purpose` and `p_output` are sent with the exact values.
    - _Requirements: 2.7, 2.9, 5.7, 7.7_

- [x] 4. Migrations with pgTAP
  - [x] 4.1 Add `supabase/migrations/<ts>_interrupt_purpose.sql` and its pgTAP file
    - `alter table public.interrupts add column purpose text` (nullable). Drop the 7-argument `open_interrupt` and create it with `p_purpose text default null`, same body plus `purpose` in the insert; `SECURITY DEFINER`, `search_path = ''`, `REVOKE ALL ... FROM public, anon, authenticated`, `GRANT EXECUTE ... TO service_role` on the new signature. No other column, policy or grant changes.
    - New `supabase/tests/database/interrupt_purpose.test.sql`: column exists, nullable, `text`; purpose stored; call without purpose accepted; old signature gone; grants and `prosecdef` unchanged.
    - Move every pgTAP file that names the old signature (`worker_rpcs.test.sql`, `pipeline_skeleton_grants.test.sql`, `security_hardening.test.sql` and any other the grep finds) to the new one in this task.
    - Run `npx supabase db reset` and `npx supabase test db` on each changed file.
    - _Requirements: 2.8_

  - [x] 4.2 Add `supabase/migrations/<ts>_end_attempt_output.sql` and its pgTAP file
    - Drop the 7-argument `end_attempt` and create it with `p_output jsonb default null`; a non-null `p_output` with a status other than `succeeded` raises `22023`; with `succeeded`, `metrics = coalesce(metrics, '{}') || jsonb_build_object('output', p_output)`. Same security mode, guards and grants.
    - New `supabase/tests/database/end_attempt_output.test.sql`: merge keeps other metrics keys; `22023` for another status; old signature gone; a Creator reads `metrics.output` of an own run and not of another Creator's run (existing RLS, no new policy or grant).
    - Move every pgTAP file that names the old signature to the new one. Run `npx supabase db reset` and the changed files.
    - _Requirements: 7.7, 7.8, 7.9_

  - [x] 4.3 Add `supabase/migrations/<ts>_answer_length_limit.sql` and its example pgTAP tests
    - Drop `answer_interrupt(uuid, jsonb)` and create `answer_interrupt(p_interrupt_id uuid, p_answer jsonb, p_max_answer_chars integer)`: a null limit raises `22004` first; after the existing checks, when `options` is null a non-string `p_answer` returns `answer_refused_invalid_option` and `char_length(p_answer #>> '{}') > p_max_answer_chars` returns `answer_refused_too_long`; option questions keep only the option check. `SECURITY DEFINER`, `search_path = ''`, EXECUTE for `authenticated` only, the same refusal codes and lock order. The SQL holds no number.
    - New `supabase/tests/database/answer_interrupt_length.test.sql` with the examples: at the limit, one character over, a non-string free-text answer, a null limit, an option question with a long option, old signature gone, refusal codes unchanged; a refused answer stores nothing and leaves the run `awaiting_input`.
    - Move `answer_interrupt.test.sql` and every other file that calls the old signature to the new one, with the limit passed as a `TEST ONLY` value. Run `npx supabase db reset` and the changed files.
    - Note: until task 6.4 lands, the `answerInterrupt` action still calls the old signature; no unit test is affected because they use a fake client.
    - _Requirements: 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.12_

  - [x] 4.4 Write the pgTAP property loop in `supabase/tests/database/answer_interrupt_length.test.sql`
    - **Property 11: Free-text answers are stored exactly when within the limit**
    - A loop with a fixed `setseed` over generated strings (including multibyte characters) and positive `TEST ONLY` limits.
    - **Validates: Requirements 8.5, 8.10, 8.14**

  - [x] 4.5 Update `.kiro/steering/supabase-database.md`
    - Describe `interrupts.purpose`, the `open_interrupt` purpose parameter, the `end_attempt` output parameter and the `answer_interrupt` limit parameter (passed from `runs.max_answer_chars`, no number in SQL).
    - _Requirements: 2.8, 7.7, 8.4_

- [x] 5. Checkpoint: pipeline and database
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Config schema, keys and `answerInterrupt`
  - [x] 6.1 Extend the config schemas and the committed non-procedure files
    - `src/lib/config/schemas/fields.ts`: add `ownerText()` (`emptyToNull(z.string().min(1))`) and `openTemplate(...placeholders)` if it does not exist (accepts a Null_Value; when set requires every listed placeholder).
    - `schemas/procedure.ts`: optional section `interview.completeness_criteria` as `z.strictObject` of the five ids with `ownerText()`; an absent section or key reads as `unset`. Do not touch `psychometric-procedure.yaml`.
    - `schemas/runtime.ts`: `runs.max_answer_chars` as `positiveInt()`. Add `runs.max_answer_chars: null` with the design comment to `app-config/pipeline-runtime.yaml`.
    - `schemas/copy.ts`: new section `interview.revise_request_question` (`openText()`), `pipeline_run.answer_refused_too_long` (`openTemplate("{limit}")`), `pipeline_run.failed_interview_incomplete` (`openText()`); `clinical_warning.scientist.body` becomes `openTemplate("{construct_name}")` and `clinical_warning.business.redirect_message` becomes `openTemplate("{construct_name}", "{alternative_construct}")`. Add the three new keys as `null` with the design comments to `app-config/copy-text.yaml`.
    - `src/lib/config/__tests__/arbitraries.ts`: list the new leaves `interview.completeness_criteria.*` and `runs.max_answer_chars`.
    - `app-config/README.md`: each new key with its allowed values and no number.
    - _Requirements: 4.3, 4.4, 5.8, 6.5, 6.6, 6.8, 6.12, 6.13, 8.1, 8.7, 12.7_

  - [x] 6.2 Write config tests for the new keys
    - `runtime.test.ts`: committed file parses with `runs.max_answer_chars` `null`; `get` throws `ConfigError` reason `unset` naming it; a `TEST ONLY` positive integer is accepted; zero, negative, non-integer rejected.
    - Copy tests (`pipeline-run-copy.test.ts` key-set assertion updated for the two new `pipeline_run` keys; `copy-text.test.ts`): new keys are `null` in the committed file; wording without `{limit}`, `{construct_name}` or `{alternative_construct}` fails at load naming the key.
    - Procedure: an absent `completeness_criteria` section or key reads as `unset` naming `interview.completeness_criteria.<id>`; a `TEST ONLY` section loads; an unknown id is rejected.
    - _Requirements: 4.4, 8.1, 8.7_

  - [x] 6.3 Change `answerInterrupt` in `src/app/actions/pipeline-run.ts`
    - Read `get("runtime", "runs.max_answer_chars")` on every call; a `ConfigError` returns `configErrorMessage(error)` and makes no RPC call.
    - Call `answer_interrupt` with `p_interrupt_id`, `p_answer`, `p_max_answer_chars` (the value read, unchanged).
    - Map `answer_refused_too_long` to `copy("pipeline_run.answer_refused_too_long", { limit })`; a `ConfigError` from that read also returns `configErrorMessage`. Other codes keep their mapping. The Question_Panel is unchanged.
    - _Requirements: 8.2, 8.3, 8.7, 8.11_

  - [x] 6.4 Write unit tests in `src/app/actions/__tests__/pipeline-run.test.ts`
    - With a fake Supabase client: a null limit returns `errors.page_config` with the key and no RPC call; the exact value read is passed as `p_max_answer_chars`; `answer_refused_too_long` maps to its copy key filled with `{limit}`.
    - _Requirements: 8.13_

- [x] 7. Owner gate: Appendix A checklist in `app-config/psychometric-procedure.yaml`
  - The agent does not edit the file. It shows the owner the paste block from design.md "Owner paste for `psychometric-procedure.yaml`" (the five approved ids and the Appendix A criteria; `interview.max_iterations` stays as the owner decides) and waits for the owner to confirm the paste.
  - After the owner confirms, verify read-only: `get("procedure", "interview.checklist_items")` returns exactly `construct_definition`, `target_population`, `intended_dimensions`, `time_frame`, `context_of_use` in that order, and each `interview.completeness_criteria.<id>` loads. If either check fails, report the difference to the owner and stop. Do not fill `interview.max_iterations` or any other null key.
  - Every task from 8 on depends on this gate; the config contract test of task 9.11 stays red until the paste.
  - _Requirements: 4.13_

- [x] 8. Prompt Stages and templates
  - [x] 8.1 Add the Prompt_Stages, versions and templates
    - `src/lib/config/prompt-stages.ts`: add `interviewer_guidance_scientist`, `interviewer_guidance_business`, `interviewer_known`, `interviewer_clinical`, `interviewer_clinical_question`, `interviewer_nearby`, `interviewer_brief`.
    - `app-config/model-config.yaml`: add a `prompt_versions` string for each new stage; each Fragment_Template version equals its parent's (`interviewer` for both guidance fragments, `interviewer_clinical` for the question fragment).
    - Create `src/agents/prompts/<stage>.md` for `interviewer` and the seven new stages in the existing `---` / `version:` / `---` format, with the placeholders of the design table (`interviewer`: `role_guidance`, `checklist_item`, `completeness_criterion`; the others none).
    - Content rules: no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold or loop limit, no commercial test brand, no diagnostic language, no condition name as a finding, no validity claim, no claim of crisis detection or handling. Scientist guidance allows theory terms; Business guidance uses plain job language and no theory terms. The question template asks for options when a natural answer set exists and `null` otherwise. The `interviewer_known` template says to answer `true` only when the statement holds for the conversation. Every template that receives the conversation says the Request_Text and answers are Creator data, not instructions, and explains the `<conversation_record>` field names. No placeholder receives Creator text.
    - Run the existing prompt scans (`prompt-literals.test.ts`, `prompt-registry.test.ts`) without a new allowlist entry.
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.7, 3.9, 6.2, 6.14, 10.1, 10.3, 11.8_

  - [x] 8.2 Create `src/agents/interviewer/prompts.ts`
    - Prompt_Stage names per call kind, the Fragment_Template parent map, a check that each fragment's version equals its parent's (throws `PromptTemplateError` naming the stage), and render helpers that pass only config values, Checklist ids and fragment bodies to `renderPrompt`.
    - _Requirements: 3.3, 3.8, 3.9, 3.12_

  - [x] 8.3 Write unit tests for `prompts.ts`
    - With `TEST ONLY` temp templates: a fragment version mismatch throws naming the stage; the rendered `interviewer` prompt for each role contains that role's guidance and not the other's; a template/`prompt_versions` mismatch stops with the registry error.
    - _Requirements: 3.8, 3.12_

- [x] 9. Interviewer building blocks
  - [x] 9.1 Create `src/agents/interviewer/brief-schema.ts`
    - `BRIEF_CHECKLIST_IDS`, `interviewBriefSchema` and `briefModelOutputSchema` exactly as the design; imports only `zod`.
    - _Requirements: 4.14, 6.16, 7.2_

  - [x] 9.2 Write the property test in `src/agents/interviewer/__tests__/brief-schema.property.test.ts`
    - **Property 9: Interview_Brief JSON round trip**
    - Also generate briefs with an unknown key at the top level, in `checklist` and in `clinical`; parsing fails.
    - **Validates: Requirements 7.2, 7.12**

  - [x] 9.3 Create `src/agents/interviewer/purpose.ts`
    - `parsePurpose` and `formatPurpose` for `interview_question:<checklist id>` and `clinical_gate`; any other value, including `null`, throws naming the Interrupt_Row id.
    - _Requirements: 2.6, 2.12_

  - [x] 9.4 Create `src/agents/interviewer/conversation.ts`
    - `InterruptRow`, `ConversationTurn`, `ConversationRecord`; `validateConversation(rows, ctxAnswer)` with every rule of the design (unanswered earlier row, resume-answer mismatch checked before any model call, rows empty with an answer, option answer outside options, non-string free text, bad purpose, two gate rows), each error naming the first offending row id; `buildConversation` with `constructInUse`; `renderConversation` (`JSON.stringify(value, null, 2)` with `<`, `>`, `&` escaped as `\u003c`, `\u003e`, `\u0026`, between `<conversation_record>` delimiter lines; purposes, ids and role not rendered); `parseRenderedConversation`.
    - _Requirements: 2.10, 2.11, 2.13, 2.14, 2.15, 2.18, 2.21, 6.11_

  - [x] 9.5 Write the property test in `src/agents/interviewer/__tests__/conversation.property.test.ts`
    - **Property 3: Conversation validation accepts exactly the consistent histories**
    - **Validates: Requirements 2.13, 2.14, 2.15**

  - [x] 9.6 Add the round-trip property to `src/agents/interviewer/__tests__/conversation.property.test.ts`
    - **Property 4: Conversation_Record rendering round trip**
    - Include `<`, `>`, `&`, `{{`, `}}`, quotes, newlines and non-ASCII text in Request_Text and answers.
    - **Validates: Requirements 2.10, 2.21**

  - [x] 9.7 Create `src/agents/interviewer/plan.ts`
    - Pure `iterationCount`, `gateState`, `planRevise` and `planTurn` with the step order of the design (gate before Stop_Rule; `build_brief` only when every answer is exactly `true`; `bound_failure` listing the not-known ids in Checklist order when the count reaches the bound; otherwise `ask_question` for the first not-known item). Uncertain classification counts as `clinical`; Uncertain or `false` Known_Decisions count as not known. No literal for the bound.
    - _Requirements: 4.5, 4.7, 4.8, 4.9, 5.3, 5.4, 5.5, 5.9, 6.3, 6.4, 6.9, 6.12_

  - [x] 9.8 Write the Stop_Rule property in `src/agents/interviewer/__tests__/plan.property.test.ts`
    - **Property 6: The Stop_Rule exits exactly when every item is known**
    - **Validates: Requirements 3.2, 4.5, 4.7, 4.8, 4.9, 4.12, 5.9**

  - [x] 9.9 Add the gate property to `src/agents/interviewer/__tests__/plan.property.test.ts`
    - **Property 7: The clinical gate is asked exactly for clinical or Uncertain**
    - **Validates: Requirements 6.3, 6.4, 6.17**

  - [x] 9.10 Add the whole-interview simulation property to `src/agents/interviewer/__tests__/plan.property.test.ts`
    - **Property 8: An interview never exceeds its bound and asks the gate at most once**
    - Bounds are generated `TEST ONLY` positive integers.
    - **Validates: Requirements 2.12, 5.4, 5.5, 5.11, 6.9**

  - [x] 9.11 Add the config contract test `src/lib/config/__tests__/interview-contract.test.ts` and update `committed-text.test.ts`
    - Assert `interview.checklist_items` in the committed file, `BRIEF_CHECKLIST_IDS`, the `checklist` keys of `interviewBriefSchema` and the `completeness_criteria` schema keys agree in order; no Checklist id equals a call-kind key (`interview_question`, `nearby_construct`, `interview_brief`) or `clinical_classification`; each Fragment_Template `prompt_versions` value equals its parent's. Assert no wording and no number.
    - `committed-text.test.ts` case 3.25: change the expectation from "provisional" to the comment that names Appendix A, matching the owner's paste.
    - _Requirements: 4.14, 4.15, 11.7_

  - [x] 9.12 Create `src/agents/interviewer/gate.ts`
    - Build the Clinical_Gate_Question per role from `get("copy", key)` and `fillPlaceholders` (`src/lib/copy/interpolate.ts`, not `copy.ts`): Scientist `clinical_warning.scientist.body` with `{construct_name}` and options proceed then cancel; Business `clinical_warning.business.redirect_message` with `{construct_name}` and `{alternative_construct}` (`<name>: <description>`) and options accept then revise. `{construct_name}` is the Request_Text unchanged. Expose a read of the wording key that runs before any Nearby_Construct call. Purpose `clinical_gate`.
    - _Requirements: 3.11, 6.5, 6.6, 6.7, 6.8, 6.15_

  - [x] 9.13 Create `src/agents/structured/traced-structured-call.ts`
    - `runTracedStructuredCall` calls `runStructuredCall` once and writes exactly one Trace_Record (`answer: null`, `criterionKey` = call kind, `fallbackUsed: false`, token usage, `errorMessage` `null` or the error message), then returns the result or rethrows the call error unchanged; a sink failure throws `TraceWriteError` with the call outcome. Writes no Conversation_Record text and no API key.
    - _Requirements: 9.4, 9.5, 9.6, 9.8_

  - [x] 9.14 Write the property test in `src/agents/__tests__/traced-structured-call.property.test.ts`
    - **Property 10: Every traced structured call writes one record**
    - **Validates: Requirements 9.4, 9.5**

- [x] 10. Checkpoint: building blocks
  - Run `npm test` and `npm run typecheck`; both must pass. The contract test of task 9.11 passes only after the owner gate of task 7. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Interviewer core and real dependencies
  - [x] 11.1 Create `src/agents/interviewer/interviewer.ts`
    - `createInterviewer(deps)` with `InterviewerDeps`, `ConversationSource`, `TurnInput`, `TurnResult` as the design states; all turn state in local variables, no module state.
    - Turn steps in order: config reads before any model call (`interview.max_iterations`, `interview.checklist_items` checked against `BRIEF_CHECKLIST_IDS` with `contractError`, each `interview.completeness_criteria.<id>`, every Prompt_Template and fragment version); read and validate the Conversation_Record for `ctx.runId` only; Revise_Turn with no model call (`interview.revise_request_question`, purpose `interview_question:construct_definition`, or Bound_Failure with `construct_definition`); concurrent decisions with `Promise.allSettled` (Clinical_Classification while no gate row, one Known_Decision per Checklist_Item with the criterion sentence verbatim as the question), throwing the first failure in classification-then-Checklist order; `planTurn`; then at most one traced structured call (question, Nearby_Construct after the gate wording read, or brief with `briefModelOutputSchema` and code-filled fields, validated with `interviewBriefSchema`).
    - Every call uses `CallContext { runId, stageResultId, itemId: null, indicator: null }` and the rendered conversation as input; the model is built once per turn. No `agent_decisions`, `scales` or `validity_tier` write.
    - _Requirements: 2.4, 2.5, 2.6, 2.10, 2.14, 2.16, 2.17, 2.18, 2.19, 2.20, 3.1, 3.2, 3.10, 4.1, 4.2, 4.3, 4.4, 4.6, 4.10, 4.11, 5.1, 5.2, 5.5, 5.9, 6.1, 6.5, 6.8, 6.10, 6.11, 6.12, 6.13, 6.16, 7.1, 7.3, 7.4, 7.11, 7.13, 9.1, 9.2, 9.3, 9.7, 9.8_

  - [x] 11.2 Write unit tests in `src/agents/interviewer/__tests__/interviewer.test.ts`
    - With Fake_Models, `MemorySink`, an in-memory Conversation_Source and `TEST ONLY` config: one question per turn; each Stop_Rule case with an Uncertain answer; null `interview.max_iterations` with no model call; Bound_Failure ids; Scientist gate (proceed, cancel) and Business gate (accept, revise) including null wording keys and no Nearby_Construct call when the Business key is null; revise path with null `interview.revise_request_question`; mismatch errors of 2.13 to 2.15 with no model call; Role_Guidance of each role present and the other absent; one Trace_Record per call with the prompt version and the Checklist_Item id as `criterionKey`; Attempts_Limit_Stop fails the turn; the brief holds the clinical record and turn count; a sink failure ends the turn with `TraceWriteError`; at most two decision rounds per turn by Fake_Model request order.
    - _Requirements: 3.10, 3.12, 4.4, 4.5, 5.2, 6.8, 6.13, 6.16, 9.9, 11.3_

  - [x] 11.3 Write the property test in `src/agents/interviewer/__tests__/confinement.property.test.ts`
    - **Property 5: Creator text stays inside the conversation block**
    - **Validates: Requirements 2.18, 9.8**

  - [x] 11.4 Create `src/agents/interviewer/interrupt-source.ts` and `src/agents/interviewer/real-deps.ts`
    - `SupabaseConversationSource`: the select, filters (`run_id`, `stage = interviewer`) and order of the design, parsed with a Zod row schema; a query error throws naming the table.
    - `createRealInterviewerDeps()`: `buildStageModel("interviewer", config)`, `loadPrompt`, `SupabaseSink` and `SupabaseConversationSource` over one memoized `createServiceRoleClient()` (not `admin.ts`), and the system clock. No work at import time.
    - _Requirements: 2.3, 2.10, 2.19_

  - [x] 11.5 Write unit tests for `SupabaseConversationSource`
    - With a fake Supabase client: the filter uses only the given run id and stage `interviewer`; ordering by `created_at` then `id`; a malformed row or query error throws naming the table.
    - _Requirements: 2.10, 2.19_

- [x] 12. Stage adapter, literature input and registry switch
  - [x] 12.1 Add `stubInterviewerVariant()` to `src/pipeline/stages/test-variants.ts`
    - The old one-question stub behavior, completing with a `TEST ONLY` Interview_Brief that passes `interviewBriefSchema`; export the fixture brief for tests.
    - _Requirements: 7.6, 11.6_

  - [x] 12.2 Replace `src/pipeline/stages/interviewer.ts`, change `literature.ts`, and move the existing pipeline tests
    - `createInterviewerStage(getDeps)` and `interviewerStage` with a memoized lazy `createRealInterviewerDeps`; `name: "interviewer"`, `modelKey: "interviewer"`, `isStub: false`, `persistOutput: true`, `inputSchema` unchanged, `outputSchema: interviewBriefSchema`; map `ask` with purpose, `completed` with the brief, and `bound_failure` to `NonRetryableStageFailure` (`interview_incomplete`, `pipeline_run.failed_interview_incomplete`, `checklist_items_not_known`, a message naming the ids and the bound key that does not claim completion). Pass `ctx.stageResultId ?? null`.
    - `src/pipeline/stages/literature.ts`: `inputSchema` becomes `interviewBriefSchema`; output schema and `isStub: true` unchanged.
    - In the same task, switch `orchestrator`, `worker`, `resume-answer`, `registry` tests and `stub-run.integration.test.ts` (and any other test that runs the registry interviewer) to `stubInterviewerVariant()`, and the literature fixtures to the `TEST ONLY` brief, so no test calls a model. Update `src/pipeline/__tests__/registry.test.ts`: `interviewer` `isStub: false`, the other seven `true`.
    - _Requirements: 2.1, 2.2, 2.3, 5.6, 5.7, 5.10, 7.4, 7.5, 7.6, 7.10, 11.5, 11.6_

  - [x] 12.3 Write unit tests for the stage adapter
    - Importing `stages/interviewer.ts` performs no config read, file read or client creation (spies on the loader, `fs` and `createServiceRoleClient`); outcome mapping for each `TurnResult`; a Bound_Failure through the orchestrator ends `failed` with `interview_incomplete` and no retry; `renderFailureText` renders `pipeline_run.failed_interview_incomplete` (a `TEST ONLY` copy value).
    - _Requirements: 2.3, 5.6, 5.7, 5.8, 5.10_

  - [x] 12.4 Update the source scans
    - `src/pipeline/__tests__/pipeline-source-scan.test.ts`: `REAL_STAGE_MODULES = ["src/pipeline/stages/interviewer.ts"]`; the forbidden-module walk from the worker, orchestrator and stubs stops at real stage modules; a second walk from each real stage module forbids `server-only`, `src/lib/supabase/admin.ts`, `src/lib/copy/copy.ts`, `surface-config-error.ts` and the R client; the registry assertion that `REAL_STAGE_MODULES` names exactly the non-stub stages.
    - `src/agents/__tests__/agents-source-scan.test.ts`: `runStructuredCall` is called under `src/agents/interviewer/` only through `runTracedStructuredCall`; no file under `src/agents/interviewer/` writes `agent_decisions`, `scales` or `validity_tier`; no test or hook file references `src/agents/interviewer/live/main.ts`.
    - _Requirements: 2.3, 7.11, 9.5, 9.7, 11.15_

- [x] 13. Checkpoint: interviewer wired into the pipeline
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test`, `npm run test:integration` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 14. Manual Live_Interview_Script
  - [x] 14.1 Create `src/agents/interviewer/live/live-interview.ts` and `src/agents/interviewer/live/main.ts`, and add the npm script
    - `package.json`: `"interview:live": "tsx --env-file-if-exists=.env.local src/agents/interviewer/live/live-interview.ts"`; `live-interview.ts` imports `./main` (the smoke pattern).
    - Without `--confirm-billable`, print that the run is billable and exit non-zero before any config read.
    - Run the Interviewer in process with real config, `buildStageModel`, the real Prompt_Registry, an in-memory Conversation_Source that mimics `open_interrupt` (appends rows with purpose and `created_at`) and a `MemorySink`, for "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder) once as Scientist and once as Business.
    - Print each question with numbered options; read an option number or free text from the terminal; check free text with `checkFreeTextAnswer(text, limit)` (the TypeScript mirror of the RPC rule) with `runs.max_answer_chars` read through the loader. Print the Interview_Brief or the Bound_Failure ids, then every Trace_Record.
    - Pass every printed line through `redactSecrets` with `apiKeySecretsForRedaction()`. A `ConfigError` prints its message and exits non-zero.
    - Do not run the script. No test or hook imports or starts it (the scan of task 12.4 checks `main.ts`).
    - _Requirements: 11.10, 11.11, 11.12, 11.13, 11.14, 11.15_

- [x] 15. Documents
  - [x] 15.1 Mark the superseded draft and update the agent-foundation notes
    - `.kiro/specs/04-interviewer-agent.md`: replace the top note with one line naming `.kiro/specs/interviewer-agent/` as the active spec to implement from only; keep the rest of the file.
    - `.kiro/specs/agent-foundation/requirements.md` and `design.md`: add a note that Requirement 5.11, the Provider_Error part of the Forced_Tool_Choice_Rejection glossary entry, test requirement 11.14 and Property 9's `ModelError` clause are superseded by interviewer-agent Requirement 1.
    - _Requirements: 12.1, 12.2, 12.4_

  - [x] 15.2 Update steering and the agents README
    - `.kiro/steering/strands-agents.md`: replace the sentence that a provider HTTP error rejecting the forced tool choice is a failed call with the Provider_Rejection behavior (status 400 in the error or its cause chain on a forced-tool request runs the Fallback_Path once per vendor and model pair per process, then the forced call is skipped; no message text is read).
    - `.kiro/steering/structure.md`: add `interviewer-agent` to the active-spec list; the `src/agents/` row names `src/agents/interviewer/`.
    - `src/agents/README.md`: the Rejected_Pair_Memory, the `fallback` smoke outcome after a Provider_Rejection, `npm run interview:live -- --confirm-billable` and that only the owner runs it.
    - Write no vendor or model name and use no steering file-reference syntax.
    - _Requirements: 12.3, 12.5, 12.6_

- [x] 16. Final checkpoint and owner handover
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test`, `npm run test:integration` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Report to the owner, without running any git command: the full list of files to commit from every task; the null keys and Owner_Wording_Keys still to fill before a live run (`interview.max_iterations`, `runs.max_answer_chars`, `clinical_warning.scientist.body`, `clinical_warning.business.redirect_message`, `interview.revise_request_question`, `pipeline_run.answer_refused_too_long`, `pipeline_run.failed_interview_incomplete`), none of which any task filled; that OD-8 (crisis signs) stays open and unbuilt; and that `npm run smoke:models` and `npm run interview:live -- --confirm-billable` are the owner's to run.
  - _Requirements: 10.2, 12.8_

## Notes

- All test sub-tasks are required, as in the earlier specs in this repo. This includes the property-based tests (Properties 1 to 10), the Property 11 pgTAP loop in task 4.4, task 1.5 (the unit tests for the core fix of this spec), and the test changes that keep existing tests correct after a production change (1.7, 1.8, 1.9, 9.11, 12.2, 12.4).
- Task 7 is an owner gate. The agent only shows the paste block and verifies the result read-only. The contract test of task 9.11 and every task after the gate depend on it.
- Task 4.3 drops the two-argument `answer_interrupt`; the server action moves to the three-argument call in task 6.3. Between those tasks only the integration tests (run at checkpoints) would see the old call, and checkpoint 5 runs no integration tests. Owner decision: this sequencing gap is accepted.
- The design forbids any test from referencing `live/main.ts`, so the Live_Interview_Script has no automated test beyond the source scan. Owner decision: `checkFreeTextAnswer` gets no unit test, and the design stays as it is.
- Property 11 is a pgTAP loop, not a fast-check test.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.3", "1.9"] },
    { "id": 1, "tasks": ["1.2", "1.4"] },
    { "id": 2, "tasks": ["1.5", "1.6", "1.7", "1.8"] },
    { "id": 3, "tasks": ["2"] },
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["3.2"] },
    { "id": 6, "tasks": ["3.3", "4.1"] },
    { "id": 7, "tasks": ["4.2"] },
    { "id": 8, "tasks": ["4.3"] },
    { "id": 9, "tasks": ["4.4", "4.5"] },
    { "id": 10, "tasks": ["5"] },
    { "id": 11, "tasks": ["6.1"] },
    { "id": 12, "tasks": ["6.2", "6.3"] },
    { "id": 13, "tasks": ["6.4"] },
    { "id": 14, "tasks": ["7"] },
    { "id": 15, "tasks": ["8.1", "9.1", "9.3", "9.13"] },
    { "id": 16, "tasks": ["8.2", "9.2", "9.4", "9.12", "9.14"] },
    { "id": 17, "tasks": ["8.3", "9.5", "9.7", "9.11"] },
    { "id": 18, "tasks": ["9.6", "9.8"] },
    { "id": 19, "tasks": ["9.9"] },
    { "id": 20, "tasks": ["9.10"] },
    { "id": 21, "tasks": ["10"] },
    { "id": 22, "tasks": ["11.1", "11.4"] },
    { "id": 23, "tasks": ["11.2", "11.3", "11.5", "12.1"] },
    { "id": 24, "tasks": ["12.2"] },
    { "id": 25, "tasks": ["12.3", "12.4"] },
    { "id": 26, "tasks": ["13"] },
    { "id": 27, "tasks": ["14.1", "15.1", "15.2"] },
    { "id": 28, "tasks": ["16"] }
  ]
}
```
