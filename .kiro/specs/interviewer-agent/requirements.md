# Requirements Document

## Introduction

The interviewer-agent spec replaces the `interviewer` Stub_Stage with the first real agent stage of The Constructors (PRD 7.2, FR-INT-1 to FR-INT-5, and FR-ASK). The other seven stages stay Stub_Stages. The stage talks to the Creator through the existing `ask` Stage_Outcome and the `interrupts` table, one question per turn, in the language of the Creator_Role. It stops asking only when every item of a required-information checklist is judged known by a closed-choice decision, and it then produces a structured brief that becomes the input of the literature stage.

**Requirement 1 comes first and is a live finding.** The owner set `stages.interviewer` in `app-config/model-config.yaml` (committed vendor and model, temperature 1, max_tokens 4096, timeout_seconds 120) and `structured_output_attempts` to 3. `npm run smoke:models` then reported "structured output: ok" and "decision: failed" with an HTTP 400 text that says the forced tool choice types "tool" and "any" are not supported for this model. `decide()` rethrows that error, because `isForcedToolChoiceRejection` returns false for a provider error and accepts only the shape "the provider completed its reply without calling the forced tool". The existing Fallback_Path (a structured-output call, proven to work for this model) therefore never runs. Requirement 1 makes `decide()` treat this provider rejection as a Forced_Tool_Choice_Rejection. This reverses agent-foundation Requirement 5.11 (owner decision OQ-8 of that spec), and Requirement 12 lists every document that must change with it.

Requirements 2 to 11 follow the order of the scope list: the real stage and its conversation (2), role-adapted question writing (3), the stop rule and the checklist (4), the iteration bound (5), clinical constructs (6), the brief (7), the free-text answer length limit (8), traceability (9), the open crisis question (10) and tests with the manual live script (11). Requirement 12 covers documents and the superseded draft.

**What this document does not decide.** Psychometric values and wording that are the owner's are written as Null_Config_Keys or Owner_Wording_Keys. Behaviors were numbered Owner_Decisions (OD-1 and following); the owner has decided all of them except OD-8 (crisis signs), and the requirements implement only the chosen options. The approved Checklist and the wording of each Completeness_Criterion are in Appendix A; the owner copies them into `app-config/psychometric-procedure.yaml` by hand. The document ends with the record of every owner decision and the list of every null key that must be filled before a live run.

The requirements build on code that exists today:

- `src/agents/decision/decide.ts` (`decide`, `DecisionFallbackError`, `TraceWriteError`), `observe.ts` (`RecordingModel`, `isForcedToolChoiceRejection`, `StreamObservation`), `fallback.ts` (`runFallback`, `buildFallbackSchema`) and `criterion.ts` (`Criterion`, `UNCERTAIN_VALUE`).
- `src/agents/structured/structured-call.ts` (`runStructuredCall`, `StructuredCallError`), which does not write a Trace_Record itself.
- `src/agents/prompt-registry/registry.ts` (`loadPrompt`, `renderPrompt`), with one template file `src/agents/prompts/<Prompt_Stage>.md` per Prompt_Stage, and `PROMPT_STAGES` in `src/lib/config/prompt-stages.ts`.
- `src/agents/trace/` (`TraceRecord`, `MemorySink`, `SupabaseSink`) and the table `public.agent_calls`.
- `src/agents/smoke/` (`probes.ts`, `plan.ts`, `main.ts`), where `pairOutcome` already counts a Decision_Probe outcome `fallback` as a succeeded pair.
- `src/pipeline/outcomes.ts` (`StageImplementation`, `StageContext`, `stageOutcomeSchema`), `registry.ts` (`STAGE_REGISTRY`), `orchestrator.ts` (ask, resume, retry, early end, failure reasons), `resume-state.ts` and `stages/interviewer.ts`, `stages/literature.ts` and `stages/stub-common.ts`.
- `public.interrupts` (`run_id`, `stage`, `target_role`, `question`, `options`, `answer`, `created_at`, `answered_at`), the RPCs `open_interrupt` and `answer_interrupt`, and `answerInterrupt` in `src/app/actions/pipeline-run.ts`.
- `pipeline_runs.request_text`, `stage_results.metrics` (jsonb) and `stage_results.output_ref` (text), `public.agent_calls`.
- `app-config/psychometric-procedure.yaml` (`interview.max_iterations: null`, `interview.checklist_items`, five provisional ids that the owner replaces with the approved list of Appendix A), `pipeline-runtime.yaml` (`runs.max_request_chars`, `stages.attempt_timeout_seconds`, `stages.max_attempts`) and `copy-text.yaml` (`clinical_warning.scientist.body: null`, `clinical_warning.business.redirect_message: null`, button labels already set).

## Glossary

- **Interviewer**: the real Stage_Implementation of Stage_Name `interviewer`, replacing the Stub_Stage in `src/pipeline/stages/interviewer.ts`.
- **Interview_Turn**: one Stage_Attempt of the Interviewer that ends with `ask` or `completed`. A resumed run starts a new Interview_Turn with the answer to the previous question.
- **Interview_Question**: a Stage_Question the Interviewer writes to gather information for the checklist.
- **Clinical_Gate_Question**: the Stage_Question of Requirement 6 that confirms how a clinical construct is handled.
- **Question_Purpose**: a short machine-readable tag stored with each Stage_Question: `interview_question:<checklist id>` or `clinical_gate`.
- **Conversation_Record**: the ordered list of the Creator's Request_Text, every Stage_Question of the run's `interviewer` Stage_Slot and each answer, rebuilt from `public.interrupts` rows.
- **Checklist**: the list of required-information items read from `interview.checklist_items` in Procedure_Config. One Checklist serves both Creator_Roles (OD-4).
- **Checklist_Item**: one entry of the Checklist, identified by its id.
- **Completeness_Criterion**: the owner-approved sentence that states when one Checklist_Item is known. Stored under `interview.completeness_criteria.<id>`.
- **Known_Decision**: one `decide()` call with one Criterion for one Checklist_Item, choices `boolean`, `allowUncertain` true. The answer `true` means known. The answer `false` or an Uncertain instance means not known.
- **Stop_Rule**: the rule that the Interviewer returns `completed` only when, within one Interview_Turn, every Checklist_Item has a Known_Decision answer `true`.
- **Iteration_Count**: the number of Interview_Questions (Question_Purpose `interview_question:*`) already asked in the run. Clinical_Gate_Questions do not count (OD-2).
- **Iteration_Bound**: the value of `interview.max_iterations`, an owner decision, `null` today.
- **Bound_Failure**: what the Interviewer does when the Iteration_Count has reached the Iteration_Bound and at least one Checklist_Item is not known: the run ends `failed` with the Failure_Reason code `interview_incomplete` (OD-3).
- **Clinical_Classification**: the answer of one `decide()` call that classifies the construct as `clinical` or `non_clinical`, with Uncertain allowed.
- **Nearby_Construct**: a non-clinical construct that the model proposes in place of a clinical construct for a Business Creator.
- **Interview_Brief**: the structured output of the Interviewer, validated by `interviewBriefSchema` (Zod), passed to the literature stage as its input and persisted for the report.
- **Brief_Schema**: the Zod schema `interviewBriefSchema` in `src/agents/interviewer/`.
- **Role_Guidance**: the role-specific text block that the Interviewer's Prompt_Template receives through a Placeholder: Scientist guidance uses theory terms, Business guidance uses plain job-related language.
- **Interviewer_Deps**: the injected dependencies of the Interviewer: model builder, Prompt_Registry, TraceSink, Conversation_Source and clock. Tests inject fakes; the registry entry uses real ones created without any network call at import time.
- **Conversation_Source**: the interface that returns the Interrupt_Rows of a run's `interviewer` Stage_Slot, in `created_at` order. The real implementation reads `public.interrupts` through the service-role client. Tests use an in-memory implementation.
- **Interrupt_Row**: one `public.interrupts` row: `id`, `stage`, `question`, `options`, `answer`, `purpose` (Requirement 2), `created_at`, `answered_at`.
- **Provider_Rejection**: a Provider_Error (agent-foundation glossary) that refuses the forced tool choice of a `decide()` request. Classified in Requirement 1.
- **Rejected_Pair_Memory**: the process-level record of (Vendor_Key, model id) pairs that produced a Provider_Rejection.
- **Free_Text_Limit**: the value of `runs.max_answer_chars` in Runtime_Config, an owner decision, `null` today.
- **Procedure_Config**: `app-config/psychometric-procedure.yaml`. Agents never edit it; the owner edits it by hand (the `config-guard` hook blocks agent writes).
- **Runtime_Config**: `app-config/pipeline-runtime.yaml`.
- **Null_Config_Key**: a config key the owner must fill; reading it while `null` throws ConfigError with reason `unset`.
- **Owner_Wording_Key**: a `copy-text.yaml` key whose wording the owner writes; `null` until then.
- **Owner_Decision**: a numbered open decision (OD-n) in the section "Owner decisions and null keys before a live run".
- **Live_Interview_Script**: the manual script of Requirement 11 that runs the Interviewer against the real model, started only by the owner.
- **Stage_Result_Id**: the id of the `stage_results` row of the current Stage_Attempt.

## Requirements

### Requirement 1: Provider rejection of the forced tool choice runs the fallback

**User Story:** As the owner, I want `decide()` to fall back to structured output when a model refuses the forced tool choice at the HTTP level, so that the interviewer's model passes the smoke test and the interview can use closed-choice decisions on it.

#### Acceptance Criteria

1. WHEN a `decide()` primary `ask` call fails with a Provider_Rejection, THE Decision_Helper SHALL classify the failure as a Forced_Tool_Choice_Rejection and SHALL make one Fallback_Path call under agent-foundation Requirement 6.
2. THE Decision_Helper SHALL classify a failure as a Provider_Rejection from structured evidence only: the RecordingModel observation shows a forced tool name for the request, the request failed before any stream event of a completed reply, and the thrown error or an error in its `cause` chain carries the numeric status 400 in a status field.
3. THE Decision_Helper SHALL inspect no error message text to classify a Provider_Rejection.
4. IF the SDK error that carries the HTTP 400 is not a `ModelError`, THEN THE Decision_Helper SHALL still apply requirement 1.2, because the committed rejection surfaces as a provider error whose class the design must verify in the installed SDK type definitions and runtime code before choosing the check.
5. IF the design finds no structured field that identifies the rejection (no status, no error class, no code), THEN THE design SHALL stop and ask the owner before any message-text match is added (OD-1), because a message match contradicts agent-foundation Requirement 5.12.
6. WHEN the Fallback_Path answers after a Provider_Rejection, THE Decision_Helper SHALL write one Trace_Record with `fallbackUsed` true, an `errorMessage` that names the forced tool choice rejection and carries the provider error text, and the primary-path token usage when the provider reported any.
7. WHEN the Decision_Helper classifies a Provider_Rejection for a (Vendor_Key, model id) pair, THE Decision_Helper SHALL add that pair to the Rejected_Pair_Memory.
8. WHILE a (Vendor_Key, model id) pair is in the Rejected_Pair_Memory, THE Decision_Helper SHALL skip the primary `ask` call for that pair, SHALL run the Fallback_Path directly, and SHALL write a Trace_Record with `fallbackUsed` true whose `errorMessage` states that the forced call was skipped because the same vendor and model rejected it earlier in this process.
9. THE Rejected_Pair_Memory SHALL be process-level state keyed by the exact Vendor_Key and model id strings from the Built_Model, SHALL hold no other pair, and SHALL be cleared by an exported reset function that only test code calls.
10. THE Decision_Helper SHALL add a pair to the Rejected_Pair_Memory only after a Provider_Rejection, and SHALL add none after the older shape "reply completed without calling the forced tool", because a later reply of that shape may succeed.
11. IF the Fallback_Path fails after a Provider_Rejection, THEN THE Decision_Helper SHALL keep the pair in the Rejected_Pair_Memory, SHALL write a Trace_Record with `fallbackUsed` true and the error message, and SHALL throw the error that agent-foundation Requirement 6.6 defines.
12. IF a Provider_Error is not a Provider_Rejection (for example a timeout, a status other than 400, a network error or a 400 on a request that forced no tool), THEN THE Decision_Helper SHALL record the error and rethrow it unchanged under agent-foundation Requirement 5.9.
13. WHEN the Live_Smoke_Test runs a Decision_Probe for a pair whose primary call is rejected and whose Fallback_Path answers, THE Live_Smoke_Test SHALL report the decision outcome `fallback`, SHALL report the pair as `succeeded`, and SHALL exit with `EXIT_CODES.allPassed` when no other pair failed.
14. THE Decision_Helper SHALL pass the configured temperature to the Fallback_Path call unchanged, as agent-foundation Requirement 2.11 requires.
15. THE test `src/agents/__tests__/smoke-main.test.ts` case "returns 3 when every target has an undecided value (10.24)" SHALL build its config from explicit TEST ONLY values, so that it no longer depends on `stages.interviewer` being `null` in the committed file.
16. THE test `src/agents/__tests__/agents-source-scan.test.ts` case 12.3 SHALL permit the vendor key spelling inside the Vendor_Key_Map of `models/factory.ts` (the one place steering allows it) and SHALL keep failing on every committed model id and on every vendor spelling in any other file.
17. THE tests that read the committed `app-config/` files SHALL follow the committed values and SHALL assert no model-config value as `null`, as the committed-config test already does.
18. FOR ALL sequences of `decide()` calls for one pair, THE number of primary `ask` requests sent after the first Provider_Rejection SHALL equal zero (idempotence property of the Rejected_Pair_Memory).
19. FOR ALL pairs A and B that differ in Vendor_Key or model id, a Provider_Rejection of A SHALL leave the primary call of B unchanged (isolation property).

### Requirement 2: The Interviewer is a real stage that asks one question per turn

**User Story:** As a Creator, I want the interview to ask me one question at a time and remember what I already answered, so that the conversation feels like a human interviewer and no answer is lost.

#### Acceptance Criteria

1. THE Stage_Registry SHALL hold an Interviewer whose `isStub` is `false`, whose `modelKey` is `interviewer`, whose `inputSchema` accepts the Request_Text and Creator_Role of the current Resume_State, and whose `outputSchema` is the Brief_Schema.
2. THE Stage_Registry SHALL keep `isStub` `true` for the literature, item_writer, language_reviewer, content_panel, structural_screening, simulation and reporter stages.
3. THE Interviewer module SHALL create its real dependencies without any network call, file read or config read at import time.
4. THE Interviewer SHALL be created by a factory that accepts Interviewer_Deps, so that every test runs it with a Fake_Model, a MemorySink and an in-memory Conversation_Source.
5. WHEN an Interview_Turn ends with `ask`, THE Interviewer SHALL return exactly one Stage_Question and no other Stage_Outcome.
6. WHEN the Interviewer returns `ask`, THE Interviewer SHALL return the question text, the options list or `null` for free text, and the Question_Purpose.
7. THE `stageOutcomeSchema` of the `ask` kind SHALL accept an optional `purpose` string, and THE Orchestrator SHALL pass the purpose to `open_interrupt` unchanged.
8. THE system SHALL add one migration that adds the nullable column `public.interrupts.purpose text` and that extends the `open_interrupt` function with an optional purpose parameter, without changing any existing column, grant or policy, and with a pgTAP test file.
9. THE Orchestrator SHALL add the Stage_Result_Id of the current Stage_Attempt to `StageContext` as an optional field, so that the Interviewer can write it into each Trace_Record.
10. WHEN the Interviewer resumes after an answer, THE Interviewer SHALL rebuild the Conversation_Record from the Interrupt_Rows of the run whose `stage` is `interviewer`, ordered by `created_at`, and from the Request_Text in its Stage_Input.
11. THE Interviewer SHALL add no table and no Resume_State field to store the conversation, because the Interrupt_Rows hold each question, its options and its answer.
12. THE Interrupt_Rows SHALL be sufficient for the conversation text and SHALL be insufficient to tell which question was a Clinical_Gate_Question or an Interview_Question, because the table has no field for it; requirement 2.8 therefore adds the Question_Purpose column, and the Interviewer SHALL derive Iteration_Count and gate state from that column only.
13. IF an Interrupt_Row of the run's `interviewer` Stage_Slot other than the latest has no answer, THEN THE Interviewer SHALL fail the Stage_Attempt with an error that names the Interrupt_Row id.
14. IF the answer in `StageContext.answer` differs from the answer of the latest Interrupt_Row, THEN THE Interviewer SHALL fail the Stage_Attempt with an error that names the Interrupt_Row id and SHALL pass nothing to a model.
15. IF an answer of an Option_Answer question is not one of the stored options, THEN THE Interviewer SHALL fail the Stage_Attempt with an error that names the Interrupt_Row id.
16. THE Interviewer SHALL derive all state of an Interview_Turn from the Conversation_Record and the config files, and SHALL keep no state in module variables between Interview_Turns, so that any Worker can run any turn.
17. WHEN the Interviewer re-runs after a failed Stage_Attempt, THE Interviewer SHALL produce the same kind of outcome from the same Conversation_Record and SHALL leave no partial Interrupt_Row, because only the Orchestrator writes Interrupt_Rows, atomically through `open_interrupt`.
18. THE Interviewer SHALL treat every answer, the Request_Text and every model output as data, and SHALL place them in prompts only inside the delimited Placeholder for the Conversation_Record.
19. THE Interviewer SHALL read the Conversation_Source only for the run id of its own `StageContext`.
20. THE Stage_Attempt timeout `stages.attempt_timeout_seconds` and the attempt limit `stages.max_attempts` SHALL apply to the Interviewer unchanged, and THE Interviewer SHALL send the independent Known_Decisions of one Interview_Turn concurrently so that one turn needs about two sequential model round trips instead of one per Checklist_Item.
21. FOR ALL Conversation_Records built from a list of Interrupt_Rows, rendering the Conversation_Record to prompt text and parsing the rendered text back SHALL return the same ordered questions, options and answers (round-trip property).

### Requirement 3: Questions are written by the model for the Creator_Role

**User Story:** As a Scientist or a Business Creator, I want each question in my own kind of language, so that I can answer without translating between theory and my job.

#### Acceptance Criteria

1. WHEN the Interviewer needs an Interview_Question, THE Interviewer SHALL obtain the question text and the optional options list from one `runStructuredCall` whose Zod schema has a non-empty `question` string and an `options` field that is `null` or a non-empty array of non-empty strings.
2. THE Interviewer SHALL write each Interview_Question about exactly one Checklist_Item that is not known, namely the first such item in Checklist order.
3. THE Interviewer SHALL render the question prompt from a Prompt_Template in `src/agents/prompts/` through the Prompt_Registry, and SHALL record the template version that the Prompt_Registry returns.
4. THE Prompt_Template for the Interviewer SHALL receive Role_Guidance through a Placeholder, with one Role_Guidance text for the Scientist role (theoretical anchors, target population, intended dimensions, theory terms allowed) and one for the Business role (the job, the people assessed, what matters for performance, plain language, no theory terms).
5. THE Prompt_Templates for the Interviewer SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold, no loop limit and no brand name of a commercial test.
6. THE Prompt_Templates for the Interviewer SHALL instruct the model to write no diagnostic language, no condition name as a finding about the Creator or the respondents, and no claim of validity.
7. WHERE a natural answer set exists for the question, THE Interviewer SHALL offer options, and WHERE none exists, THE Interviewer SHALL set `options` to `null` so that the Run_Page shows a text input.
8. THE Interviewer SHALL use the committed prompt version check of the Prompt_Registry, so that a template and `prompt_versions` that disagree stop the Stage_Attempt with the registry's error.
9. THE design SHALL decide whether the Interviewer uses one template file for the Prompt_Stage `interviewer` with a task Placeholder or adds Prompt_Stages (with their `prompt_versions` keys), and SHALL keep one recorded `promptStage` and `promptVersion` per call in either case.
10. IF the model returns a question that fails the Zod schema, THEN THE Structured_Call_Helper bound (`structured_output_attempts`) SHALL apply, and an Attempts_Limit_Stop SHALL fail the Stage_Attempt with the stop reason `limitStructuredOutputAttempts` in the error message.
11. THE Interviewer SHALL show the Creator only text that the model wrote for the Interview_Question or that comes from a copy-text key, and SHALL add no inline label or disclaimer text in code.
12. FOR ALL Creator_Roles, THE rendered system prompt of the Interviewer SHALL contain the Role_Guidance of that role and SHALL contain no Role_Guidance text of the other role.

### Requirement 4: Stop rule and checklist judged by closed-choice decisions

**User Story:** As the owner, I want the interview to end only when every required fact is known, so that no later agent has to decide on an assumption.

#### Acceptance Criteria

1. THE Interviewer SHALL read the Checklist from `interview.checklist_items` through the Config_Loader on every Interview_Turn.
2. WHEN an Interview_Turn starts, THE Interviewer SHALL make one Known_Decision per Checklist_Item, each through `decide()` with a Criterion whose `key` is the Checklist_Item id, whose `question` is built from the Completeness_Criterion, whose `choices` are `boolean` and whose `allowUncertain` is `true`.
3. THE Interviewer SHALL read the Completeness_Criterion of each Checklist_Item from `interview.completeness_criteria.<id>` through the Config_Loader, with no fallback, no default and no literal wording in code or prompts.
4. IF `interview.completeness_criteria.<id>` is a Null_Value, THEN THE Interviewer SHALL propagate the ConfigError with reason `unset` that names that key, before any model call.
5. THE Interviewer SHALL count a Known_Decision answer that is an Uncertain instance as not known, and SHALL coerce an Uncertain answer to no other value in any Trace_Record.
6. THE Interviewer SHALL judge one Checklist_Item per `decide()` call and SHALL put no other Checklist_Item in the question of that call.
7. WHEN every Known_Decision of the Interview_Turn answers `true`, THE Interviewer SHALL leave the interview and SHALL continue with Requirement 6 and then Requirement 7.
8. WHILE at least one Known_Decision of the Interview_Turn does not answer `true`, THE Interviewer SHALL return no `completed` Stage_Outcome.
9. THE Interviewer SHALL base the Stop_Rule on the Known_Decisions of the current Interview_Turn only, and SHALL not carry a `true` answer over from an earlier turn.
10. IF `decide()` throws, THEN THE Interviewer SHALL let the error end the Stage_Attempt, so that the Orchestrator's retry rules apply, and SHALL treat no thrown error as "known" or "not known".
11. THE Interviewer SHALL record each Known_Decision answer in the Trace_Record written by `decide()` with the Checklist_Item id as `criterionKey`.
12. FOR ALL combinations of Known_Decision answers over the Checklist (each `true`, `false` or Uncertain), THE Interviewer SHALL reach the Stop_Rule exit if and only if every answer is `true` (property).
13. THE Checklist items and the Completeness_Criterion wording SHALL be the owner-approved text of Appendix A (OD-4), which the owner copies into Procedure_Config by hand, and THE implementation SHALL write none of that text into `app-config/` itself.
14. THE Interview_Brief schema SHALL contain one entry for every Checklist_Item id, and a contract test SHALL fail when the ids in `interview.checklist_items` and the entry names of the Brief_Schema differ.
15. WHEN the owner changes `interview.checklist_items`, THE Brief_Schema, the Role_Guidance and the criterion keys SHALL change in the same change, and THE contract test of requirement 4.14 SHALL enforce it.

### Requirement 5: Iteration bound

**User Story:** As the owner, I want a bound on the number of questions and a defined outcome when the bound is reached, so that an interview never runs forever and never ends with an assumption.

#### Acceptance Criteria

1. THE Interviewer SHALL read `interview.max_iterations` through the Config_Loader at the start of every Interview_Turn, before any model call.
2. IF `interview.max_iterations` is a Null_Value, THEN THE Interviewer SHALL propagate the ConfigError with reason `unset` that names `interview.max_iterations`, and the run SHALL end `failed` with the existing config failure reason.
3. THE Interviewer SHALL contain no literal for the Iteration_Bound and SHALL pass none into a prompt.
4. WHEN an Interview_Turn ends the Stop_Rule check with at least one Checklist_Item not known and the Iteration_Count is less than the Iteration_Bound, THE Interviewer SHALL ask the next Interview_Question.
5. WHEN an Interview_Turn ends the Stop_Rule check with at least one Checklist_Item not known and the Iteration_Count is greater than or equal to the Iteration_Bound, THE Interviewer SHALL apply the Bound_Failure and SHALL ask no further Interview_Question.
6. WHEN the Interviewer applies the Bound_Failure, THE Interviewer SHALL end the Stage_Attempt with a non-retryable stage failure that carries the Failure_Reason code `interview_incomplete` and the ids of the Checklist_Items that are not known (OD-3).
7. WHEN a Stage_Attempt ends with the `interview_incomplete` failure, THE Orchestrator SHALL end the run `failed` with the Failure_Reason code `interview_incomplete` without a retry, as the Orchestrator already does for a ConfigError, because an agent loop that reaches its bound stops with an actionable error for human review.
8. WHEN the Run_Page shows a run that failed with `interview_incomplete`, THE Run_Page SHALL show the Owner_Wording_Key `pipeline_run.failed_interview_incomplete`.
9. THE Interviewer SHALL build no Interview_Brief while a Checklist_Item is not known, because FR-INT-2 forbids a downstream assumption.
10. WHEN the Bound_Failure ends the run, THE Interviewer SHALL write no text that claims the interview is complete.
11. FOR ALL Iteration_Bound values and Iteration_Counts, THE number of Interview_Questions asked in a run SHALL be less than or equal to the Iteration_Bound (property).

### Requirement 6: Clinical constructs

**User Story:** As a Business Creator, I want a clinical request redirected to a nearby non-clinical construct, and as a Scientist, I want a clear warning that I can confirm, so that the committee never builds a diagnostic tool by accident.

#### Acceptance Criteria

1. WHILE the Conversation_Record holds no answered Clinical_Gate_Question, THE Interviewer SHALL make one Clinical_Classification `decide()` call per Interview_Turn, with choices `clinical` and `non_clinical` and `allowUncertain` true, before it writes an Interview_Question.
2. THE Interviewer SHALL render the Clinical_Classification question text and the definition of "clinical" and "non-clinical" from the Prompt_Template and Procedure_Config only, with no diagnostic term list in code.
3. THE Interviewer SHALL treat an Uncertain Clinical_Classification as `clinical`, so that the gate errs toward asking (OD-5, decided).
4. WHEN the Clinical_Classification is `non_clinical`, THE Interviewer SHALL continue the Interview_Turn without a Clinical_Gate_Question.
5. WHEN the Clinical_Classification is `clinical` and the Creator_Role is `business`, THE Interviewer SHALL obtain a Nearby_Construct (name and one-sentence description) from one `runStructuredCall`, and SHALL ask one Clinical_Gate_Question whose text is the Owner_Wording_Key `clinical_warning.business.redirect_message` filled with `{construct_name}` and `{alternative_construct}` and whose options are the existing keys `clinical_warning.business.accept_button` and `clinical_warning.business.revise_button`.
6. WHEN the Clinical_Classification is `clinical` and the Creator_Role is `scientist`, THE Interviewer SHALL ask one Clinical_Gate_Question whose text is the Owner_Wording_Key `clinical_warning.scientist.body` filled with `{construct_name}` and whose options are the existing keys `clinical_warning.scientist.proceed_button` and `clinical_warning.scientist.cancel_button`.
7. THE Interviewer SHALL use the existing copy keys of the `clinical_warning` section and SHALL add no second pair of keys for the same wording.
8. IF `clinical_warning.business.redirect_message` or `clinical_warning.scientist.body` is a Null_Value when the gate needs it, THEN THE Interviewer SHALL propagate the ConfigError that names that key and SHALL not paraphrase the missing wording with a model.
9. THE Clinical_Gate_Question SHALL be asked at most once per run, including after a revised description; WHEN the Conversation_Record holds an answered Clinical_Gate_Question, THE Interviewer SHALL not classify again.
10. WHEN a Scientist answers with the proceed option, THE Interviewer SHALL record the choice in the Interview_Brief and SHALL continue the interview with the construct unchanged.
11. WHEN a Business Creator answers with the accept option, THE Interviewer SHALL render the Nearby_Construct into the Conversation_Record as the construct of the interview, and the Known_Decisions of the following Interview_Turns SHALL judge the Checklist against that construct.
12. WHEN a Creator answers with the cancel or revise option, THE Interviewer SHALL continue the interview by asking one free-text Interview_Question for the `construct_definition` Checklist_Item whose text is the Owner_Wording_Key `interview.revise_request_question`, which requests a revised description of the construct (OD-6).
13. IF `interview.revise_request_question` is a Null_Value when a Creator selects cancel or revise, THEN THE Interviewer SHALL propagate the ConfigError with reason `unset` that names that key and SHALL not paraphrase the missing wording with a model.
14. THE Interviewer SHALL write no diagnostic language, no risk level and no condition name as a statement about the Creator or the respondents in any text it composes.
15. THE Interviewer SHALL block no Scientist from proceeding after the explicit warning, and SHALL redirect a Business Creator only by offering a choice, never by changing the request without the Creator's answer.
16. THE Interview_Brief SHALL record the Clinical_Classification, the Clinical_Gate_Question choice and the construct used, so that the report can show them.
17. FOR ALL Clinical_Classification answers and Creator_Roles, THE Interviewer SHALL ask a Clinical_Gate_Question if and only if the answer is `clinical` or Uncertain (property).

### Requirement 7: Structured brief for the literature stage

**User Story:** As the literature stage, I want a validated brief with every checklist fact, so that I can start the research without guessing what the Creator meant.

#### Acceptance Criteria

1. WHEN every Checklist_Item is known (Requirement 4.7) and the clinical gate does not hold the run, THE Interviewer SHALL build the Interview_Brief with one `runStructuredCall` whose schema is the Brief_Schema, whose input is the Conversation_Record, and whose prompt instructs the model to use only facts the conversation states.
2. THE Brief_Schema SHALL be a Zod strict object that contains the Request_Text, the Creator_Role, the construct name, one non-empty entry per Checklist_Item id, the clinical record of Requirement 6.16 and the number of Interview_Turns, and SHALL reject an unknown key.
3. THE Interviewer SHALL validate the structured output against the Brief_Schema before it returns `completed`, and SHALL return the parsed value as the Stage_Output.
4. THE Interviewer SHALL pass the Interview_Brief forward as the Stage_Output and SHALL pass no raw model message, no tool-use block and no model metadata.
5. THE literature Stub_Stage SHALL change its `inputSchema` from the interviewer stub output to the Brief_Schema, and SHALL keep its output schema and `isStub` `true`.
6. THE tests whose fixtures pass the interviewer stub output into the literature stage SHALL use an Interview_Brief fixture labeled TEST ONLY instead.
7. WHEN the Interviewer returns `completed`, THE Worker SHALL persist the Interview_Brief in the existing column `stage_results.metrics` of the succeeded Stage_Attempt, under the key `output`, written by the existing attempt-ending RPC with one added optional parameter, with no new table and no new column.
8. THE system SHALL keep the Interview_Brief readable for the report after the literature stage replaces `resume_state.stageInput`, because the report reads `stage_results.metrics`.
9. THE Creator SHALL read the stored Interview_Brief through the existing RLS policy on `stage_results`, and THE system SHALL add no policy and no grant.
10. THE Interviewer SHALL leave `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` null for its Stage_Attempts, because one Stage_Attempt makes several calls and the `agent_calls` rows are the per-call record (OD-7, decided).
11. THE Interviewer SHALL create no `scales` row, set no `pipeline_runs.scale_id` and write no `validity_tier`, as the Stub_Run rules of pipeline-skeleton Requirement 5.6 require until a later stage creates the scale.
12. FOR ALL valid Interview_Briefs, serializing the brief to JSON and parsing it with the Brief_Schema SHALL produce an equivalent brief (round-trip property).
13. IF the structured call returns an Attempts_Limit_Stop or output that fails the Brief_Schema, THEN THE Interviewer SHALL fail the Stage_Attempt with the Structured_Call_Helper error, so that the Orchestrator's retry rules apply.

### Requirement 8: Free-text answer length limit

**User Story:** As the owner, I want a limit on free-text answer length enforced where the answer is stored, so that no oversized answer reaches the database or a model prompt.

#### Acceptance Criteria

1. THE Runtime_Config SHALL gain the Null_Config_Key `runs.max_answer_chars`, a positive integer, and the config schema SHALL accept `null` for it, with an owner-facing comment in the file.
2. THE `answerInterrupt` server action SHALL read `runs.max_answer_chars` through the Config_Loader on every call and SHALL pass the value to the Answer_RPC as a new parameter, so that the SQL holds no number (the pattern `start_run` uses for `p_max_active`).
3. IF `runs.max_answer_chars` is a Null_Value, THEN THE `answerInterrupt` server action SHALL return the existing `errors.page_config` message with the key `runs.max_answer_chars` and SHALL call no RPC.
4. THE system SHALL add one migration that replaces `answer_interrupt(uuid, jsonb)` with a function that accepts the limit as a third parameter, keeps `SECURITY DEFINER`, `search_path = ''` and the existing grants, and drops the old two-parameter signature in the same migration.
5. WHERE the interrupt's `options` is `null`, THE Answer_RPC SHALL refuse a JSON answer that is not a JSON string, and a JSON string whose character length is greater than the limit, store nothing and leave the Pipeline_Run unchanged.
6. WHERE the interrupt's `options` is a list, THE Answer_RPC SHALL apply the existing option check and no length check.
7. WHEN the Answer_RPC refuses a free-text answer for length, THE Answer_RPC SHALL return the refusal code `answer_refused_too_long`, and THE `answerInterrupt` server action SHALL map it to the Owner_Wording_Key `pipeline_run.answer_refused_too_long` filled with `{limit}`.
8. WHEN the Answer_RPC refuses a free-text answer that is not a JSON string, THE Answer_RPC SHALL return the existing refusal code `answer_refused_invalid_option`.
9. IF the limit parameter is null, THEN THE Answer_RPC SHALL raise an error and store nothing, so that no caller bypasses the limit.
10. THE Answer_RPC SHALL count characters, not bytes, with `char_length` on the text of the JSON string.
11. THE Question_Panel of the Run_Page SHALL keep its behavior: the refusal message appears and the typed text is kept (run-screen Requirement 7.6), and the Question_Panel SHALL change nothing else in this spec.
12. THE pgTAP tests SHALL cover a free-text answer at the limit, one character over the limit, a non-string answer to a free-text question, a null limit, an option question with a long option, the old signature no longer existing, and the unchanged refusal codes.
13. THE unit tests of `answerInterrupt` SHALL cover the null limit (no RPC call), the limit passed through to the RPC with the exact value read, and the mapping of `answer_refused_too_long` to its copy key, with a fake Supabase client.
14. FOR ALL free-text answers and limits, THE Answer_RPC SHALL store the answer if and only if its string length is less than or equal to the limit (property, in pgTAP with a fixed `setseed`).

### Requirement 9: Traceability of every model call

**User Story:** As the owner, I want every interviewer model call traced, so that the report can explain every question and every checklist judgement (NFR-1).

#### Acceptance Criteria

1. THE Interviewer SHALL write one Trace_Record to the TraceSink for every model call it makes: each Known_Decision, each Clinical_Classification, each question-writing call, each Nearby_Construct call and the brief call.
2. THE Trace_Record of each call SHALL hold the model id, the model version when the provider reports it, the vendor, the temperature, the other Generation_Settings, the prompt stage, the prompt version, the run id, the Stage_Result_Id, the criterion key (the Checklist_Item id for a Known_Decision, a fixed call-kind key for the others) and the answer.
3. THE Trace_Record of a `decide()` call SHALL hold the decision answer, with an Uncertain answer stored as Uncertain, and SHALL hold `fallbackUsed` as Requirement 1 defines.
4. THE Interviewer SHALL write the Trace_Record of a structured call (question, Nearby_Construct, brief) with the answer `null` and the call-kind key as `criterionKey`, because the text content is already stored in the `interrupts` row or in the Interview_Brief.
5. THE system SHALL provide one traced structured-call helper in `src/agents/structured/` that calls `runStructuredCall` and writes the Trace_Record, including for a failed call, and THE Interviewer SHALL make no structured call outside that helper.
6. IF the TraceSink throws, THEN THE Interviewer SHALL fail the Stage_Attempt and SHALL keep the call outcome in the error, as `TraceWriteError` does for `decide()`.
7. THE Interviewer SHALL write the Interview_Brief decision data into no `agent_decisions` row, because the Interviewer decides nothing on the Creator's behalf without asking; WHERE a later spec adds such a decision, that spec writes the `agent_decisions` row with its rationale.
8. THE Trace_Records SHALL write no API key, no Conversation_Record text and no rationale field.
9. THE tests SHALL use a MemorySink and SHALL assert one Trace_Record per model call, the prompt version in each, and the Checklist_Item id as `criterionKey`.

### Requirement 10: Crisis signs stay an open question

**User Story:** As the owner, I want the open crisis-sign question recorded and not silently built, so that I decide the behavior before any code claims to handle it.

#### Acceptance Criteria

1. THE Interviewer SHALL implement no detection of personal crisis and SHALL show no help-resource text, because FR-INT-6 and PRD open question 7 are undecided.
2. THE document section "Owner decisions and null keys before a live run" SHALL list FR-INT-6 as OD-8, with its dependencies: what counts as a sign of crisis, which resources are shown, in which roles, and whether the run continues.
3. THE Prompt_Templates for the Interviewer SHALL make no claim that the system detects or handles crisis.

### Requirement 11: Tests and the manual live script

**User Story:** As the owner, I want the interviewer fully tested with fake models and one manual live script that I start myself, so that `npm test` never spends money and I still see a real interview before the demo.

#### Acceptance Criteria

1. THE unit and property tests of this spec SHALL use Fake_Models and in-memory implementations only, SHALL make no network call and SHALL read no real API key.
2. THE tests of `decide()` SHALL cover: a Provider_Rejection with status 400 that runs the Fallback_Path and writes `fallbackUsed` true; the skip on the second call for the same pair; a different pair that still sends the forced call; a 400 on a request that forced no tool that is rethrown; a failed Fallback_Path; and the reset function.
3. THE tests of the Interviewer SHALL cover: one question per turn; the Stop_Rule with each Uncertain answer; the null `interview.max_iterations`; the Bound_Failure with the ids of the unknown Checklist_Items and no retry; the Scientist and Business clinical gate paths including the null wording keys; the revise path with the null `interview.revise_request_question`; the brief schema round trip; the Conversation_Record round trip; mismatch errors of Requirement 2.13 to 2.15; and the Role_Guidance of each role.
4. THE property tests SHALL cover the properties stated in Requirements 1.18, 1.19, 2.21, 4.12, 5.11, 6.17, 7.12 and 8.14, with a fixed seed and a printed failing input.
5. THE registry test SHALL assert that `interviewer` has `isStub` `false` and that each of the other seven stages has `isStub` `true`.
6. THE existing pipeline tests that rely on the interviewer stub's single question (`orchestrator`, `worker`, `resume-answer`, `registry` tests and the stub-run integration test) SHALL use a stub interviewer injected by the test or the test-variants module, and SHALL not call a model.
7. THE test for the config contract SHALL assert that `interview.checklist_items`, the Brief_Schema entry names and the keys under `interview.completeness_criteria` agree, without asserting any wording or number.
8. THE prompt source-scan tests of agent-foundation SHALL cover the new Prompt_Templates without a new allowlist entry.
9. THE tests SHALL assert no committed model-config value as `null` and SHALL name no vendor or model id.
10. THE project SHALL provide one Live_Interview_Script, run with `tsx` through a new npm script `interview:live`, outside `npm test`, that runs the Interviewer in process for the request "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder) once as Scientist and once as Business.
11. THE Live_Interview_Script SHALL refuse to start unless the owner passes an explicit confirmation flag that states the run is billable.
12. THE Live_Interview_Script SHALL use real config, the real Model_Factory and an in-memory Conversation_Source and MemorySink, SHALL read each answer from the owner's terminal input, SHALL print every question with its options and the final Interview_Brief, and SHALL print the Trace_Records of the run.
13. THE Live_Interview_Script SHALL redact every API key value from printed text, as the Live_Smoke_Test does.
14. THE Live_Interview_Script SHALL stop with the ConfigError message when a required Null_Config_Key is unset.
15. THE Live_Interview_Script SHALL be run only by the owner, and no hook, test or agent SHALL start it.

### Requirement 12: Documents and the superseded draft

**User Story:** As the owner, I want the documents that this spec changes updated together, so that no steering file or old draft contradicts the code.

#### Acceptance Criteria

1. THE draft `.kiro/specs/04-interviewer-agent.md` SHALL stay in the repository and SHALL be marked superseded by this spec, because `structure.md` keeps the early drafts for history and its API examples are wrong (static `LLMDecisionModel.ask`, `'Uncertain'` as a string, `decision.choice`, an exported `interrupt()`, a Graph-era loop and keyword fallback heuristics).
2. THE mark SHALL replace the top note of that file with one line that names `.kiro/specs/interviewer-agent/` as the active spec and tells the reader to implement from it only.
3. THE steering file `.kiro/steering/strands-agents.md` SHALL replace its sentence that a provider HTTP error rejecting the forced tool choice is a failed call with the behavior of Requirement 1, in the same change.
4. THE agent-foundation documents SHALL carry a note that Requirement 5.11 and the Provider_Error part of the Forced_Tool_Choice_Rejection glossary entry are superseded by interviewer-agent Requirement 1.
5. THE `src/agents/README.md` SHALL describe the Rejected_Pair_Memory, the `fallback` smoke outcome and the `interview:live` script.
6. THE `.kiro/steering/structure.md` active-spec list SHALL include `interviewer-agent`, and its `src/agents/` row SHALL name the interviewer folder.
7. THE `app-config/README.md` SHALL describe each new key of this spec with its allowed values and no number.
8. THE implementation SHALL run no git command and SHALL list the files to commit at the end of each task.

## Owner decisions and null keys before a live run

### Owner decisions

| Id | Decision | State | Owner's choice |
| --- | --- | --- | --- |
| OD-1 | Classification evidence for a Provider_Rejection (Requirement 1.2 to 1.5) | decided | Status 400 in a status field of the thrown error or an error in its `cause` chain, plus a forced tool name in the request. If the design finds no such structured field, the design stops and asks the owner; no message-text match is added without that answer. |
| OD-2 | What the Iteration_Count counts (Requirement 5) | decided | Only Interview_Questions count toward `interview.max_iterations`; the Clinical_Gate_Question does not. |
| OD-3 | Behavior at `interview.max_iterations` (Requirement 5.5 to 5.10) | decided | `fail`: the Bound_Failure ends the run `failed` with `interview_incomplete`, no retry. The `end_early` and `ask_creator` options, their copy keys and the selector key `interview.on_bound_reached` were dropped. |
| OD-4 | Checklist items and Completeness_Criterion wording (Requirement 4.13, Appendix A) | decided | Checklist: `construct_definition`, `target_population`, `intended_dimensions`, `time_frame`, `context_of_use`, with the draft criteria approved as written. One Checklist for both roles. `response_format` was removed from the Checklist and the Brief_Schema; the item-writer spec reads the response format from config. The candidate `construct_boundaries` was not added. |
| OD-5 | An Uncertain Clinical_Classification (Requirement 6.3) | decided | Counts as `clinical`, so the gate asks. |
| OD-6 | Behavior after the Creator declines the clinical construct (Requirement 6.12) | decided | Continue the interview with a request for a revised description. The `end_early` variant, its copy key and the selector key `interview.on_clinical_revise` were dropped. |
| OD-7 | `stage_results` model columns (Requirement 7.10) | decided | Left null for the Interviewer; `agent_calls` is the per-call record. |
| OD-8 | FR-INT-6 crisis signs (Requirement 10) | **open** | Not built. Needs: the signs, the resources shown, the roles, and whether the run continues. |
| OD-9 | Runtime check of model-written questions against the forbidden-phrase list | decided | No runtime check now. The forbidden-phrase list stays in the test `copy-text.test.ts`, which covers copy-text only. |
| OD-10 | A cap on the number of options per question | decided | No option cap. Answer length is limited by `runs.max_answer_chars` (Requirement 8). |

### Null keys and Owner_Wording_Keys to fill before a live run

| Key | File | State | Needed when |
| --- | --- | --- | --- |
| `interview.max_iterations` | `psychometric-procedure.yaml` | exists, `null` | every run (read before any model call) |
| `interview.checklist_items` | `psychometric-procedure.yaml` | exists, provisional list still holds the dropped id; the owner replaces it with the five approved ids of Appendix A | every run |
| `interview.completeness_criteria.<id>` for each of the five Checklist_Items | `psychometric-procedure.yaml` | new, `null` until the owner pastes the approved wording of Appendix A | every run |
| `runs.max_answer_chars` | `pipeline-runtime.yaml` | new, `null` | every answer to a free-text question |
| `clinical_warning.scientist.body` | `copy-text.yaml` | exists, `null` | Scientist, clinical construct |
| `clinical_warning.business.redirect_message` | `copy-text.yaml` | exists, `null` | Business, clinical construct |
| `interview.revise_request_question` | `copy-text.yaml` | new, `null` | a Creator declines the clinical construct |
| `pipeline_run.answer_refused_too_long` | `copy-text.yaml` | new, `null` | an over-long free-text answer |
| `pipeline_run.failed_interview_incomplete` | `copy-text.yaml` | new, `null` | a run reaches the Iteration_Bound with a Checklist_Item not known |

Already decided and committed: `stages.interviewer.*` (vendor, model, temperature, max_tokens, timeout_seconds), `structured_output_attempts`, `prompt_versions.interviewer`, the button labels under `clinical_warning`, `runs.max_request_chars`, `stages.max_attempts` and `stages.attempt_timeout_seconds`. The new prompt version keys of requirement 3.9 are non-psychometric and need no owner wording.

An agent cannot edit `psychometric-procedure.yaml` (the `config-guard` hook blocks it), so the owner copies the approved Checklist ids and Completeness_Criterion wording of Appendix A into it by hand, together with `interview.max_iterations`. The implementation task lists each key, its allowed values and its comment for the owner to paste.

## Appendix A: Approved checklist (OD-4)

The owner approved these five Checklist_Items and their Completeness_Criterion wording. They are not yet in `app-config/`; the owner copies the ids into `interview.checklist_items` and each criterion into `interview.completeness_criteria.<id>` of `psychometric-procedure.yaml` by hand. The wording states what the literature stage and the item-writer stage need (FR-LIT-1, FR-LIT-2, FR-ITEM-2, FR-ITEM-6 rule 9), in role-neutral text. One Checklist serves both Creator_Roles; role language changes only the questions (Requirement 3). Theoretical anchors are not a Checklist_Item: the literature stage finds them and a Scientist may volunteer them.

| Id | Downstream need | Completeness_Criterion (approved by the owner) |
| --- | --- | --- |
| `construct_definition` | The literature stage grounds one definition (FR-LIT-1, FR-LIT-2). The item writer receives a locked definition (FR-ITEM-2). | The conversation gives a name for the construct and a description in the Creator's own words that is specific enough to tell it apart from a neighbouring idea. |
| `target_population` | The item writer and the language reviewer choose wording for the people who answer (FR-ITEM-2, FR-LANG-1 `jargon`). | The conversation says who will answer the scale, in enough detail to choose everyday wording for them. |
| `intended_dimensions` | The literature stage returns dimensions and indicators (FR-LIT-2). The item writer writes items per dimension (FR-ITEM-4, FR-ITEM-9). | The conversation says whether the construct is meant as one broad idea or several named parts, and, if several, what each part covers. |
| `time_frame` | FR-ITEM-6 rule 9: one consistent time frame per scale. | The conversation says whether the construct describes how people feel right now, over a recent period, or as a lasting tendency. |
| `context_of_use` | Business: the job and what matters for performance (FR-INT-1). Scientist: the research use. Both: the report and the data policy. | The conversation says what the scale will be used for and in what setting. |
