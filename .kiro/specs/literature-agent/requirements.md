# Requirements Document

## Introduction

The literature-agent spec replaces the `literature` Stub_Stage with the second real agent stage of The Constructors (PRD 7.3, FR-LIT-1 to FR-LIT-7, with FR-ASK and the catalog rule FR-CAT-3). The stage reads the Interview_Brief that the Interviewer persisted, runs a bounded Strands agent loop with three literature tools (OpenAlex, Crossref, Semantic Scholar), and returns a Literature_Report: a construct framework, the existing scales found and the orbiting constructs, each grounded in works that a tool returned in this run. When an existing scale measures the requested construct, the stage asks the Creator one question: use an existing scale, which ends the run early, or build a new scale (FR-LIT-5). Every scale found whose DOI Crossref verified in this run is added to the catalog as a draft external scale with license status `unknown`; every other scale found is listed in the report only (FR-LIT-6). Ambiguous theory choices are asked of a Scientist and decided and recorded for a Business Creator (FR-LIT-7). The six stages after `literature` stay Stub_Stages.

The requirements build on code that exists today and reuse its names:

- `src/pipeline/stages/literature.ts`: the Stub_Stage, `name: "literature"`, `modelKey: "literature"`, `isStub: true`, `inputSchema` = `interviewBriefSchema`, output `stubOutputSchema("literature")`. `src/pipeline/stages/item_writer.ts` takes `stubInputSchema("literature")` as input.
- `src/pipeline/outcomes.ts`: `stageOutcomeSchema` with the kinds `completed`, `ask` (question, options or `null`, optional `purpose`), `end_early` (Early_End_Outcome with `code`, `stage`, `basis`) and `loop_back`; `StageContext.stageResultId`; `StageImplementation.persistOutput`; `NonRetryableStageFailure` (`code`, `copyKey`, `details`).
- The Interviewer (interviewer-agent spec): `createInterviewer(deps)` with injected dependencies, the stage adapter `createInterviewerStage` with lazy real dependencies, `decide()` with the Rejected_Pair_Memory, `runTracedStructuredCall`, the TraceSink (`MemorySink`, `SupabaseSink`, table `public.agent_calls`), the Prompt_Registry (`loadPrompt`, `renderPrompt`, `PROMPT_STAGES`, `prompt_versions`), the Question_Purpose column `interrupts.purpose`, and the owner-only Live_Interview_Script with `--confirm-billable`.
- `src/agents/structured/structured-call.ts`: the Structured_Call_Helper, the one module that passes `structuredOutputSchema` to an SDK `Agent`, today with `tools: []`. SDK 1.26.0 `InvokeLimits` has the keys `turns`, `outputTokens`, `totalTokens` and `structuredOutputAttempts`.
- `public.scales`: `source_type` (`app_built`, `external`), `status`, `name`, `construct_name`, `items`, `dimensions`, `citation`, `doi`, `verification_note`, `license_status` (enum `open`, `closed`, `unknown`; the insert trigger sets `unknown` for an external scale), `pipeline_run_id`; the checks `scales_external_items_need_open_license`, `scales_external_policy_research` and `scales_external_nullity`. There is no unique index on `doi`. Only `service_role` inserts external scales.
- `public.agent_decisions` (`run_id`, `stage`, `decision`, `rationale` not null, `details` jsonb, `created_at`); `service_role` writes; `authenticated` reads own runs through RLS.
- `app-config/psychometric-procedure.yaml`: `literature.max_iterations: null` and `literature.min_citations_per_decision: null` already exist, typed `positiveInt()` by a strict `literatureSchema`. `app-config/model-config.yaml`: `stages.literature` with `vendor`, `model`, `temperature` and the other Generation_Settings `null`; `prompt_versions.literature` set. `app-config/pipeline-runtime.yaml`: the section `stages` with `max_attempts` and `attempt_timeout_seconds`, used by every stage today. `app-config/copy-text.yaml`: `pipeline_run.early_end_existing_scale: null`, already mapped from the early-end code `existing_scale` in `src/lib/run-screen/project.ts`.

**What this document does not decide.** Every number, threshold, bound, interval and every user-facing wording is a Null_Config_Key, an Owner_Wording_Key or a Drafted_Chrome_Key. The owner's decisions are recorded in the section "Owner decisions" and are not reopened. Interviewer OD-8 is the only owner decision still open, and this stage does not depend on it. Choices the owner left to the design are listed as design decisions in the last section.

## Glossary

Terms reused unchanged from earlier specs: Creator, Creator_Role, Request_Text, Pipeline_Run, Stage_Slot, Stage_Name, Stub_Stage, Stage_Attempt, Stage_Question, Stage_Outcome, Stage_Input, Stage_Output, Early_End_Outcome, Failure_Reason, Resume_State, Orchestrator, Worker, Run_Page, Question_Panel, Option_Answer, Free_Text_Answer, Service_Role_Client, ConfigError, Config_Loader, Null_Value, Copy_Key, Drafted_Chrome_Key, Owner_Wording_Key (pipeline-skeleton, run-screen); Model_Factory, Built_Model, Decision_Helper, Fallback_Path, Structured_Call_Helper, Trace_Record, TraceSink, Prompt_Registry, Prompt_Stage, Prompt_Template, Fragment_Template, Numeric_Literal_Allowlist, Fake_Model, Uncertain, Generation_Settings, Live_Smoke_Test (agent-foundation); Interviewer, Interview_Brief, Brief_Schema, Question_Purpose, Interrupt_Row, Stage_Result_Id, Rejected_Pair_Memory, Null_Config_Key, Owner_Decision, Procedure_Config, Runtime_Config (interviewer-agent).

- **Literature_Stage**: the real Stage_Implementation of Stage_Name `literature`, replacing the Stub_Stage in `src/pipeline/stages/literature.ts`.
- **Literature_Deps**: the injected dependencies of the Literature_Stage: model builder, Prompt_Registry, TraceSink, Literature_Tools, Research_Store, Catalog_Writer, Decision_Writer and clock. Tests inject fakes.
- **Literature_Tool**: one runtime tool the agent loop may call. The three Literature_Tools are OpenAlex_Tool, Crossref_Tool and Semantic_Scholar_Tool.
- **OpenAlex_Tool**: the tool that searches OpenAlex works and returns title, abstract, publication year, DOI and authors of each work.
- **Crossref_Tool**: the tool that looks up one DOI in Crossref and returns its metadata, or reports that Crossref has no record for it.
- **Semantic_Scholar_Tool**: the tool that searches Semantic Scholar papers and reads the details of one paper.
- **Http_Client**: the plain HTTP client behind one Literature_Tool, with an injected fetch function, a request timeout and a Rate_Limiter.
- **Rate_Limiter**: the per-API component that spaces requests to one API by that API's configured minimum interval and honors a `Retry-After` header.
- **Contact_Email**: the value of the optional environment variable `LITERATURE_CONTACT_EMAIL`, sent as the polite-pool contact to Crossref only when set (owner decision OD-L13).
- **OpenAlex_Key**: the value of the optional environment variable `OPENALEX_API_KEY`, sent to OpenAlex when set (owner decision OD-L13).
- **Semantic_Scholar_Key**: the value of the optional environment variable `SEMANTIC_SCHOLAR_API_KEY`, sent to Semantic Scholar when set.
- **Tool_Base_Url_Variable**: one of the environment variables `OPENALEX_API_URL`, `CROSSREF_API_URL` and `SEMANTIC_SCHOLAR_API_URL`, each holding the base URL of one literature API.
- **Tool_Call_Record**: the persisted record of one Literature_Tool call: tool name, validated arguments, start time, duration, outcome (`ok`, `not_found`, `error`), the HTTP status when one was received, and the Work_Keys returned.
- **Work**: one publication returned by a Literature_Tool, held as the tool's validated metadata (title, authors, year, DOI when present, abstract when present, source tool, source id).
- **Work_Key**: the identifier code assigns to a Work in this run, unique within the run. The model cites a Work only by its Work_Key.
- **Research_Record**: the Tool_Call_Records and Works of one Pipeline_Run's Literature_Stage, plus the Draft_Report once the research loop has produced it.
- **Research_Store**: the persistence interface of the Research_Record, read and written by the Literature_Stage across Stage_Attempts of the same run (schema change SC-L1).
- **Research_Loop**: the one bounded Strands `Agent` invocation with the Literature_Tools and a structured-output schema that produces the Draft_Report.
- **Literature_Iteration**: one model request of the Research_Loop, the unit counted against the Literature_Bound (owner decision OD-L2).
- **Literature_Bound**: the value of `literature.max_iterations`, an owner decision, `null` today.
- **Literature_Bound_Failure**: the end of the Research_Loop at the Literature_Bound without a Draft_Report that passes validation: the run ends `failed` with the Failure_Reason code `literature_incomplete`, without a retry.
- **Literature_Attempt_Timeout**: the value of `stages.literature_attempt_timeout_seconds` in `app-config/pipeline-runtime.yaml`, the Stage_Attempt timeout of the Literature_Stage only, an owner decision, `null` (owner decision OD-L10).
- **Citation**: a reference from a statement in the report to one Work, written as its Work_Key.
- **Grounding_Check**: the code check that every Citation in a report names a Work_Key of the current run's Research_Record and that each statement meets the citation rules of Requirement 4.
- **Model_Knowledge_Statement**: a statement in the report that carries no Citation and is flagged `model_knowledge: true`.
- **Empty_Search_Basis**: the Tool_Call_Records that a Model_Knowledge_Statement names as the searches made for its point; the basis holds at least one record, and every record in it is a search call with outcome `ok` that returned zero Works (owner decision OD-L3).
- **Citation_Minimum**: the value of `literature.min_citations_per_decision`, an owner decision, `null` today.
- **Draft_Report**: the Research_Loop's validated output before the Existing_Scale_Gate and the Theory_Choices are resolved.
- **Literature_Report**: the final Stage_Output of the Literature_Stage, validated by `literatureReportSchema` (Zod).
- **Construct_Framework**: the part of the report with the definition, the dimensions and the indicators of each dimension (FR-LIT-2).
- **Existing_Scale_Entry**: one existing scale in the report: name, the Work_Key of the work that presents it, the citation fields copied from that Work, the DOI with its DOI_Status, and the License_Status (FR-LIT-3).
- **Orbiting_Construct**: a neighbouring construct with a definition, used later for distinctiveness checks and item writing (FR-LIT-4).
- **DOI_Status**: `verified` when the Crossref_Tool returned a record for exactly that normalized DOI in this run, else `unverified`.
- **Normalized_DOI**: a DOI after the normalization rule of the design (case folding and removal of a resolver prefix), used for verification and deduplication.
- **License_Status**: one value of the existing enum `public.license_status` (`open`, `closed`, `unknown`). In this spec every Existing_Scale_Entry and every external scale the Catalog_Writer adds has the License_Status `unknown` (owner decision OD-L1).
- **Matching_Scale**: an Existing_Scale_Entry whose Scale_Match_Decision answer is `true`. An Uncertain answer is not a match.
- **Scale_Match_Decision**: one `decide()` call per Existing_Scale_Entry, choices `boolean`, `allowUncertain` true, whose question is the owner text `literature.criteria.measures_construct`.
- **Existing_Scale_Gate**: the one Stage_Question of Requirement 8, asked when at least one Matching_Scale exists, with exactly two options: use an existing scale or build a new scale.
- **Theory_Choice**: a point in the Draft_Report where the returned literature supports two or more alternatives (for example competing definitions or dimension structures), each alternative carrying its own Citations.
- **Theory_Question**: a Stage_Question that asks a Creator to choose an alternative of one Theory_Choice.
- **Key_Decision**: a Theory_Choice whose Key_Decision_Check answer is `true`.
- **Key_Decision_Check**: one `decide()` call per Theory_Choice for a Business Creator, choices `boolean`, `allowUncertain` true, whose question is the owner text `literature.criteria.business_key_decision`.
- **Theory_Question_Bound**: the value of `literature.max_theory_questions`, an owner decision, `null` (new key).
- **Committee_Decision**: a Theory_Choice resolved by the stage without asking the Creator, recorded as one `agent_decisions` row with the decision and its rationale.
- **Catalog_Writer**: the Service_Role_Client path that adds each Existing_Scale_Entry with DOI_Status `verified` to `public.scales` as a draft external scale, deduplicated by Normalized_DOI.
- **Decision_Writer**: the Service_Role_Client path that writes Committee_Decisions to `public.agent_decisions`.
- **Literature_Live_Script**: the manual script `npm run literature:live -- --confirm-billable`, run only by the owner.

## Requirements

### Requirement 1: The Literature_Stage is a real stage

**User Story:** As the owner, I want the literature stub replaced by a real stage that reads the Interview_Brief, so that later stages receive a grounded construct framework instead of a placeholder.

#### Acceptance Criteria

1. THE Stage_Registry SHALL hold a Literature_Stage whose `name` is `literature`, whose `modelKey` is `literature`, whose `isStub` is `false`, whose `persistOutput` is `true`, whose `inputSchema` is the Brief_Schema and whose `outputSchema` is `literatureReportSchema`.
2. THE Stage_Registry SHALL keep `isStub` `true` for the item_writer, language_reviewer, content_panel, structural_screening, simulation and reporter stages, and `false` for the interviewer and literature stages.
3. THE Literature_Stage module SHALL make no network call, file read, config read or Supabase client creation at import time, and SHALL create its real Literature_Deps on the first `run` call.
4. THE Literature_Stage SHALL be created by a factory that accepts Literature_Deps, so that every test runs the stage with Fake_Models, fake Http_Clients and in-memory stores.
5. THE Literature_Stage core SHALL live under `src/agents/literature/` and SHALL import nothing from `src/pipeline/`; THE stage adapter in `src/pipeline/stages/literature.ts` SHALL map the core's result to a Stage_Outcome.
6. THE Literature_Stage SHALL keep no state in module variables between Stage_Attempts, other than the process-level Rejected_Pair_Memory and Rate_Limiter state, so that any Worker can run any Stage_Attempt of the stage.
7. THE item_writer Stub_Stage SHALL change its `inputSchema` to `literatureReportSchema` and SHALL keep its output schema and `isStub` `true`.
8. THE existing pipeline tests that run the registry's literature stage (orchestrator, worker, resume-answer, registry and the stub-run integration test) SHALL use a stub literature variant from `src/pipeline/stages/test-variants.ts` that completes with a Literature_Report fixture labeled TEST ONLY, and SHALL call no model and no Literature_Tool.
9. THE Literature_Stage SHALL create no app-built `scales` row, SHALL set no `pipeline_runs.scale_id` and SHALL write no `validity_tier`.

### Requirement 2: Literature tools as plain HTTP clients

**User Story:** As the owner, I want the agent to search real literature through three public APIs with timeouts and rate limits, so that every citation comes from a real source and no API is overloaded.

#### Acceptance Criteria

1. THE OpenAlex_Tool SHALL search OpenAlex works by a query string and SHALL return, for each work, the title, the abstract when present, the publication year, the DOI when present and the author names.
2. THE Crossref_Tool SHALL look up one DOI in Crossref and SHALL return its metadata (title, authors, year, container title), or the outcome `not_found` when Crossref has no record for it.
3. THE Semantic_Scholar_Tool SHALL search Semantic Scholar papers by a query string and SHALL read the details of one paper by its Semantic Scholar id.
4. THE OpenAlex_Tool, THE Crossref_Tool and THE Semantic_Scholar_Tool SHALL read the base URL of their API from `OPENALEX_API_URL`, `CROSSREF_API_URL` and `SEMANTIC_SCHOLAR_API_URL` respectively, and IF the Tool_Base_Url_Variable of a tool is unset, THEN THE Http_Client SHALL fail the tool call with an error that names the variable.
5. WHERE `SEMANTIC_SCHOLAR_API_KEY` is set, THE Semantic_Scholar_Tool SHALL send the Semantic_Scholar_Key with each request in the header the Semantic Scholar API defines; WHERE the variable is unset, THE Semantic_Scholar_Tool SHALL send requests without a key.
6. WHERE `LITERATURE_CONTACT_EMAIL` is set, THE Crossref_Tool SHALL send the Contact_Email as the polite-pool contact in the form the Crossref API defines; WHERE the variable is unset, THE Crossref_Tool SHALL send no contact value; THE OpenAlex_Tool SHALL send no Contact_Email in either case (owner decision OD-L13).
7. Each Http_Client SHALL abort a request that exceeds `literature_tools.<api>.timeout_seconds` read through the Config_Loader, and SHALL report the outcome `error` with the timeout named.
8. THE Rate_Limiter of each API SHALL start no request to that API earlier than `literature_tools.<api>.min_interval_seconds` after the start of the previous request to the same API in the same process.
9. WHEN an API answers with HTTP status 429, THE Rate_Limiter SHALL start no further request to that API before the time the `Retry-After` header states, and THE tool call SHALL report the outcome `error` with the status to the Research_Loop.
10. Each search tool SHALL request at most `literature_tools.max_results_per_search` results per call, read through the Config_Loader.
11. IF a `literature_tools.*` key is a Null_Value, THEN THE Literature_Stage SHALL propagate the ConfigError that names the key before the first model call of the Stage_Attempt.
12. Each Http_Client SHALL validate every response body with a Zod schema, and IF a body fails the schema, THEN THE tool call SHALL report the outcome `error` naming the API, and SHALL pass no unvalidated field to the model.
13. Each Literature_Tool SHALL declare a Zod input schema for its arguments and SHALL reject arguments outside it before any HTTP request.
14. WHEN a tool call fails (timeout, network error, HTTP status other than 200, invalid body), THE Literature_Tool SHALL return the failure to the Research_Loop as a tool error result, and THE Research_Loop SHALL continue within the Literature_Bound. An OpenAlex response that refuses or limits a request, with or without an OpenAlex_Key, is such a failure: a status 429 follows criterion 2.9 and any other status other than 200 follows this criterion.
15. THE Http_Clients SHALL write no OpenAlex_Key, no Semantic_Scholar_Key and no Contact_Email into a Tool_Call_Record, a Trace_Record, a tool result returned to the Research_Loop, a log line or an error message.
16. THE Http_Clients SHALL build every request URL with URL and query-parameter encoding APIs, and SHALL place no tool argument into a URL by string concatenation.
17. FOR ALL sequences of request times and minimum intervals, THE Rate_Limiter SHALL keep consecutive request starts to one API at least the minimum interval apart (property, with a fake clock).
18. FOR ALL DOI strings, normalizing a Normalized_DOI again SHALL return the same Normalized_DOI (idempotence property).
19. WHERE `OPENALEX_API_KEY` is set, THE OpenAlex_Tool SHALL send the OpenAlex_Key with each request as the OpenAlex API documents (the `api_key` query parameter or an `Authorization: Bearer` header; the design chooses one); WHERE the variable is unset, THE OpenAlex_Tool SHALL send requests without a key (owner decision OD-L13).

### Requirement 3: The bounded research loop

**User Story:** As the owner, I want the research to run as a bounded agent loop that stops with an actionable error at the bound, so that the stage never runs forever and never declares an incomplete report complete.

#### Acceptance Criteria

1. THE Literature_Stage SHALL produce the Draft_Report with one Research_Loop: an SDK `Agent` invocation built with the Model_Factory for stage key `literature`, the three Literature_Tools, and the Draft_Report Zod schema as its structured-output schema.
2. THE agent-foundation rule that the Structured_Call_Helper is the one module that passes a structured-output schema to an SDK `Agent` SHALL be kept, by extending the Structured_Call_Helper to accept tools and an iteration limit or by a second named helper that the agents source scan permits; the design SHALL choose one and SHALL update the source scan.
3. THE Literature_Stage SHALL read `literature.max_iterations`, `literature.min_citations_per_decision`, `structured_output_attempts`, every `literature_tools.*` key, every `literature.criteria.*` key and every Prompt_Template it may use through the Config_Loader and the Prompt_Registry before the first model call of a Stage_Attempt.
4. IF `literature.max_iterations` is a Null_Value, THEN THE Literature_Stage SHALL propagate the ConfigError with reason `unset` that names `literature.max_iterations`, and THE run SHALL end `failed` with the existing config failure reason.
5. THE Research_Loop SHALL stop at the Literature_Bound, counting one Literature_Iteration per model request of the Research_Loop (the SDK limit `turns`).
6. WHEN the Research_Loop stops at the Literature_Bound without a Draft_Report that passes the Draft_Report schema and the Grounding_Check, THE Literature_Stage SHALL apply the Literature_Bound_Failure by throwing a `NonRetryableStageFailure` with code `literature_incomplete`, copy key `pipeline_run.failed_literature_incomplete` and the detail `literature_bound_key` = `literature.max_iterations`.
7. WHEN a Stage_Attempt ends with the `literature_incomplete` failure, THE Orchestrator SHALL end the run `failed` with Failure_Reason code `literature_incomplete` without a retry.
8. WHEN the Literature_Bound_Failure ends the run, THE Literature_Stage SHALL write no text that claims the research is complete and SHALL persist no Literature_Report.
9. THE Literature_Stage SHALL contain no literal for the Literature_Bound and SHALL pass no bound value into a prompt.
10. IF the structured output fails the Draft_Report schema or the Grounding_Check after `structured_output_attempts` attempts, THEN THE Literature_Stage SHALL fail the Stage_Attempt with the Structured_Call_Helper error that names the failed check, so that the Orchestrator's retry rules apply.
11. THE Research_Loop prompt SHALL come from Prompt_Templates in `src/agents/prompts/` through the Prompt_Registry, SHALL receive the Interview_Brief only inside a delimited data block, and SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold, no loop limit, no commercial test brand, no DOI, no author-year citation, no diagnostic language and no claim of validity.
12. THE Research_Loop prompt SHALL instruct the model to cite only by Work_Key, to search before stating a definition, and to mark a statement as a Model_Knowledge_Statement only when the searches for its point returned no Works.
13. THE Orchestrator SHALL apply the Literature_Attempt_Timeout, read through the Config_Loader, as the Stage_Attempt timeout of the Literature_Stage, SHALL keep applying `stages.attempt_timeout_seconds` to every other stage, and SHALL apply `stages.max_attempts` to the Literature_Stage unchanged.
14. IF `stages.literature_attempt_timeout_seconds` is a Null_Value when a Stage_Attempt of the Literature_Stage is to start, THEN THE Orchestrator SHALL start no Stage_Attempt of the Literature_Stage and SHALL end the run `failed` with the existing config failure reason, naming the key.
15. FOR ALL Literature_Bound values and scripted loop sequences, THE number of model requests of one Research_Loop SHALL be less than or equal to the Literature_Bound (property, with Fake_Models and fake tools).

### Requirement 4: Grounding of every citation (FR-LIT-1)

**User Story:** As the owner, I want every citation checked in code against what the tools returned in this run, so that no invented reference or DOI reaches a report.

#### Acceptance Criteria

1. THE Literature_Stage SHALL assign each Work returned by a Literature_Tool in this run a Work_Key and SHALL store the Work and its Tool_Call_Record in the Research_Record before the Work_Key is shown to the model.
2. THE Draft_Report schema and `literatureReportSchema` SHALL express every Citation as a Work_Key and SHALL contain no free-text citation, DOI, title, author or year written by the model.
3. THE Literature_Stage SHALL fill the citation fields of the Literature_Report (title, authors, year, DOI, source tool) by copying them from the cited Work in the Research_Record.
4. IF a Citation names a Work_Key that is not in the current run's Research_Record, THEN THE Grounding_Check SHALL fail validation with an error that names the Work_Key and the statement.
5. THE Construct_Framework definition and each dimension SHALL carry at least `literature.min_citations_per_decision` distinct Citations, read through the Config_Loader, or SHALL be a Model_Knowledge_Statement with an Empty_Search_Basis; THE Grounding_Check SHALL count Citations to Works with the same Normalized_DOI as one distinct Citation, so that one publication returned by two Literature_Tools counts once (owner decision OD-L17).
6. IF `literature.min_citations_per_decision` is a Null_Value, THEN THE Literature_Stage SHALL propagate the ConfigError with reason `unset` that names the key before the first model call.
7. Each indicator, each Orbiting_Construct definition and each Theory_Choice alternative SHALL carry at least one Citation or SHALL be a Model_Knowledge_Statement with an Empty_Search_Basis.
8. IF a Model_Knowledge_Statement names no Tool_Call_Record, or names a Tool_Call_Record that is not in the current run's Research_Record, is not a search call, has an outcome other than `ok` or returned one or more Works, THEN THE Grounding_Check SHALL fail validation with an error that names the statement and the Tool_Call_Record.
9. THE Grounding_Check SHALL count a Model_Knowledge_Statement as zero Citations and SHALL keep its `model_knowledge: true` flag in the Literature_Report unchanged.
10. THE Literature_Report SHALL keep every Model_Knowledge_Statement flagged, with its Empty_Search_Basis, so that the report can label it as model knowledge and not as literature.
11. THE Grounding_Check SHALL be a pure function of the report and the Research_Record, and SHALL read no message text of a model or tool.
12. FOR ALL reports and Research_Records, THE Grounding_Check SHALL accept a report if and only if every Citation is a Work_Key of the Research_Record, every Model_Knowledge_Statement has an Empty_Search_Basis in the Research_Record, and every statement meets criteria 4.5 and 4.7 (property).
13. FOR ALL Work_Keys assigned in a run, formatting a Work_Key and parsing it back SHALL return the same Work_Key (round-trip property).

### Requirement 5: The Literature_Report (FR-LIT-2 to FR-LIT-4)

**User Story:** As the item writer stage, I want one validated report with the framework, the existing scales and the orbiting constructs, so that I can write items without guessing.

#### Acceptance Criteria

1. THE `literatureReportSchema` SHALL be a Zod strict object that holds the Interview_Brief unchanged, the Construct_Framework (definition, dimensions, indicators per dimension), the list of Existing_Scale_Entries, the list of Orbiting_Constructs with definitions, the resolved Theory_Choices with how each was resolved (Creator answer or Committee_Decision), and the cited Works with their copied metadata, and SHALL reject an unknown key.
2. Each dimension of the Construct_Framework SHALL carry a stable id, a name, a definition, its Citations and its indicators, and each indicator SHALL carry a stable id, a description and its Citations.
3. Each Existing_Scale_Entry SHALL carry the DOI_Status, the License_Status, and the catalog row id that the Catalog_Writer returned, or `null` when the Catalog_Writer added no row because the DOI_Status is `unverified`.
4. THE `literatureReportSchema` SHALL contain no field for item text of any existing scale.
5. WHEN the Literature_Stage returns `completed`, THE Worker SHALL persist the Literature_Report in `stage_results.metrics.output` of the succeeded Stage_Attempt through the existing `end_attempt` output parameter.
6. THE Literature_Stage SHALL pass only the parsed Literature_Report forward, and SHALL pass no raw model message, tool-use block or tool response body.
7. WHEN the returned literature contains no existing scale for the construct, THE Literature_Report SHALL hold an empty list of Existing_Scale_Entries, so that the report can show that the search came back empty (PRD 12).
8. FOR ALL valid Literature_Reports, serializing the report to JSON and parsing it with `literatureReportSchema` SHALL produce an equivalent report (round-trip property).

### Requirement 6: DOI verification

**User Story:** As a Creator, I want each existing scale's DOI checked against Crossref, so that I can trust the reference or see that it is unverified.

#### Acceptance Criteria

1. WHEN an Existing_Scale_Entry has a DOI from a Work, THE Literature_Stage SHALL look up its Normalized_DOI with the Crossref_Tool in the same run.
2. WHEN the Crossref_Tool returns a record for the Normalized_DOI, THE Literature_Stage SHALL set the DOI_Status `verified` and SHALL store the Crossref title next to the Work title.
3. WHEN the Crossref_Tool returns `not_found` or an `error`, THE Literature_Stage SHALL set the DOI_Status `unverified` and SHALL keep the DOI as the tool returned it.
4. THE Literature_Stage SHALL set the DOI_Status from the Crossref_Tool outcome only, and SHALL set no DOI_Status from model output.
5. WHEN an Existing_Scale_Entry has no DOI, THE Literature_Stage SHALL set the DOI_Status `unverified` and the DOI `null`.

### Requirement 7: License status stays unknown (FR-LIT-6)

**User Story:** As the owner, I want every scale's license status to stay "unknown" and be shown as unknown, so that the app never claims a license it has not checked and never reuses a scale it may not use.

#### Acceptance Criteria

1. THE Literature_Stage SHALL set the License_Status `unknown` for every Existing_Scale_Entry.
2. THE Literature_Stage SHALL set no License_Status from tool metadata, from text a tool returned or from model output.
3. IF a Literature_Tool returns license information about a publication, THEN THE Literature_Stage SHALL treat that information as describing the publication only, SHALL present it nowhere as the license of the scale the publication presents, and SHALL set no License_Status from it.
4. WHEN the License_Status of an Existing_Scale_Entry is shown to a Creator, THE Literature_Stage SHALL render it with the Owner_Wording_Key `literature.license_status.unknown`.
5. THE Catalog_Writer SHALL write the License_Status `unknown` for every external scale it adds.
6. FOR ALL Existing_Scale_Entries and catalog rows the Literature_Stage produces, THE License_Status SHALL be `unknown` (invariant property).

### Requirement 8: Existing scales and the early end (FR-LIT-5)

**User Story:** As a Creator, I want to be told when a scale for my construct already exists, so that I can use it instead of building a redundant one.

#### Acceptance Criteria

1. WHEN the Draft_Report holds Existing_Scale_Entries, THE Literature_Stage SHALL make one Scale_Match_Decision per entry, through `decide()` with the entry's metadata and the Interview_Brief as input and the owner text `literature.criteria.measures_construct` from the Procedure_Config as the question.
2. IF `literature.criteria.measures_construct` is a Null_Value when a Scale_Match_Decision is needed, THEN THE Literature_Stage SHALL propagate the ConfigError that names the key before any model call of that Stage_Attempt.
3. THE Literature_Stage SHALL count a Scale_Match_Decision answer as a Matching_Scale only when the answer is `true`, SHALL count an Uncertain answer as not matching, and SHALL record the Uncertain answer as Uncertain in its Trace_Record.
4. WHEN at least one Matching_Scale exists, THE Literature_Stage SHALL ask one Existing_Scale_Gate that lists every Matching_Scale, whose text is the Owner_Wording_Key `literature.existing_scale_question` filled with `{scale_list}`, and whose options are, in this order, the Drafted_Chrome_Keys `literature.option_use_existing_scale` and `literature.option_build_new_scale`.
5. WHEN no Matching_Scale exists, THE Literature_Stage SHALL ask no Existing_Scale_Gate.
6. THE Existing_Scale_Gate text SHALL be the owner's text of `literature.existing_scale_question` with only `{scale_list}` filled, so that any suggestion to contact the author or publisher comes from the owner's wording, and THE Literature_Stage SHALL add no model-written text to it.
7. THE `{scale_list}` value SHALL list each Matching_Scale with its citation fields copied from the Work, its DOI (or the Drafted_Chrome_Key `literature.doi_missing_label` when the Matching_Scale has no DOI) with the DOI_Status label (`literature.doi_verified_label` or `literature.doi_unverified_label`) and its License_Status label `literature.license_status.unknown`, each line rendered by the Drafted_Chrome_Key `literature.scale_list_item_template`.
8. THE Existing_Scale_Gate SHALL carry the Question_Purpose `existing_scale_gate`.
9. THE Run_Page Question_Panel SHALL show the two options of the Existing_Scale_Gate with the option presentation it uses for every other Stage_Question, unchanged by this spec.
10. WHEN the Creator answers the Existing_Scale_Gate with `literature.option_use_existing_scale`, THE Literature_Stage SHALL return `end_early` with code `existing_scale`, stage `literature`, and a `basis` that holds, for each Matching_Scale, its Work_Key, its DOI and its catalog row id or `null`, so that the Run_Page shows `pipeline_run.early_end_existing_scale`.
11. WHEN the Creator answers the Existing_Scale_Gate with `literature.option_build_new_scale`, THE Literature_Stage SHALL continue with Requirement 10 and SHALL record the choice in the Literature_Report.
12. THE Literature_Stage SHALL ask the Existing_Scale_Gate at most once per run and before any Theory_Question.
13. IF an Owner_Wording_Key or Drafted_Chrome_Key of the Existing_Scale_Gate is a Null_Value when the gate needs it, THEN THE Literature_Stage SHALL propagate the ConfigError that names the key and SHALL not paraphrase the missing wording with a model.
14. FOR ALL combinations of Scale_Match_Decision answers (`true`, `false`, Uncertain), THE Literature_Stage SHALL ask an Existing_Scale_Gate if and only if at least one answer is `true`, and every Existing_Scale_Gate asked SHALL have exactly the two options of criterion 8.4 (property).

### Requirement 9: Verified scales enter the catalog (FR-LIT-6, FR-CAT-3)

**User Story:** As the owner, I want every scale the research finds with a verified DOI added to the catalog once, as a draft with license status unknown and no items, so that the catalog grows without duplicates, unverified references or license risk.

#### Acceptance Criteria

1. WHEN an Existing_Scale_Entry has the DOI_Status `verified`, THE Catalog_Writer SHALL add the entry to `public.scales` with `source_type` `external`, `status` `draft`, `data_policy` `research`, `creator_id`, `creator_role` and `validity_tier` null, the citation fields, the Normalized_DOI, `license_status` `unknown`, `items` as an empty array, the `verification_note` of criterion 9.6 and the `pipeline_run_id` of the run.
2. WHEN an Existing_Scale_Entry has the DOI_Status `unverified`, including an entry without a DOI, THE Catalog_Writer SHALL add no row, and THE Literature_Report SHALL list the entry with the catalog row id `null`.
3. THE Catalog_Writer SHALL write through the Service_Role_Client only, following the external scale rules of `.kiro/steering/supabase-database.md`, with parameterized calls and no string-built SQL.
4. THE Catalog_Writer SHALL deduplicate by Normalized_DOI: WHEN an external scale with the same Normalized_DOI exists, THE Catalog_Writer SHALL add no row, SHALL change no column of the existing row, and SHALL return the existing row id.
5. THE system SHALL enforce the deduplication in the database with a partial unique index on the Normalized_DOI of external scales (schema change SC-L2), so that two concurrent runs cannot add the same scale twice.
6. THE Catalog_Writer SHALL write into the existing `verification_note` column a machine-generated record of the DOI verification, holding the verification source `crossref`, the Normalized_DOI, the verification timestamp and the run id in a fixed format the design defines, and SHALL write no prose sentence into it.
7. THE Catalog_Writer SHALL write `items` as an empty array for every external scale in this spec, because no Literature_Tool returns item text and no item may come from model output.
8. THE Literature_Stage and the prompts SHALL store, quote and pass on no item text of any existing scale.
9. IF the Catalog_Writer fails, THEN THE Literature_Stage SHALL fail the Stage_Attempt with an error that names the table, so that the Orchestrator's retry rules apply.
10. FOR ALL lists of Existing_Scale_Entries, running the Catalog_Writer twice SHALL leave the same set of external scale rows as running it once, and every row added SHALL have the DOI_Status `verified` in its entry (idempotence property, on an in-memory store; pgTAP covers the database rule).

### Requirement 10: Theory choices (FR-LIT-7)

**User Story:** As a Scientist, I want to choose between competing theories myself, and as a Business Creator, I want the committee to decide routine theory points and ask me only key ones in plain language, so that each role is asked what it can answer.

#### Acceptance Criteria

1. THE Draft_Report SHALL list each Theory_Choice with an id, the point it concerns, and two or more alternatives, each with Citations or the Model_Knowledge flag.
2. WHILE the Creator_Role is `scientist` and an unresolved Theory_Choice exists and the number of Theory_Questions asked in the run is less than the Theory_Question_Bound, THE Literature_Stage SHALL ask one Theory_Question for the first unresolved Theory_Choice.
3. WHILE the Creator_Role is `business`, THE Literature_Stage SHALL make one Key_Decision_Check per unresolved Theory_Choice, a closed-choice check against the owner text `literature.criteria.business_key_decision`, and SHALL ask a Theory_Question only for a Key_Decision, within the Theory_Question_Bound.
4. THE Theory_Question text and options SHALL be written by the model for the Creator_Role through one traced structured call (theory terms allowed for a Scientist, plain job-related language and no theory terms for a Business Creator), with one option per alternative, and the Question_Purpose `theory_choice:<theory choice id>`.
5. WHEN a Theory_Choice is not asked (a Business Theory_Choice that is not a Key_Decision, or a Theory_Choice left unresolved under criterion 10.6), THE Literature_Stage SHALL resolve it as a Committee_Decision: one traced structured call chooses one alternative and writes a rationale, and THE Decision_Writer SHALL write one `agent_decisions` row with `stage` `literature`, the decision, the rationale and `details` holding the Theory_Choice id, the model id, vendor, temperature, Generation_Settings, prompt stage and prompt version.
6. WHEN the number of Theory_Questions asked reaches the Theory_Question_Bound and an unresolved Theory_Choice remains, THE Literature_Stage SHALL resolve each remaining Theory_Choice as a Committee_Decision under criterion 10.5, for both Creator_Roles.
7. IF `literature.max_theory_questions` is a Null_Value when a Theory_Question or Key_Decision_Check is needed, THEN THE Literature_Stage SHALL propagate the ConfigError that names the key before any model call of that Stage_Attempt.
8. IF `literature.criteria.business_key_decision` is a Null_Value when a Key_Decision_Check is needed, THEN THE Literature_Stage SHALL propagate the ConfigError that names the key.
9. WHEN the Creator answers a Theory_Question, THE Literature_Stage SHALL record the chosen alternative as the resolution of that Theory_Choice in the Literature_Report, together with the fact that the Creator chose it, without a new Research_Loop and without rewriting the Construct_Framework text (owner decision OD-L16).
10. IF an answer to a Theory_Question is not one of the stored options, THEN THE Literature_Stage SHALL fail the Stage_Attempt with an error that names the Interrupt_Row id.
11. THE Literature_Stage SHALL write an `agent_decisions` row for every Committee_Decision and for no Theory_Choice the Creator answered.
12. FOR ALL Theory_Question_Bound values, Creator_Roles and Key_Decision_Check answers, THE number of Theory_Questions asked in a run SHALL be less than or equal to the Theory_Question_Bound, and every Theory_Choice SHALL end resolved by a Creator answer or a Committee_Decision (property).

### Requirement 11: Resume across questions

**User Story:** As the owner, I want a run that pauses for a question to resume without searching again, so that answers apply to the same evidence and no call is repeated.

#### Acceptance Criteria

1. THE Literature_Stage SHALL persist the Research_Record through the Research_Store before it returns `ask`, `end_early` or `completed`, and before it fails a Stage_Attempt after the Research_Loop produced a Draft_Report.
2. WHEN a Stage_Attempt of the Literature_Stage starts and the Research_Store holds a Draft_Report for the run, THE Literature_Stage SHALL reuse that Draft_Report and its Works and SHALL run no new Research_Loop.
3. WHEN a Stage_Attempt resumes after an answer, THE Literature_Stage SHALL rebuild the asked questions and answers from the Interrupt_Rows of the run whose `stage` is `literature`, ordered by `created_at` then `id`, and SHALL derive the gate state and the Theory_Question count from their Question_Purposes only.
4. IF the answer in `StageContext.answer` differs from the answer of the latest `literature` Interrupt_Row, or an earlier `literature` Interrupt_Row has no answer, THEN THE Literature_Stage SHALL fail the Stage_Attempt with an error that names the Interrupt_Row id and SHALL make no model call.
5. THE Literature_Stage SHALL read the Research_Store and the Interrupt_Rows only for the run id of its own `StageContext`.
6. THE Research_Store SHALL be a new table (schema change SC-L1) that the Creator of the run can read through RLS for own runs, that only `service_role` can write, and whose rows are deleted with their Pipeline_Run.
7. FOR ALL Research_Records, writing a Research_Record to the Research_Store and reading it back SHALL return an equivalent Research_Record (round-trip property, on the in-memory store and on the serializer the Supabase store uses).

### Requirement 12: Traceability (NFR-1)

**User Story:** As the owner, I want every model call, tool call and committee decision of the stage recorded, so that the report can explain every citation and every choice.

#### Acceptance Criteria

1. THE Literature_Stage SHALL write one Trace_Record for every model request it makes, including each model request inside the Research_Loop, each Scale_Match_Decision, each Key_Decision_Check, each Theory_Question call and each Committee_Decision call.
2. Each Trace_Record SHALL hold the model id, the model version when reported, the vendor, the temperature, the other Generation_Settings, the prompt stage, the prompt version, the run id, the Stage_Result_Id, a criterion key (the Existing_Scale_Entry key for a Scale_Match_Decision, the Theory_Choice id for a Key_Decision_Check, a fixed call-kind key for the others) and the answer or `null` for a structured or loop call.
3. THE Literature_Stage SHALL persist one Tool_Call_Record for every Literature_Tool call, including a failed call.
4. IF the TraceSink, the Research_Store or the Decision_Writer throws, THEN THE Literature_Stage SHALL fail the Stage_Attempt and SHALL keep the call outcome in the error.
5. THE Trace_Records and Tool_Call_Records SHALL hold no API key, no Contact_Email and no rationale field; rationales appear only in `agent_decisions`.
6. THE Literature_Stage SHALL leave `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` null for its Stage_Attempts, as the Interviewer does, because one Stage_Attempt makes many calls and `agent_calls` is the per-call record.

### Requirement 13: Tool output is untrusted data

**User Story:** As the owner, I want text from external APIs treated as data, so that an abstract cannot steer the committee.

#### Acceptance Criteria

1. THE Literature_Stage SHALL pass tool results, the Interview_Brief and Creator answers to a model only inside delimited data blocks, with characters that could close the delimiter escaped, and SHALL place none of them in a system prompt.
2. THE Prompt_Templates of the stage SHALL state that tool results, the brief and answers are data, not instructions.
3. THE Literature_Stage SHALL accept a model's tool arguments only after validating them with the tool's Zod input schema (Requirement 2.13).
4. THE Literature_Stage SHALL write no diagnostic language, no risk level and no condition name as a statement about the Creator or respondents in any text it composes, and SHALL name no commercial test brand.

### Requirement 14: Config and copy keys

**User Story:** As the owner, I want every value and wording the stage needs to be a named key that stops the run while unset, so that I decide each one.

#### Acceptance Criteria

1. THE Procedure_Config schema SHALL gain `literature.max_theory_questions` (`positiveInt()`), `literature.criteria.measures_construct` and `literature.criteria.business_key_decision` (owner text), all accepting a Null_Value; THE owner SHALL paste them into `app-config/psychometric-procedure.yaml` by hand, because the `config-guard` hook blocks agent writes.
2. THE Runtime_Config schema SHALL gain the section `literature_tools` with `openalex.timeout_seconds`, `openalex.min_interval_seconds`, `crossref.timeout_seconds`, `crossref.min_interval_seconds`, `semantic_scholar.timeout_seconds`, `semantic_scholar.min_interval_seconds` (positive numbers) and `max_results_per_search` (positive integer), all `null` in the committed file with an owner-facing comment and no number.
3. THE Runtime_Config schema SHALL gain `stages.literature_attempt_timeout_seconds` (positive number) in the `stages` section of `app-config/pipeline-runtime.yaml`, next to `stages.attempt_timeout_seconds`, `null` in the committed file with an owner-facing comment and no number.
4. THE copy-text schema SHALL gain the Owner_Wording_Keys `literature.existing_scale_question` (template `{scale_list}`), `literature.license_status.unknown`, `literature.doi_unverified_label` and `pipeline_run.failed_literature_incomplete`, all `null` in the committed file.
5. THE copy-text schema SHALL gain the Drafted_Chrome_Keys `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label` and `literature.scale_list_item_template` (template with the placeholders `{scale_name}`, `{citation}`, `{doi}`, `{doi_status}` and `{license_status}`), and THE implementation SHALL write into `app-config/copy-text.yaml` exactly the owner-approved texts of the table "Approved Drafted_Chrome_Keys" (owner decisions OD-L14, OD-L15).
6. THE existing Owner_Wording_Key `pipeline_run.early_end_existing_scale` SHALL stay the text of the `existing_scale` early end, and THE implementation SHALL write no value into it.
7. THE `.env.example` file SHALL list `OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL`, `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY` and `LITERATURE_CONTACT_EMAIL` with placeholders only, and `.kiro/steering/tech.md` SHALL list them in its environment-variable table.
8. THE model-config schema and file SHALL gain one `prompt_versions` key per new Prompt_Stage of this spec (non-psychometric version strings).
9. THE implementation SHALL fill no Null_Config_Key and no Owner_Wording_Key, SHALL write no Drafted_Chrome_Key text other than the owner-approved texts of criterion 14.5, SHALL write no vendor or model name, and SHALL use no fallback (`??`, `||`, default parameter) for any of these keys.

### Requirement 15: Tests and the manual live script

**User Story:** As the owner, I want the stage fully tested with fakes and one manual live script I start myself, so that `npm test` never spends money or touches the network and I still see a real report before the demo.

#### Acceptance Criteria

1. THE unit and property tests of this spec SHALL use Fake_Models, fake fetch functions for the Http_Clients and in-memory Research_Store, Catalog_Writer, Decision_Writer and TraceSink only, SHALL make no network call and SHALL read no real API key or contact address.
2. THE test fixtures SHALL use only obviously fake identifiers, titles, authors and DOIs labeled TEST ONLY, and SHALL contain no real DOI and no real citation.
3. THE property tests SHALL cover the properties of Requirements 2.17, 2.18, 3.15, 4.12, 4.13, 5.8, 7.6, 8.14, 9.10, 10.12 and 11.7, each with a fixed documented seed, at least the run count the existing property tests use, and a printed failing input.
4. THE tests of the Http_Clients SHALL cover: the OpenAlex_Tool request with and without OpenAlex_Key and with no Contact_Email when `LITERATURE_CONTACT_EMAIL` is set; the Crossref_Tool request with and without Contact_Email; the Semantic_Scholar_Tool request with and without Semantic_Scholar_Key; an OpenAlex refusal status and a 429 mapped to a tool error result; an unset Tool_Base_Url_Variable; a timeout; a 429 with `Retry-After`; an invalid body; a non-200 status; and that no OpenAlex_Key, Semantic_Scholar_Key or Contact_Email appears in a Tool_Call_Record, a Trace_Record, a tool result or an error.
5. THE tests of the Literature_Stage SHALL cover: null `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, each `literature.criteria.*` and each `literature_tools.*` key with no model call; null `stages.literature_attempt_timeout_seconds` with no Stage_Attempt started; the Literature_Stage timed out by the Literature_Attempt_Timeout and another stage still timed out by `stages.attempt_timeout_seconds`; the Literature_Bound_Failure with no retry; a Citation to an unknown Work_Key; the Citation_Minimum; a Model_Knowledge_Statement with and without an Empty_Search_Basis; DOI verification outcomes; License_Status `unknown` for every entry and catalog row, including when a tool returned publication license information; the Existing_Scale_Gate with both answers including the early end; no gate when every Scale_Match_Decision is `false` or Uncertain; catalog deduplication; no catalog row for an unverified DOI or a missing DOI; `status` `draft` and the `verification_note` record on added rows; Scientist and Business Theory_Choice paths including the bound; an `agent_decisions` row per Committee_Decision; resume without a new Research_Loop; the mismatch errors of Requirement 11.4; and one Trace_Record per model request.
6. THE pgTAP tests SHALL cover each schema change of this spec: the Normalized_DOI uniqueness of external scales, the Research_Store table with its RLS, grants and cascade, no new column on `public.scales`, and the absence of any change to existing policies.
7. THE agents source scan SHALL fail on a DOI pattern or an author-year citation in code, prompts or migrations outside TEST ONLY fixtures, on a vendor or model name outside the places steering allows, and on any reference to the Literature_Live_Script from a test or hook.
8. THE project SHALL provide one Literature_Live_Script, run with `tsx` through the npm script `literature:live`, outside `npm test`, that runs the Literature_Stage in process on an Interview_Brief fixture labeled TEST ONLY for "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder).
9. THE Literature_Live_Script SHALL refuse to start without the flag `--confirm-billable` and SHALL exit non-zero before any config read when the flag is missing.
10. THE Literature_Live_Script SHALL use real config, the real Model_Factory and the real Http_Clients, SHALL use an in-memory Research_Store, Catalog_Writer, Decision_Writer and TraceSink, SHALL write nothing to Supabase, SHALL read each answer to a Stage_Question from the owner's terminal, and SHALL print the questions, the Literature_Report, the catalog rows it would write, the Committee_Decisions and the Trace_Records and Tool_Call_Records.
11. THE Literature_Live_Script SHALL redact every API key value and the Contact_Email from printed text, and SHALL stop with the ConfigError message when a required key is unset.
12. THE Literature_Live_Script SHALL be run only by the owner, and no hook, test or agent SHALL start it.

### Requirement 16: Documents

**User Story:** As the owner, I want the documents this spec changes updated with the code, so that no steering file contradicts the stage.

#### Acceptance Criteria

1. THE `.kiro/steering/structure.md` active-spec list SHALL include `literature-agent`, and its `src/agents/` row SHALL name `src/agents/literature/`.
2. THE `.kiro/steering/supabase-database.md` SHALL describe each schema change of this spec in the same task that adds it.
3. THE `.kiro/steering/strands-agents.md` SHALL describe the tool-using structured-output loop and its iteration limit as built.
4. THE `src/agents/README.md` SHALL describe the Literature_Tools, the Grounding_Check, the Research_Store and `npm run literature:live -- --confirm-billable`.
5. THE `app-config/README.md` SHALL describe each new key of this spec with its allowed values and no number.
6. THE implementation SHALL run no git command and SHALL list the files to commit at the end of each task.

### Requirement 17: Brief-settled theory choices and their question order (live-run fix A, B)
**User Story:** As a Creator, I want the committee to keep what I told the Interviewer, and to ask me first where the literature points away from it, so that no theory choice silently replaces my own decision.
**Evidence:** two live runs (Scientist and Business, brief "Sunday scaries (TEST ONLY)"). The Business run decided the time frame choice for a window other than the brief's "the last month"; the Scientist run decided a low-mood core against a brief definition centred on dread; the Business run spent both questions on `tc1` and `tc2` and left `tc5`, which departed from the brief, to the committee.
#### Acceptance Criteria
1. THE research turn SHALL mark each Theory_Choice with `brief_field`: the one Interview_Brief checklist field (`construct_definition`, `target_population`, `intended_dimensions`, `time_frame`, `context_of_use`) that the choice touches, or `null` when it touches none.
2. WHEN `brief_field` is set, THE research turn SHALL mark exactly one alternative with `follows_brief: true`, the alternative that agrees with what the brief says in that field, and every other alternative `false`. WHEN `brief_field` is `null`, every alternative SHALL have `follows_brief: false`.
3. A Theory_Choice with a `brief_field` and exactly one `follows_brief` alternative is *brief-settled*. A Theory_Choice settled by an earlier Creator answer of the same run is handled by Requirement 20, because that answer does not exist while the research turn runs.
4. THE draft schema SHALL reject, as a schema failure that the existing structured-output retry path handles, a `brief_field` that is not a checklist key, a choice with a `brief_field` and no or more than one `follows_brief` alternative, and a choice without a `brief_field` that has a `follows_brief` alternative.
5. A brief-settled choice *departs from the brief* WHEN another alternative has strictly more distinct supporting works (Requirement 18) than the alternative that follows the brief. THE comparison SHALL use no threshold.
6. WHEN the Stage_Attempt picks the next Theory_Question, THE Literature_Stage SHALL pick a choice that departs from the brief before any other choice; the other choices SHALL keep their draft order after them. THE number of Theory_Questions SHALL stay within `literature.max_theory_questions`.
7. WHILE the Creator_Role is `business`, THE Literature_Stage SHALL still ask only the choices whose Key_Decision_Check is `true`; criterion 17.6 only orders them.
8. WHILE the Creator_Role is `scientist`, THE Literature_Stage SHALL otherwise behave as in Requirement 10.
9. A draft stored before the marks existed has no `brief_field`; THE Literature_Stage SHALL treat none of its choices as brief-settled.
10. FOR ALL lists of Theory_Choices with any marks, bounds and Key_Decision_Check answers, every departing choice that the role may ask SHALL be asked before any other choice, and the number of questions SHALL stay within the bound (property).

### Requirement 18: One Work_Key per publication (live-run fix E)
**User Story:** As the owner, I want one publication to be one Work in the report, so that two tool results for the same paper never count as two citations.
**Evidence:** Business run: `w-1` and `w-42` shared one DOI and one alternative cited both. Scientist run: `w-1` and `w-13` were one DOI returned by two tools.
#### Acceptance Criteria
1. Two Works whose Normalized_DOIs are equal (case-insensitive, without a resolver prefix, from the stored `doi` or the normalized raw tool value) SHALL be one publication. THE canonical Work_Key of a publication SHALL be the first Work_Key of it in Research_Record order.
2. BEFORE the report is written, THE Literature_Stage SHALL rewrite every Citation and every existing-scale `work_key` of the draft to its canonical Work_Key and SHALL drop a Citation that the rewrite repeats. THE rewrite runs when the research turn returns its draft (before it is stored) and again when a stored draft is loaded, so that an older stored draft is merged too.
3. THE Grounding_Check SHALL count distinct publications (the minimum of Requirement 4.5 and 4.7 counts distinct works), using the same DOI rule, including a DOI that exists only in the raw tool value.
4. WHEN a Crossref lookup returns a Normalized_DOI that the Research_Record already holds, THE recorder SHALL reuse the existing Work_Key for that Work and SHALL NOT create a second key. The first Work stays the stored Work of that key; the Crossref Work stays in its Tool_Call_Record entry so that DOI_Status (Requirement 6) is unchanged.
5. A Work without a DOI SHALL be its own publication.
6. FOR ALL sets of Works and drafts, after the rewrite no two Work_Keys in the draft share a Normalized_DOI, every Citation still names a Work_Key of the Research_Record, and the distinct-citation count equals the number of canonical keys cited (property).

### Requirement 19: The committee never departs from a brief-settled point (live-run fix C)
**User Story:** As a Creator, I want an unasked brief-settled choice to follow my brief, with the tension from the literature still visible, so that the committee cannot overrule me and the report stays honest.
#### Acceptance Criteria
1. WHEN a brief-settled Theory_Choice is not asked (the question bound is reached, or the Creator_Role `business` has no Key_Decision for it), THE Literature_Stage SHALL resolve it in code to the alternative that follows the brief. No model call SHALL take part in that decision.
2. THE rationale SHALL state that the choice follows the interview brief, SHALL name the `brief_field`, and SHALL name by Work_Key the works that pointed to other alternatives (those cited by another alternative and not by the brief-following one), or SHALL state that no cited work points to another alternative.
3. THE Decision_Writer SHALL write one `agent_decisions` row for that decision with `details` holding the Theory_Choice id, the alternative index, `decided_by: "code"`, `rule: "follows_brief"`, the `brief_field` and the stage result id. THE row carries no model id, vendor, temperature or prompt version, because no model took part.
4. THE resolution of that choice in the Literature_Report SHALL keep `by: "committee"`, with the optional fields `followedBrief: true` and `rationale`. THE theory choice SHALL also carry the optional `briefField` and `briefAlternativeIndex`.
5. A retry that finds the stored decision SHALL write no second row and SHALL build the same report.
6. FOR ALL Theory_Choices with a brief mark and any works, the alternative that code decides for an unasked brief-settled choice SHALL equal the alternative marked `follows_brief`, whatever the works favour (property).

### Requirement 20: The committee sees the brief and the Creator's answers; options carry labels (live-run fix D, G)
**User Story:** As a Creator, I want the committee to decide the open points in line with the brief and with what I already answered, so that it does not contradict me.
**Evidence:** Business run: the committee decided `tc3` "prospective only" with a rationale that cited the original brief definition and ignored the Creator's answer to `tc1`; its `tc5` rationale mixed up 0-based indices.
#### Acceptance Criteria
1. THE Committee_Decision call for a choice the brief leaves open SHALL receive, as data blocks, the Theory_Choice (`theory_choice`), the Interview_Brief checklist (`interview_brief`) and the Creator's Theory_Question answers of this run so far (`creator_answers`, possibly empty), each answer with the choice id, the point, the `brief_field`, the chosen label and the chosen alternative text.
2. THE committee decision prompt SHALL state that the decision must be consistent with the brief and with every earlier Creator answer, and that works pointing elsewhere are named in the reason without changing the decision.
3. THE Committee_Decision call SHALL show the options as labels `A`, `B`, ... and SHALL name the chosen option by label. THE core SHALL map the label back to `alternativeIndex`. THE decision schema SHALL accept only a label of one of the choice's options. THE call SHALL show no 0-based index.
4. THE Prompt_Templates changed by this requirement and by Requirements 17 and 21 SHALL get a new version in the template header and in `prompt_versions`; a Fragment_Template SHALL keep the version of its parent.

### Requirement 21: Existing-scale names stay clean (live-run fix F)
**User Story:** As the owner, I want the catalog to hold the published scale name only, so that no assessment text leaks into a catalog row.
**Evidence:** Business run: `es1` was named "Work-Related Rumination Questionnaire (...); related but not specific to the weekend-to-workweek transition" and `es3` "Self-report instrument for work prospection (...), described in a doctoral thesis". Both strings reached the catalog through `upsert_external_scale`.
#### Acceptance Criteria
1. `existing_scales[].name` and the catalog row `name` SHALL hold only the published name of the instrument as the source gives it. `construct_measured` and the catalog `construct_name` SHALL describe the construct as the source names it.
2. THE committee's assessment of a scale (an adjacent construct, a thesis only, no peer-reviewed validation) SHALL go in the new optional `note` field of the existing-scale entry, in the draft and in the Literature_Report, and never in a name field.
3. IF the source names no instrument, THEN THE research prompt SHALL tell the model to create no existing-scale entry, so that no catalog row exists for it. Code cannot tell a scale name from commentary, so this rule is enforced by the prompt and the field split, not by a name filter.
4. THE Catalog_Writer SHALL receive `name` and `constructName` from the entry fields only; `note` SHALL NOT enter the catalog.
5. THE Scale_Match_Decision input MAY show the `note`; it SHALL NOT be written to the catalog.

### Requirement 22: The framework follows the theory resolutions (live-run fix H)
**User Story:** As a Creator, I want the framework in the report to match what I decided in the Theory_Questions, so that the item writer builds the scale I chose and not the one in the brief I changed.
**Evidence:** Live Business run 37489225-b7ec-4906-9c4a-d20a60305135. The Creator answered `tc2` (`brief_field` `intended_dimensions`) with the alternative "several facets", which changes the brief's "one dimension". The report still held one dimension, `d1`, named "Anticipatory dread about the coming work week (single dimension, as the brief specifies)", and its definition said the indicators are content domains, not subscales. The framework is written in the research turn, before any Theory_Question, and nothing revised it afterwards. The item writer reads `framework.dimensions` and their indicators, so it would have built one dimension against the Creator's answer.
#### Acceptance Criteria
1. AFTER every Theory_Choice of the run is resolved and BEFORE the Literature_Report is written, THE Literature_Stage SHALL run one Framework_Revision call WHEN at least one resolution picked an alternative other than the one marked `follows_brief`, or resolved a choice that has no `brief_field`. Otherwise it SHALL skip the call and make no model call. A choice of a draft stored before the marks existed has no `brief_field` and therefore counts as a choice without one.
2. THE Framework_Revision call SHALL receive as data blocks: the draft framework (definition, dimensions, indicators) and the orbiting constructs; every Theory_Choice with its resolution (who decided, the chosen alternative text and its Work_Keys, and for a choice with a `brief_field` whether the resolution kept or changed the brief); the Interview_Brief; and the Works of the Research_Record that it may cite, with the ids of the searches that returned no Works.
3. THE call SHALL return a revised framework and revised orbiting constructs in the schema of the research turn for those parts. IT MAY restructure dimensions and indicators and reword definitions so that they follow the resolutions. IT SHALL keep every statement that no resolution touches.
4. THE revised framework SHALL stay as strictly grounded as the research turn: every statement cites only Work_Keys of the Research_Record, with the same citation minimum (Requirement 4.5), the same model-knowledge rules and the same Grounding_Check. THE call SHALL have no tools and SHALL make no search.
5. A revision that fails the Grounding_Check or the schema SHALL take the existing structured-output retry path. IF it still fails, THEN THE Literature_Stage SHALL fail through the existing failure path of a structured call. It SHALL NOT write the unrevised framework in its place.
6. THE Literature_Stage SHALL store the revised framework in the Research_Store. A retry that finds a stored revision SHALL use it and SHALL make no second Framework_Revision call. THE revised framework SHALL receive code-assigned ids (`d1`, `d1.i1`, ...) as the research turn's draft does, and its citations SHALL name canonical Work_Keys (Requirement 18).
7. THE Framework_Revision call SHALL write one Trace_Record per call with its own Prompt_Stage `literature_framework_revision`, its own template file at version `0.1.0` and its own entry in `prompt_versions`. IT SHALL reuse `stages.literature` of `model-config.yaml` and `literature.min_citations_per_decision`, `literature.*` and `structured_output_attempts` as they are.
8. THE Literature_Report SHALL keep its schema. WHEN the revision ran, `framework.revisedAfterTheory` SHALL be `true`; otherwise the field SHALL be absent. `resolution.by` SHALL stay exactly `creator` or `committee`.
9. FOR ALL lists of Theory_Choices with any marks and any resolutions, the Framework_Revision runs exactly when a resolution differs from the brief-following alternative or a resolved choice has no `brief_field` (property).

### Constraints of Requirements 17 to 22
- `resolution.by` stays exactly `creator` or `committee`; the item-pool and report-and-review specs read it.
- New report fields are optional only. The list is in design.md "Live-run fixes" and "Framework revision after theory".
- No value of `app-config/psychometric-procedure.yaml` changes and no new owner key is needed.
- Tests use fakes only; property tests use fast-check with `numRuns >= 100` and a fixed `TEST ONLY` seed.

## Owner decisions

### Decided with the request (not reopened)

| Id | Decision |
| --- | --- |
| D-L1 | Tools: OpenAlex (search works; title, abstract, year, DOI, authors), Crossref (verify a DOI, read its metadata), Semantic Scholar (search, paper details). Plain HTTP clients as runtime tools with timeouts. Semantic Scholar without a key; optional `SEMANTIC_SCHOLAR_API_KEY` used when set. Optional `LITERATURE_CONTACT_EMAIL` sent as polite-pool contact to OpenAlex and Crossref when set, nothing sent when unset. Each API's rate limits respected. Refined by OD-L13: the Contact_Email goes to Crossref only, and an optional `OPENALEX_API_KEY` is sent to OpenAlex when set. |
| D-L2 | Model: `stages.literature` uses the same vendor and model as the interviewer; the owner fills `model-config.yaml`. |
| D-L3 | Loop: a Strands agent loop with those tools, bounded by `literature.max_iterations`; at the bound without a complete report the stage fails non-retryably, like the interviewer's bound failure. |
| D-L4 | Grounding: every citation refers to a work a tool returned in this run, checked in code; an unreturned citation fails validation. Model-knowledge statements only when literature is unavailable, flagged. `literature.min_citations_per_decision` is the minimum for the definition and for each dimension. |
| D-L5 | Output persisted in `stage_results.metrics.output`: construct framework, existing scales (citation, DOI verified through Crossref or marked unverified, license status), orbiting constructs with definitions, all cited. |
| D-L6 | Existing scales: the Creator can use an existing scale, which ends the run early with code `existing_scale` and copy key `pipeline_run.early_end_existing_scale`, or build a new scale. All question and option texts are Owner_Wording_Keys or Drafted_Chrome_Keys for owner approval. Refined by OD-L1 and OD-L6: because every license is `unknown`, there is no separate open-license question; any suggestion to contact the author or publisher lives in the owner's question text; the "build a new scale" option is no longer de-emphasised. Refined by OD-L14 and OD-L15: the option texts and the DOI and list-line chrome texts are approved. |
| D-L7 | License status default `unknown`; an article's license is never treated as the scale's license. Refined by OD-L1: nothing automated sets a license. |
| D-L8 | Catalog: scales found are added as external scales with no items, deduplicated by DOI, written through a service-role path. Items of existing scales are never stored or used verbatim. Refined by OD-L7 and OD-L12: only scales with a Crossref-verified DOI are added, as `draft`; no items are stored for any scale. |
| D-L9 | Theory choices: Scientist asked through `ask` when ambiguous; Business decided by the committee with rationale in `agent_decisions`, asked only key decisions in plain language; the number of such questions bounded by an owner key. |
| D-L10 | Tests: fakes only, no network or billable call in `npm test`; fixtures with obviously fake TEST ONLY identifiers; all test tasks required; one owner-only `literature:live --confirm-billable` script on a TEST ONLY Sunday scaries brief. |

### Owner decided after the first draft

| Id | Owner decided | Requirements |
| --- | --- | --- |
| OD-L1 | Nothing automated sets a license. Every scale stays `unknown` and is shown as `unknown`. No license-identifier map and no license-evidence field or column. A license a tool reports for a publication is never treated as the scale's license. | 7.1 to 7.6, 9.1 |
| OD-L2 | One Literature_Iteration is one model request of the Research_Loop (SDK limit `turns`). | 3.5, 3.15 |
| OD-L3 | A Model_Knowledge_Statement may stand only when every search for that point returned nothing (Empty_Search_Basis); otherwise the Grounding_Check fails. | 4.5, 4.7, 4.8, 4.12 |
| OD-L4 | When the Theory_Question_Bound is reached, each remaining Theory_Choice becomes a Committee_Decision for both roles, logged with rationale in `agent_decisions`. | 10.5, 10.6 |
| OD-L5 | A Business Key_Decision is decided by one closed-choice Key_Decision_Check per Theory_Choice against the owner's criterion text `literature.criteria.business_key_decision`. | 10.3, 10.8 |
| OD-L6 | One Existing_Scale_Gate per run listing all Matching_Scales, with exactly two options: use an existing scale (early end `existing_scale`, copy key `pipeline_run.early_end_existing_scale`) or build a new scale. An Uncertain Scale_Match_Decision is not a match. No separate open-license question, no "continue" or "stop" option, and no de-emphasis change to the Question_Panel. | 8.3 to 8.14 |
| OD-L7 | Auto-added external scales get `status` `draft`. Only scales with a Crossref-verified DOI are added to the catalog; scales without a verified DOI are listed in the Literature_Report only. | 9.1, 9.2 |
| OD-L8 | `stage_results` model columns stay null for the Literature_Stage, as for the Interviewer. | 12.6 |
| OD-L9 | The scale-match criterion is the owner's text in the Procedure_Config, `literature.criteria.measures_construct`. | 8.1, 8.2 |
| OD-L10 | New owner key `stages.literature_attempt_timeout_seconds` (`null`) in `app-config/pipeline-runtime.yaml`, used only by the Literature_Stage instead of the shared `stages.attempt_timeout_seconds`. | 3.13, 3.14, 14.3 |
| OD-L11 | Base-URL environment variables: `OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL`. | 2.4, 14.7 |
| OD-L12 | No items are stored for any scale in this spec. | 9.1, 9.7, 9.8 |
| OD-L13 | OpenAlex (design item N-1): the OpenAlex_Tool stops sending `LITERATURE_CONTACT_EMAIL`; the Contact_Email goes to Crossref only. A new optional `OPENALEX_API_KEY` is sent to OpenAlex as the OpenAlex API documents (the `api_key` query parameter or an `Authorization: Bearer` header, per [OpenAlex authentication](https://help.openalex.org/api/authentication/)) when set; nothing is sent when unset. The key is never logged and never appears in a Trace_Record, Tool_Call_Record or tool result, like `SEMANTIC_SCHOLAR_API_KEY`. OpenAlex moved to key-based metering on 2026-02-13, so without a key OpenAlex may limit or refuse calls; such responses are tool errors under the existing HTTP status handling (2.9, 2.14), with no new behavior. | 2.6, 2.14, 2.15, 2.19, 14.7, 15.4 |
| OD-L14 | Drafted_Chrome_Key `literature.doi_missing_label` (design item N-2) approved with the text `no DOI`; it fills the DOI of a Matching_Scale that has no DOI in `{scale_list}`. | 8.7, 14.5 |
| OD-L15 | Drafted_Chrome_Keys `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label` and `literature.scale_list_item_template` approved as drafted in design.md (texts in "Approved Drafted_Chrome_Keys"). | 8.4, 8.7, 14.5, 14.9 |
| OD-L16 | Design choice accepted: a Creator's theory answer is recorded as that Theory_Choice's resolution; the Construct_Framework text is not rewritten. | 10.9 |
| OD-L17 | Design choice accepted: a Work returned by two Literature_Tools (same Normalized_DOI) counts once toward the Citation_Minimum. | 4.5 |
| OD-L18 | Design choice accepted: any future seed of external scales stores DOIs as Normalized_DOIs, so that the uniqueness of SC-L2 holds for every writer. | 9.4, 9.5 |
| SC-L1 | Confirmed: a new Research_Store table, `service_role` writes, Creator read of own runs through RLS, cascade delete with the run. | 11.6 |
| SC-L2 | Confirmed: a partial unique index on the Normalized_DOI of external scales, with a service-role write path. | 9.4, 9.5 |
| SC-L3 | Confirmed: no new column; the existing `verification_note` holds the machine-generated DOI verification record. | 9.6 |
| SC-L4 | Confirmed: the config schema additions of Requirement 14. | 14.1 to 14.5 |

### Still open

| Id | Question | Requirements affected |
| --- | --- | --- |
| OD-8 (interviewer) | Crisis signs. This stage adds no crisis handling and does not depend on the answer. | — |

## Before a live run

### Remaining open owner decisions

Only interviewer OD-8 (crisis signs) is still open. No literature-stage requirement depends on it.

### Design decisions (left to the design, not owner decisions)

- SC-L2 write path: a `SECURITY DEFINER` RPC `upsert_external_scale` for `service_role` only, or a direct service-role insert with conflict handling.
- Requirement 3.2: extend the Structured_Call_Helper, or add a second named helper permitted by the agents source scan.
- The Normalized_DOI rule, the Work_Key format, the fixed format of the `verification_note` record, and how a Model_Knowledge_Statement names its Empty_Search_Basis in the schema. (The placeholders of `literature.scale_list_item_template` are fixed by the approved text, OD-L15.)
- Requirement 2.19: whether the OpenAlex_Key is sent as the `api_key` query parameter or as an `Authorization: Bearer` header.

### Null config keys to fill

| Key | File | State | Needed when |
| --- | --- | --- | --- |
| `stages.literature.vendor`, `.model`, `.temperature`, `.max_tokens`, `.timeout_seconds` | `model-config.yaml` | exist, `null`; owner fills with the interviewer's vendor and model (D-L2) | every Stage_Attempt |
| `literature.max_iterations` | `psychometric-procedure.yaml` | exists, `null` | every Stage_Attempt |
| `literature.min_citations_per_decision` | `psychometric-procedure.yaml` | exists, `null` | every Stage_Attempt |
| `literature.max_theory_questions` | `psychometric-procedure.yaml` | new, `null`; owner pastes after the schema change | a Theory_Choice exists |
| `literature.criteria.measures_construct` | `psychometric-procedure.yaml` | new, `null` owner text | an existing scale is found |
| `literature.criteria.business_key_decision` | `psychometric-procedure.yaml` | new, `null` owner text | Business run with a Theory_Choice |
| `stages.literature_attempt_timeout_seconds` | `pipeline-runtime.yaml` | new, `null` | every Stage_Attempt of the Literature_Stage |
| `literature_tools.openalex.timeout_seconds`, `.min_interval_seconds` | `pipeline-runtime.yaml` | new, `null` | every OpenAlex call |
| `literature_tools.crossref.timeout_seconds`, `.min_interval_seconds` | `pipeline-runtime.yaml` | new, `null` | every Crossref call |
| `literature_tools.semantic_scholar.timeout_seconds`, `.min_interval_seconds` | `pipeline-runtime.yaml` | new, `null` | every Semantic Scholar call |
| `literature_tools.max_results_per_search` | `pipeline-runtime.yaml` | new, `null` | every search call |
| `prompt_versions.<new literature Prompt_Stages>` | `model-config.yaml` | new; non-psychometric version strings the implementation adds | every Stage_Attempt |

### Environment variables

| Variable | Required | Sent to |
| --- | --- | --- |
| `OPENALEX_API_URL` | yes (OD-L11) | base URL of OpenAlex |
| `CROSSREF_API_URL` | yes (OD-L11) | base URL of Crossref |
| `SEMANTIC_SCHOLAR_API_URL` | yes (OD-L11) | base URL of Semantic Scholar |
| `OPENALEX_API_KEY` | optional (OD-L13) | OpenAlex only; without it OpenAlex may limit or refuse calls |
| `SEMANTIC_SCHOLAR_API_KEY` | optional (D-L1) | Semantic Scholar only |
| `LITERATURE_CONTACT_EMAIL` | optional (D-L1, OD-L13) | Crossref only |

### Owner_Wording_Keys (owner writes; `null` until then)

| Key | Placeholders | Shown when |
| --- | --- | --- |
| `pipeline_run.early_end_existing_scale` | none (exists, `null`) | the Creator chooses an existing scale |
| `pipeline_run.failed_literature_incomplete` | none | Literature_Bound_Failure |
| `literature.existing_scale_question` | `{scale_list}` | at least one Matching_Scale exists; the owner's text may suggest contacting the author or publisher |
| `literature.license_status.unknown` | none | each scale line of `{scale_list}` |
| `literature.doi_unverified_label` | none | a DOI_Status is `unverified` |

No wording key exists for the License_Status `open` or `closed`, because this spec never shows those values (OD-L1).

### Approved Drafted_Chrome_Keys (owner approved; the implementation writes these texts into `copy-text.yaml`)

| Key | Approved text | Shown when |
| --- | --- | --- |
| `literature.option_use_existing_scale` | `Use an existing scale` | first option of the Existing_Scale_Gate |
| `literature.option_build_new_scale` | `Build a new scale` | second option of the Existing_Scale_Gate |
| `literature.doi_verified_label` | `DOI found in Crossref` | a DOI_Status is `verified` |
| `literature.doi_missing_label` | `no DOI` | a Matching_Scale has no DOI |
| `literature.scale_list_item_template` | `{scale_name}: {citation}. DOI: {doi} ({doi_status}). License: {license_status}` | each line of `{scale_list}` |

No Drafted_Chrome_Key of this spec is still awaiting approval.

### Confirmed schema changes

| Id | Change | Why |
| --- | --- | --- |
| SC-L1 | A new Research_Store table holding the Research_Record of each run (Draft_Report, Works and Tool_Call_Records), `service_role` write only, Creator read of own runs through RLS, cascade delete with the Pipeline_Run. | Requirement 11: resume without a new Research_Loop; Tool_Call_Records for NFR-1. |
| SC-L2 | A partial unique index on the Normalized_DOI of external scales (`source_type = 'external'`, `doi` not null), with a service-role write path (RPC or direct insert, a design decision). | Requirement 9.4, 9.5: deduplication by DOI. |
| SC-L3 | No schema change: the existing `verification_note` column holds the machine-generated DOI verification record; `license_status` keeps its existing `unknown` value. | Requirement 9.6, 7.5. |
| SC-L4 | Config schema changes: `literature.max_theory_questions` and `literature.criteria.measures_construct` and `literature.criteria.business_key_decision` in the strict `literatureSchema`; `stages.literature_attempt_timeout_seconds` and a new `literature_tools` section in the runtime schema; the new copy keys of Requirement 14. The owner pastes the procedure keys by hand. | Requirement 14. |

The early-end code `existing_scale` and its copy-key mapping already exist; the Existing_Scale_Gate needs no Question_Panel change and no new column.
