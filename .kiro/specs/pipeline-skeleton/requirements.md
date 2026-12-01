# Requirements Document

## Owner decisions

The owner answered the open questions raised while drafting this spec. The requirements below state each decision directly; the OQ numbers are labels only.

- **OQ-1, slot name:** the simulation slot is named `simulation`. Slot names follow the sections of `app-config/psychometric-procedure.yaml` and the copy keys `stage_names.*`; each stage names the model key it uses (`simulation` uses `persona_simulator`, `structural_screening` uses no stage model key).
- **OQ-2, loop bounds:** a `loop_back` carries a Loop_Reason. A content_panel revision loop is bounded by `content_panel.max_revision_rounds`; a loop for too few items left in a dimension (FR-ITEM-9) is bounded by `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business` for the run's Creator_Role. Each bound has its own counter.
- **OQ-3, storage:** `request_text`, the Early_End_Outcome and the Failure_Reason are new columns on `pipeline_runs` (the Creator sees them). Worker identity, Heartbeat and Cancel_Request live in a new side table, Worker_State, with no grant to `authenticated` or `anon`, written by `service_role` only.
- **OQ-4, stage_results:** new columns `is_stub boolean not null default false` and `loop_round integer not null default 0` with a non-negative CHECK, plus a CHECK limiting `status` to the Stage_Attempt_Status values.
- **OQ-5, early end:** an Early_End finishes as `succeeded` with the Early_End_Outcome recorded. No new enum value.
- **OQ-6, answer path:** the `SECURITY DEFINER` RPC `answer_interrupt(p_interrupt_id, p_answer)` is the only answer path and moves the run to `queued` in the same transaction. A new migration revokes the direct UPDATE grant on `interrupts` from `authenticated` and drops the policy `interrupts_answer_own_run`.
- **OQ-7, answer validation:** `answer_interrupt` rejects an answer outside the interrupt's options (when options are set) and an answer on a run that is not `awaiting_input`, each with a copy-text message. The Worker validates the answer again on resume and fails the run with `unexpected_error` if it is invalid.
- **OQ-8, shutdown:** a clean SIGTERM or SIGINT abandon returns the run to `queued`; `running → queued` is allowed only for that case. An abandoned Stage_Attempt does not count toward `stages.max_attempts`. A crash is not an abandon: the run becomes a Stale_Run and ends `failed`.
- **OQ-9, config change on resume:** the run continues with the current values. The new hashes are appended to the Config_Snapshot with a timestamp; earlier entries are kept.
- **OQ-10, operational config file:** a new file `app-config/pipeline-runtime.yaml` with its own strict schema, read through the Config_Loader and included in the config hashes. The design and tasks create the file and keys.
- **OQ-11, request length:** new key `runs.max_request_chars` (positive integer, `null` until the owner sets it); longer Request_Text is refused with `pipeline_run.start_refused_too_long`.
- **OQ-12, stub question:** drafted text accepted: `pipeline_run.stub_question` "This is a placeholder question from a test stage. Continue the run?" and `pipeline_run.stub_question_option_continue` "Continue".
- **OQ-13, orchestration:** the design may replace the PRD §11 Graph decision if the smoke test shows the Graph does not fit. The design then states why, and the tasks update `.kiro/steering/tech.md` and `.kiro/steering/strands-agents.md`. The owner updates the PRD.

Kiro decisions accepted by the owner and kept in the requirements:

- A Stale_Run that carries a Cancel_Request ends `cancelled` (Requirement 5.8).
- A Stage_Attempt that ends `asked` is not a failed attempt (Requirement 6.9).
- Retries are counted per Loop_Round (Requirement 9.2, 9.3).
- The Creator sees only the config file name, without directory path (Requirement 9.6).
- The Worker refuses to start when the heartbeat interval is not below the heartbeat timeout (Requirement 5.9).
- Design review decisions accepted: start_run RPC with advisory lock; single RPCs for multi-row writes; transition cause setting; config values recorded on change; concurrency tests in the integration test.
- Stage display names: new copy section `stage_names` (eight Drafted_Chrome_Keys); `failed_attempts` and the Run_Read_Model use it; `labels.*` is not used for stage names.

## Introduction

The pipeline skeleton is the runnable backbone of the committee pipeline. It takes a pipeline run from start to finish through stub stages in the procedure order of PRD §6.1, so that each later agent spec replaces exactly one stub and the run-screen spec can show a real run. No stage calls a model in this spec.

The skeleton has these parts:

1. A server-side Start_Path that stores a queued run with the Creator's request text and role, refusing a start over the configured active-run limit or request length.
2. One ordered Stage_Order of eight Stage_Slots, defined in one place.
3. One Stub_Stage per slot that returns schema-valid `TEST ONLY` output and is recorded as a stub.
4. A Worker process, separate from Next.js, that claims queued runs atomically, writes a heartbeat, marks stale runs failed and shuts down cleanly on SIGTERM or SIGINT.
5. Mid-pipeline questions through the `interrupts` table, answered through the Answer_RPC `answer_interrupt`, with resume from the asking stage after the answer, also after a Worker restart.
6. Early_End of a run with a recorded outcome, bounded loops back to `item_writer` per Loop_Reason, stage retries, ConfigError handling and Creator cancel.
7. Traceability writes (NFR-1) to `pipeline_runs` and `stage_results`, and a Run_Read_Model the run screen will poll (NFR-4).
8. A new operational config file `app-config/pipeline-runtime.yaml`, all keys `null` until the owner sets them, and new copy-text keys for every user-visible message.

The requirements build on what exists today:

- `pipeline_runs` (including the existing columns `current_stage`, `resume_state` and `config_snapshot`), `stage_results`, `agent_decisions`, `dropped_items`, `interrupts`, `item_edits` in `supabase/migrations/20261130030918_create_pipeline_traceability.sql`; `agent_calls` in `20261130060937_create_agent_calls.sql`.
- Grants and RLS in `20261130031236_rls_and_privileges.sql`: `authenticated` has SELECT on own runs and their rows, and today UPDATE of `answer, answered_at` on unanswered interrupts of own runs (policy `interrupts_answer_own_run`). This spec replaces that UPDATE path with the Answer_RPC: a new migration revokes the UPDATE grant and drops the policy. Every other write is `service_role` only.
- The enum `public.pipeline_status` (`queued, running, awaiting_input, succeeded, failed, cancelled`) and `public.creator_role` (`scientist, business`) in `20261130030811_create_core_schema.sql`. This spec adds no enum value.
- The Config_Loader in `src/lib/config/` (`get`, `isSet`, `getConfigHashes`, `ConfigError` with `key`, `reason` and `file`), the Service_Role_Client factory `createServiceRoleClient` in `src/lib/supabase/service-role.ts` (usable from plain Node) and its `server-only` wrapper `src/lib/supabase/admin.ts` (Next.js only).
- The agent-foundation layer in `src/agents/` (Model_Factory, Decision_Helper, Trace_Record and sinks). This spec uses none of it at runtime, because no stage calls a model.
- The ui-shell Measure_Box and the Pipeline_Pending_Page at `/generate`. The run-screen spec owns the Generate wiring and the run page; this spec only provides the server-side functions they call.

Out of scope: any model call, any real agent, any UI page or component, the R service, creating or publishing a scale, writing a report, and setting any config value.

No requirement in this document sets a threshold, loop bound, interval, timeout, attempt count or limit. Every such value is an owner decision read through the Config_Loader.

## Glossary

- **Creator**: a signed-in user with the database role `authenticated`, owner of runs through `pipeline_runs.creator_id`.
- **Creator_Role**: the role chosen in the Measure_Box for one run, `scientist` or `business`, stored in `pipeline_runs.creator_role`.
- **Request_Text**: the text the Creator typed in the Measure_Box describing what to measure, stored in the new column `pipeline_runs.request_text`.
- **Pipeline_Run**: one row of `public.pipeline_runs` plus the rows that reference it.
- **Run_Status**: the `pipeline_status` value of a Pipeline_Run.
- **Active_Run**: a Pipeline_Run whose Run_Status is `queued`, `running` or `awaiting_input`.
- **Terminal_Status**: `succeeded`, `failed` or `cancelled`.
- **Run_State_Machine**: the set of allowed Run_Status transitions defined in Requirement 2.
- **Start_Path**: the server action that creates a Pipeline_Run for the signed-in Creator. It verifies the session, reads `runs.max_active_per_creator` and `runs.max_request_chars` through the Config_Loader, and calls the Start_RPC through the Service_Role_Client.
- **Start_RPC**: the `SECURITY DEFINER` function `public.start_run`, executable by `service_role` only. It receives the Creator's user id, the Request_Text, the Creator_Role and both limits as parameters, takes `pg_advisory_xact_lock` on the Creator's user id, counts the Creator's Active_Runs, inserts the Pipeline_Run and its Worker_State row, and returns the run id or a refusal code: `empty`, `invalid_role`, `too_long` or `active_limit`. The SQL holds no numeric limit.
- **Cancel_Path**: the server-side function through which a Creator cancels an own Active_Run.
- **Answer_RPC**: the `SECURITY DEFINER` function `public.answer_interrupt(p_interrupt_id, p_answer)`, the only path through which a Creator answers an interrupt.
- **Service_Role_Client**: a Supabase client running as `service_role`, built by `createServiceRoleClient` or through `src/lib/supabase/admin.ts`.
- **Session_Client**: a Supabase client running with the Creator's session as `authenticated`.
- **Worker_State**: a new side table with one row per Pipeline_Run that holds the claiming Worker's identity, the Heartbeat and the Cancel_Request. `authenticated` and `anon` have no grant on Worker_State; only `service_role` writes and reads it.
- **Stage_Slot**: one position in the Stage_Order, identified by its Stage_Name.
- **Stage_Name**: the identifier of a Stage_Slot: `interviewer`, `literature`, `item_writer`, `language_reviewer`, `content_panel`, `structural_screening`, `simulation`, `reporter`. Stage_Names follow the section names of `app-config/psychometric-procedure.yaml`; each has a display name under `stage_names.*` in `app-config/copy-text.yaml`.
- **Stage_Name_Key**: the Copy_Key `stage_names.<Stage_Name>` that holds the display name of one Stage_Slot.
- **Stage_Model_Key**: the key under `stages` in `app-config/model-config.yaml` that a Stage_Implementation names for its model calls. `simulation` names `persona_simulator`; `structural_screening` and `content_panel` name no Stage_Model_Key; every other Stage_Slot names the key equal to its Stage_Name.
- **Stage_Order**: the single ordered list of the eight Stage_Slots, in the order of the Stage_Name list above.
- **Stage_Registry**: the one module that defines the Stage_Order and maps each Stage_Slot to the Stage_Implementation that runs it.
- **Stage_Implementation**: the code run for a Stage_Slot. In this spec every Stage_Implementation is a Stub_Stage.
- **Stage_Input_Schema** / **Stage_Output_Schema**: the Zod schemas of the data a Stage_Implementation receives and returns.
- **Stub_Stage**: a Stage_Implementation that calls no model and returns fixed output labeled `TEST ONLY` that passes the Stage_Output_Schema.
- **Stage_Outcome**: what a Stage_Implementation returns: `completed` with output, `ask` with a Stage_Question, `end_early` with an Early_End_Outcome, or `loop_back` to `item_writer` with a Loop_Reason.
- **Stage_Attempt**: one execution of a Stage_Implementation for one Pipeline_Run, recorded as one `stage_results` row.
- **Stage_Attempt_Status**: the `stage_results.status` of a Stage_Attempt: `running`, `succeeded`, `failed`, `asked`, `ended_early`, `looped_back`, `abandoned` or `cancelled`. A new CHECK constraint limits `stage_results.status` to these values.
- **Stub_Flag**: the new column `stage_results.is_stub boolean not null default false`, `true` when a Stage_Attempt's output came from a Stub_Stage.
- **Stub_Run**: a Pipeline_Run with at least one Stage_Attempt whose Stub_Flag is `true`.
- **Stage_Question**: a question a stage asks the Creator: question text, the allowed answer options or free text, and the Creator_Role it is phrased for.
- **Early_End_Outcome**: the recorded reason a stage ended a run before `reporter`, with a machine-readable code, the Stage_Name that ended the run and the data it rests on, stored in a new column on `pipeline_runs`.
- **Loop_Reason**: the code a `loop_back` carries: `panel_revision` (a content_panel revision loop, FR-PANEL-7) or `too_few_items` (too few items left in a dimension after screening, FR-ITEM-9).
- **Loop_Bound**: the configured maximum number of loops for one Loop_Reason, read through the Config_Loader: `content_panel.max_revision_rounds` for `panel_revision`; `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business`, for the run's Creator_Role, for `too_few_items`.
- **Loop_Count**: the number of loops back to `item_writer` a Pipeline_Run has made for one Loop_Reason; each Loop_Reason has its own Loop_Count, compared with that reason's Loop_Bound.
- **Loop_Round**: the total number of loops back to `item_writer` a Pipeline_Run has made for any Loop_Reason; zero on the first pass. Stored on each Stage_Attempt in the new column `stage_results.loop_round integer not null default 0` with a non-negative CHECK.
- **Worker**: the long-running Node.js process, separate from Next.js, that executes Pipeline_Runs.
- **Claim**: the atomic change of one Pipeline_Run from `queued` to `running` by one Worker, recording that Worker's identity in Worker_State.
- **Heartbeat**: a timestamp in Worker_State that the claiming Worker writes for a `running` Pipeline_Run.
- **Stale_Run**: a `running` Pipeline_Run whose Heartbeat is older than `worker.heartbeat_timeout_seconds`.
- **Abandon**: the Worker's clean handling of SIGTERM or SIGINT in which the current Stage_Attempt is recorded `abandoned` and the Pipeline_Run returns to `queued`. A crash without that handling is not an Abandon.
- **Cancel_Request**: the recorded request of a Creator to cancel a `running` Pipeline_Run, stored in Worker_State and acted on by the Worker at the next Stage_Boundary.
- **Stage_Boundary**: the point after one Stage_Attempt has been recorded and before the next Stage_Attempt starts.
- **Resume_State**: the data needed to continue a Pipeline_Run from the asking stage after an answer, an Abandon or a Worker restart, stored in the existing column `pipeline_runs.resume_state`.
- **Retryable_Error**: any error thrown by a Stage_Implementation other than a ConfigError.
- **ConfigError**: the error class exported by `src/lib/config/errors.ts`, with a `key`, a `reason` and a `file`.
- **Config_Loader**: the module `src/lib/config/` and its public functions.
- **Runtime_Config_File**: the new config file `app-config/pipeline-runtime.yaml` that holds the operational values of Requirement 12.
- **Null_Value**: `null`, an absent key or `""` in a config file.
- **Config_Hash_Entry**: one entry in the Config_Snapshot holding a timestamp and the SHA-256 hash of every config file returned by `getConfigHashes` at that time.
- **Config_Snapshot**: the record in `pipeline_runs.config_snapshot` of the run's Config_Hash_Entries, in the order written (one at first Claim and one appended at each resume), and the config values used by the run.
- **Copy_Key**: a dotted key path in `app-config/copy-text.yaml`.
- **Drafted_Chrome_Key**: a new Copy_Key for neutral UI chrome whose text Kiro drafts for owner approval.
- **Owner_Wording_Key**: a new Copy_Key carrying honesty-bearing text; its value stays `null` until the owner writes it.
- **Run_Read_Model**: the server-side function that returns the status view of one own Pipeline_Run for the run screen.
- **Failure_Reason**: the recorded cause of a `failed` Pipeline_Run, stored in a new column on `pipeline_runs`: a code (`config_error`, `attempts_exhausted`, `stale_heartbeat`, `unexpected_error`, or a code the design adds), the Copy_Key shown to the Creator, the Stage_Name where it applies, and for a ConfigError the key and the config file name.
- **Stub_Run_Integration_Test**: the integration test of Requirement 16.9.

## Requirements

### Requirement 1: Starting a run

**User Story:** As a Creator, I want to start a run with my request text and role, so that the committee starts working on my scale.

#### Acceptance Criteria

1. WHEN a signed-in Creator calls the Start_Path with a Request_Text and a Creator_Role, THE Start_Path SHALL create one Pipeline_Run with Run_Status `queued`, `creator_id` equal to the Creator's user id, the given Creator_Role and the given Request_Text, and SHALL return the new run id.
2. THE Start_Path SHALL take the Creator's user id from the verified session and SHALL ignore any user id passed in the request.
3. IF the Request_Text is empty after trimming whitespace, THEN THE Start_Path SHALL refuse the start, create no row, and return the message of the Copy_Key `measure.validation_empty`.
4. IF the Creator_Role is not `scientist` or `business`, THEN THE Start_Path SHALL refuse the start, create no row, and return the message of the Copy_Key `measure.validation_empty`.
5. IF the caller has no valid Creator session, THEN THE Start_Path SHALL refuse the start and create no row.
6. IF the Creator already has as many Active_Runs as `runs.max_active_per_creator`, THEN THE Start_Path SHALL refuse the start, create no row, and return the message of the Drafted_Chrome_Key `pipeline_run.start_refused_active_limit` with `{limit}` filled in.
7. WHEN two starts by the same Creator run concurrently, THE Start_RPC SHALL serialize them through `pg_advisory_xact_lock` on the Creator's user id, and SHALL count Active_Runs and insert the new row while holding that lock, so that the number of the Creator's Active_Runs never exceeds `runs.max_active_per_creator`.
8. IF `runs.max_active_per_creator` is a Null_Value, THEN THE Start_Path SHALL refuse the start with the ConfigError raised by the Config_Loader, create no row, and return the message of the Copy_Key `errors.page_config` with the key filled in.
9. THE Start_Path SHALL store the Request_Text in the column `pipeline_runs.request_text`, added by a new migration that changes no existing column.
10. THE Start_Path SHALL run only in server code; THE Service_Role_Client SHALL be unreachable from client components.
11. THE Creator SHALL keep no direct INSERT privilege on `pipeline_runs`.
12. IF the Request_Text after trimming whitespace is longer than `runs.max_request_chars` characters, THEN THE Start_Path SHALL refuse the start, create no row, and return the message of the Drafted_Chrome_Key `pipeline_run.start_refused_too_long` with `{limit}` filled in.
13. IF `runs.max_request_chars` is a Null_Value, THEN THE Start_Path SHALL refuse the start with the ConfigError raised by the Config_Loader, create no row, and return the message of the Copy_Key `errors.page_config` with the key filled in.

### Requirement 2: Run state machine

**User Story:** As the owner, I want every run to move only through allowed status changes, so that no run is lost, stuck or reported in a state that does not exist.

#### Acceptance Criteria

1. THE Run_State_Machine SHALL allow exactly these Run_Status transitions: `queued → running` (Claim), `queued → cancelled`, `running → awaiting_input`, `running → succeeded`, `running → failed`, `running → cancelled`, `running → queued` (Abandon), `awaiting_input → queued` (answer stored by the Answer_RPC), `awaiting_input → cancelled`.
2. IF a write requests a Run_Status transition outside requirement 2.1, THEN THE writing component SHALL reject the write and leave the Pipeline_Run unchanged.
3. THE Run_State_Machine SHALL treat every Terminal_Status as final.
4. WHEN a Pipeline_Run changes Run_Status, THE writing component SHALL write `status` and `current_stage` in the same database write as the transition.
5. WHEN a Pipeline_Run is first claimed, THE Worker SHALL set `started_at`; WHEN a Pipeline_Run reaches a Terminal_Status, THE writing component SHALL set `finished_at`.
6. THE Run_State_Machine SHALL be defined as one pure function in code that every component writing a Run_Status calls.
7. IF a `running → queued` transition is requested while the transaction-local setting `pipeline.transition_cause` does not equal `abandon`, THEN THE writing component SHALL reject the transition; only the `abandon_run` RPC SHALL set that value.
8. IF an `awaiting_input → queued` transition is requested while the transaction-local setting `pipeline.transition_cause` does not equal `answer`, THEN THE writing component SHALL reject the transition; only the Answer_RPC SHALL set that value.

### Requirement 3: Stage order and registry

**User Story:** As an agent developer, I want one fixed stage order defined in one place, so that my agent spec replaces one stub without touching the orchestration.

#### Acceptance Criteria

1. THE Stage_Registry SHALL define the Stage_Order as the eight Stage_Slots `interviewer`, `literature`, `item_writer`, `language_reviewer`, `content_panel`, `structural_screening`, `simulation`, `reporter`, in this order.
2. THE Stage_Registry SHALL be the only place in code that lists the Stage_Order.
3. THE Stage_Registry SHALL name each Stage_Slot after its section in `app-config/psychometric-procedure.yaml` and its Stage_Name_Key under `stage_names` in `app-config/copy-text.yaml`, and SHALL record for each Stage_Slot the Stage_Model_Key its Stage_Implementation uses: `persona_simulator` for `simulation`, none for `structural_screening` and `content_panel`, and the key equal to the Stage_Name for every other Stage_Slot.
4. THE Stage_Registry SHALL map each Stage_Slot to exactly one Stage_Implementation with its Stage_Input_Schema and Stage_Output_Schema.
5. WHEN a Stage_Attempt returns `completed`, THE Worker SHALL start the next Stage_Slot in the Stage_Order with that output as input, except as Requirements 7 and 8 define.
6. WHEN the `reporter` Stage_Attempt returns `completed`, THE Worker SHALL set the Run_Status to `succeeded`.
7. THE Worker SHALL pass only the output parsed by the Stage_Output_Schema to the next stage, never raw model or tool content.
8. WHEN an agent spec replaces a Stub_Stage, THE replacement SHALL require a change only to that Stage_Slot's entry in the Stage_Registry and to that stage's own module and schemas.

### Requirement 4: Stub stages

**User Story:** As the owner, I want every stage slot to run a stub that is clearly marked as a stub, so that a demonstration run never produces anything that looks like a real scale.

#### Acceptance Criteria

1. THE Stage_Registry SHALL map every Stage_Slot to a Stub_Stage in this spec.
2. WHEN a Stub_Stage runs, THE Stub_Stage SHALL return output that passes its Stage_Output_Schema and the next Stage_Slot's Stage_Input_Schema.
3. THE Stub_Stage output SHALL carry the label `TEST ONLY` on every fixture value it contains.
4. THE Stub_Stage modules SHALL import neither the Model_Factory, the Decision_Helper, the Structured_Call_Helper, the R service client nor any provider SDK subpath.
5. WHEN a Stub_Stage Stage_Attempt is recorded, THE Worker SHALL set the Stub_Flag `stage_results.is_stub` to `true` on its `stage_results` row.
6. WHILE a Pipeline_Run is a Stub_Run, THE Worker SHALL create no `scales` row, set no `pipeline_runs.scale_id`, write no `validity_tier`, create no `share_links` row and write no report.
7. THE Stub_Stages SHALL write no `dropped_items` row and no `agent_calls` row.
8. THE `interviewer` Stub_Stage SHALL ask exactly one Stage_Question on its first Stage_Attempt of a Pipeline_Run, with the text of the Copy_Key `pipeline_run.stub_question` and the single option `pipeline_run.stub_question_option_continue`, and SHALL return `completed` after that question is answered.
9. WHERE a test configures a Stub_Stage variant, THE Stub_Stage variant SHALL be able to return `end_early` or `loop_back` with a Loop_Reason, and THE variant SHALL be reachable only from test code.

### Requirement 5: Worker process, claim and heartbeat

**User Story:** As the owner, I want a separate background worker that runs pipeline runs safely, so that the web app stays responsive and no run is executed twice (NFR-4).

#### Acceptance Criteria

1. THE Worker SHALL be a Node.js process separate from the Next.js server, started with one npm script declared in `package.json`.
2. THE Worker SHALL connect to Supabase through the Service_Role_Client built by `createServiceRoleClient`, reading `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the environment.
3. IF a required environment variable is missing at Worker start, THEN THE Worker SHALL exit with a non-zero code and a message naming the variable.
4. WHILE the Worker has no Pipeline_Run in progress, THE Worker SHALL look for a claimable Pipeline_Run once per `worker.poll_interval_seconds`.
5. WHEN the Worker claims a Pipeline_Run, THE Claim SHALL change Run_Status from `queued` to `running` and record the Worker's identity in Worker_State in one atomic database operation.
6. WHEN two Workers try to claim the same Pipeline_Run, THE database SHALL let exactly one Claim succeed.
7. WHILE the Worker holds a `running` Pipeline_Run, THE Worker SHALL write the Heartbeat to Worker_State once per `worker.heartbeat_interval_seconds`, including while a Stage_Attempt is in progress.
8. WHEN the Worker looks for a claimable Pipeline_Run, THE Worker SHALL first mark every Stale_Run `failed` with the Failure_Reason `stale_heartbeat`, and `cancelled` instead where the Stale_Run carries a Cancel_Request.
9. IF `worker.heartbeat_interval_seconds` is not smaller than `worker.heartbeat_timeout_seconds`, THEN THE Worker SHALL exit at start with a ConfigError naming both keys.
10. WHEN the Worker receives SIGTERM or SIGINT, THE Worker SHALL stop claiming, and SHALL either finish the current Stage_Attempt within `worker.shutdown_grace_seconds` or perform an Abandon, then exit.
11. WHEN the Worker performs an Abandon, THE Worker SHALL call the single RPC `abandon_run`, which SHALL record the current Stage_Attempt as `abandoned`, store the Resume_State, set the Pipeline_Run to `queued` with `current_stage` set to the abandoned Stage_Name, and clear the Worker identity in Worker_State, in one transaction.
12. WHEN a Worker claims a Pipeline_Run returned to `queued` by an Abandon, THE Worker SHALL run the abandoned Stage_Slot again from the Resume_State and SHALL rerun no earlier Stage_Slot.
13. IF any error escapes a Stage_Implementation or the Worker's own code while a Pipeline_Run is `running`, THEN THE Worker SHALL set that Pipeline_Run to `failed` with the Failure_Reason `unexpected_error` before handling the next run.
14. IF a Worker stops without an Abandon while holding a `running` Pipeline_Run, THEN THE Pipeline_Run SHALL stay `running` until a Worker marks it as a Stale_Run according to requirement 5.8.
15. THE Worker SHALL write every Run_Status change through the Run_State_Machine of Requirement 2.
16. WHEN a worker-side RPC that changes a `running` Pipeline_Run is called with a worker id that no longer matches the Worker identity in Worker_State, THE RPC SHALL change nothing and report a lost run, and THE Worker SHALL stop work on that Pipeline_Run and write nothing further for it.

### Requirement 6: Mid-pipeline questions and resume

**User Story:** As a Creator, I want the committee to ask me a question and continue when I answer, so that key decisions stay with me (FR-ASK-1, FR-ASK-2, FR-INT).

#### Acceptance Criteria

1. WHEN a Stage_Attempt returns `ask`, THE Worker SHALL insert one `interrupts` row with the run id, the Stage_Name, the run's Creator_Role as `target_role`, the question text and the options.
2. WHEN a Stage_Attempt returns `ask`, THE Worker SHALL record the Stage_Attempt as `asked`, store the Resume_State, set the Run_Status to `awaiting_input` with `current_stage` set to the asking Stage_Name, and free itself for other runs.
3. THE Worker SHALL write through the single RPC `open_interrupt`, which SHALL end the asked Stage_Attempt, insert the `interrupts` row, write the Resume_State, set the Run_Status to `awaiting_input` and clear the Worker identity in one transaction, so that no `awaiting_input` run exists without its open question.
4. WHEN a Creator calls the Answer_RPC for an unanswered interrupt of an own `awaiting_input` Pipeline_Run with a valid answer, THE Answer_RPC SHALL store `answer` and `answered_at` on the interrupt and set the Run_Status to `queued` in one transaction.
5. WHEN a Worker claims an answered Pipeline_Run, THE Worker SHALL run the asking Stage_Slot again with the Resume_State and the answer, and SHALL rerun no earlier Stage_Slot.
6. WHEN the Worker that wrote the question has stopped or restarted before the answer, THE resume of requirement 6.5 SHALL work in any Worker.
7. THE Stage_Question text and option labels SHALL come from `app-config/copy-text.yaml` or from `src/agents/prompts/`, phrased for the run's Creator_Role.
8. THE Worker SHALL support more than one question within one Stage_Slot, so that the interviewer's multi-turn interview fits the same mechanism.
9. A Stage_Attempt that ends `asked` SHALL count as no failed attempt toward `stages.max_attempts`.
10. WHEN a Worker resumes an answered Pipeline_Run, THE Worker SHALL validate the answer against the interrupt's options again, and IF the answer is invalid, THEN THE Worker SHALL set the Pipeline_Run to `failed` with the Failure_Reason `unexpected_error` and pass no answer to the stage.
11. IF the interrupt's `options` are set and the answer passed to the Answer_RPC is not one of them, THEN THE Answer_RPC SHALL store nothing, leave the Pipeline_Run unchanged, and return the Drafted_Chrome_Key `pipeline_run.answer_refused_invalid_option`.
12. IF the Pipeline_Run of the interrupt is not `awaiting_input`, or the interrupt is already answered, THEN THE Answer_RPC SHALL store nothing, leave the Pipeline_Run unchanged, and return the Drafted_Chrome_Key `pipeline_run.answer_refused_not_awaiting`.
13. IF the interrupt id is unknown or belongs to a Pipeline_Run of another Creator, THEN THE Answer_RPC SHALL store nothing and return the same result as requirement 6.12.
14. THE Answer_RPC SHALL take the caller's user id from the verified session, SHALL be executable by `authenticated` only, and SHALL be refused for `anon`.
15. THE new migration SHALL revoke the UPDATE privilege on `interrupts` from `authenticated` and drop the policy `interrupts_answer_own_run`, so that the Answer_RPC is the only answer path for a Creator.

### Requirement 7: Early end of a run

**User Story:** As a Creator, I want the committee to stop when there is no need to build a new scale, so that I can use an existing open-license scale instead (FR-LIT-5).

#### Acceptance Criteria

1. WHEN a Stage_Attempt returns `end_early` with an Early_End_Outcome, THE Worker SHALL record the Stage_Attempt as `ended_early`, write the Early_End_Outcome to its column on `pipeline_runs`, and set the Run_Status to `succeeded`.
2. WHEN a Pipeline_Run ends early, THE Worker SHALL start no later Stage_Slot.
3. THE Early_End_Outcome SHALL carry a code and the Stage_Name that ended the run.
4. THE Worker SHALL write through the single RPC `finish_run`, which SHALL end the last Stage_Attempt and write the terminal Run_Status with `finished_at` and the Early_End_Outcome (or, for a failed run, the Failure_Reason) in one transaction, so that a reader can tell an Early_End from a run that completed `reporter`.

### Requirement 8: Bounded loop back to item_writer

**User Story:** As the owner, I want rewrite loops to stop at the configured bound, so that cost stays bounded and the report shows how many rounds ran (FR-ITEM-9, FR-PANEL-7, NFR-5).

#### Acceptance Criteria

1. WHEN a Stage_Attempt of a Stage_Slot after `item_writer` returns `loop_back` with a Loop_Reason, THE Worker SHALL record the Stage_Attempt as `looped_back`, increase that Loop_Reason's Loop_Count and the Loop_Round by one, and run `item_writer` next.
2. THE Worker SHALL read the Loop_Bound through the Config_Loader `get` function and SHALL contain no numeric literal for it.
3. WHEN a `loop_back` carries the Loop_Reason `panel_revision`, THE Worker SHALL use `content_panel.max_revision_rounds` as its Loop_Bound.
4. WHEN a `loop_back` carries the Loop_Reason `too_few_items`, THE Worker SHALL use `rewrite.max_rounds_scientist` as its Loop_Bound for a Creator_Role `scientist` and `rewrite.max_rounds_business` for a Creator_Role `business`.
5. IF a `loop_back` would make its Loop_Reason's Loop_Count greater than that Loop_Bound, THEN THE Worker SHALL not loop and SHALL pass the `loop_back` result back to the stage as "bound reached", so that the stage records its decision or asks the Creator.
6. IF the Loop_Bound for a `loop_back`'s Loop_Reason is a Null_Value, THEN THE Worker SHALL fail the Pipeline_Run with the ConfigError, as in requirement 9.4.
7. THE Worker SHALL record the Loop_Round on every Stage_Attempt in `stage_results.loop_round`.
8. IF a Stage_Slot at or before `item_writer` returns `loop_back`, THEN THE Worker SHALL fail the Pipeline_Run with the Failure_Reason `unexpected_error`.
9. IF a `loop_back` carries no Loop_Reason, an unknown Loop_Reason, or the Loop_Reason `panel_revision` from a Stage_Slot other than `content_panel`, THEN THE Worker SHALL fail the Pipeline_Run with the Failure_Reason `unexpected_error`.
10. THE Worker SHALL keep each Loop_Reason's Loop_Count across Resume_State, so that an answer, an Abandon or a Worker restart does not reset the count.
11. WHEN the Worker records a Stage_Attempt as `looped_back`, THE Worker SHALL record its Loop_Reason in `stage_results.metrics` as `loop_reason`, and THE Run_Read_Model SHALL derive the Loop_Round and each Loop_Count from `stage_results` and SHALL not read `resume_state`.

### Requirement 9: Stage failures and ConfigError

**User Story:** As the owner, I want stage errors retried a bounded number of times and missing config to stop the run at once, so that runs neither hang nor run on values nobody decided.

#### Acceptance Criteria

1. WHEN a Stage_Implementation throws a Retryable_Error, THE Worker SHALL record the Stage_Attempt as `failed` with its error message in `stage_results.error_message` and its finish time.
2. WHEN a Stage_Attempt fails with a Retryable_Error and the number of failed Stage_Attempts of that Stage_Slot in the current Loop_Round is below `stages.max_attempts`, THE Worker SHALL start a new Stage_Attempt of the same Stage_Slot with `attempt` increased by one.
3. WHEN the number of failed Stage_Attempts of a Stage_Slot in the current Loop_Round reaches `stages.max_attempts`, THE Worker SHALL set the Pipeline_Run to `failed` with the Failure_Reason `attempts_exhausted` and the Stage_Name.
4. IF a Stage_Implementation or the Worker throws a ConfigError, THEN THE Worker SHALL record the Stage_Attempt as `failed`, make no retry, and set the Pipeline_Run to `failed` with the Failure_Reason `config_error`, the ConfigError `key` and the config file name.
5. THE Worker SHALL distinguish a ConfigError from a Retryable_Error by error class, never by message text.
6. THE Failure_Reason shown to the Creator SHALL contain the config file name without its directory path and SHALL contain no stack trace and no raw error message of a Retryable_Error.
7. IF `stages.max_attempts` is a Null_Value, THEN THE Worker SHALL fail the Pipeline_Run with the ConfigError, as in requirement 9.4.
8. THE Worker SHALL count only Stage_Attempts that ended `failed` toward `stages.max_attempts`; Stage_Attempts that ended `asked` or `abandoned` SHALL count as no failed attempt.

### Requirement 10: Cancel

**User Story:** As a Creator, I want to cancel my own run, so that I can stop a run I no longer need.

#### Acceptance Criteria

1. WHEN a Creator cancels an own `queued` or `awaiting_input` Pipeline_Run through the Cancel_Path, THE Cancel_Path SHALL set the Run_Status to `cancelled` and `finished_at` in one atomic write that fails if a Worker claimed the run in between.
2. WHEN a Creator cancels an own `running` Pipeline_Run through the Cancel_Path, THE Cancel_Path SHALL record a Cancel_Request in Worker_State.
3. WHEN the Worker reaches a Stage_Boundary of a Pipeline_Run that carries a Cancel_Request, THE Worker SHALL start no further Stage_Attempt and set the Run_Status to `cancelled`.
4. IF a Creator cancels a Pipeline_Run with a Terminal_Status, THEN THE Cancel_Path SHALL change nothing and return the message of the Drafted_Chrome_Key `pipeline_run.cancel_refused`.
5. IF a Creator cancels a Pipeline_Run the Creator does not own, THEN THE Cancel_Path SHALL change nothing and return the same result as for an unknown run id.
6. WHEN a cancel succeeds or is recorded, THE Cancel_Path SHALL return the message of the Drafted_Chrome_Key `pipeline_run.cancel_confirmed`.
7. THE Creator SHALL keep no direct UPDATE privilege on `pipeline_runs`.
8. WHEN a Pipeline_Run with a Cancel_Request is returned to `queued` by an Abandon, THE next Worker that claims it SHALL set the Run_Status to `cancelled` before starting any Stage_Attempt.

### Requirement 11: Traceability (NFR-1)

**User Story:** As the owner, I want every run, stage attempt, question and status change recorded, so that the report can explain what happened and with which config.

#### Acceptance Criteria

1. WHEN a Pipeline_Run is claimed for the first time, THE Worker SHALL write the first Config_Hash_Entry to the Config_Snapshot, with a timestamp and the SHA-256 hash of every config file returned by `getConfigHashes`, including the Runtime_Config_File.
2. WHEN a stage or the Worker reads a config value for a Pipeline_Run, THE Worker SHALL record the key, the file and the value used once in that run's Config_Snapshot, and SHALL append a new value entry for that key and file only when a later read returns a different value; THE Worker SHALL record no worker-level key read outside a Pipeline_Run on any run.
3. WHEN a Pipeline_Run is claimed again after an answer or an Abandon, THE Worker SHALL append a new Config_Hash_Entry to the Config_Snapshot, keep every earlier Config_Hash_Entry unchanged, and continue the run with the current config values.
4. WHEN a Stage_Attempt starts, THE Worker SHALL insert a `stage_results` row with the run id, Stage_Name, Stage_Attempt_Status `running`, `attempt`, `started_at`, the Loop_Round in `loop_round` and the Stub_Flag in `is_stub`.
5. WHEN a Stage_Attempt ends, THE Worker SHALL update its `stage_results` row with the final Stage_Attempt_Status and `finished_at`, and with `error_message` for a failed attempt.
6. THE Worker SHALL leave `model_id`, `model_version`, `temperature` and `sampling_params` of a Stub_Stage's `stage_results` row null, because no model was called.
7. THE Worker SHALL record every Stage_Question in `interrupts`; THE Answer_RPC SHALL store the Creator's answer in the same row's `answer` and `answered_at`.
8. THE Worker SHALL write every Run_Status change together with `current_stage`, `started_at` and `finished_at` as Requirement 2 defines.
9. THE Worker SHALL write the Failure_Reason or the Early_End_Outcome to its column on the Pipeline_Run before or in the same write as the Terminal_Status.
10. THE traceability writes of this spec SHALL use only the Service_Role_Client, except the Creator's interrupt answer through the Answer_RPC.
11. WHEN a Config_Hash_Entry differs from the previous Config_Hash_Entry of the same Pipeline_Run, THE Config_Snapshot SHALL let a reader identify each changed config file and the timestamp of the change.

### Requirement 12: Operational config

**User Story:** As the owner, I want every operational limit of the pipeline to be a config value I decide, so that no interval, timeout or limit is a number nobody chose.

#### Acceptance Criteria

1. THE Runtime_Config_File `app-config/pipeline-runtime.yaml` SHALL hold the following keys, each `null` until the owner sets it:
   - `worker.poll_interval_seconds` (positive number)
   - `worker.heartbeat_interval_seconds` (positive number)
   - `worker.heartbeat_timeout_seconds` (positive number)
   - `worker.shutdown_grace_seconds` (positive number)
   - `stages.max_attempts` (positive integer)
   - `stages.attempt_timeout_seconds` (positive number)
   - `runs.max_active_per_creator` (positive integer)
   - `runs.max_request_chars` (positive integer)
   - `graph.max_steps`, `graph.timeout_seconds`, `graph.node_timeout_seconds` (positive integer, positive number, positive number), only if the design adopts the Strands Graph.
2. THE Config_Loader SHALL read the Runtime_Config_File as a new config file id and validate it with its own strict schema that accepts a Null_Value for every key and rejects unknown keys.
3. THE `getConfigHashes` function SHALL include the SHA-256 hash of the Runtime_Config_File.
4. WHEN code reads a key of the Runtime_Config_File that holds a Null_Value, THE Config_Loader SHALL throw a ConfigError with reason `unset` naming the key and the file.
5. THE code of this spec SHALL read every value of requirement 12.1 through the Config_Loader `get` function, with no fallback, no default parameter and no numeric literal standing in for the value.
6. WHEN a Stage_Attempt runs longer than `stages.attempt_timeout_seconds`, THE Worker SHALL end the Stage_Attempt as `failed` with a Retryable_Error that names the Stage_Name and the key.
7. THE `app-config/README.md` SHALL list the Runtime_Config_File and its keys with their allowed ranges.
8. THE implementation SHALL write no value into `app-config/psychometric-procedure.yaml`.
9. THE design and tasks of this spec SHALL create the Runtime_Config_File and its schema; this requirements document sets no key value.

### Requirement 13: User-visible copy

**User Story:** As the owner, I want every message a Creator sees from the pipeline to come from copy-text, so that I review all wording in one place.

#### Acceptance Criteria

1. THE `app-config/copy-text.yaml` file SHALL gain a section `pipeline_run` with these Drafted_Chrome_Keys: `start_refused_active_limit` (placeholder `{limit}`), `start_refused_too_long` (placeholder `{limit}`), `start_error`, `cancel_confirmed`, `cancel_refused`, `answer_refused_invalid_option`, `answer_refused_not_awaiting`, `answer_error` (text "Your answer could not be saved. Please try again.", returned by the answer wrapper on an RPC or transport error), `failed_generic`, `failed_stale`, `failed_attempts` (placeholder `{stage}`), `failed_config` (placeholder `{key}`), `status_queued`, `status_running`, `status_awaiting_input`, `status_succeeded`, `status_failed`, `status_cancelled`.
2. THE `pipeline_run` section SHALL gain the Owner_Wording_Keys `stub_run_notice` and `early_end_existing_scale`, each `null` until the owner writes it.
3. THE `pipeline_run` section SHALL gain the owner-approved Drafted_Chrome_Keys `stub_question` with the text "This is a placeholder question from a test stage. Continue the run?" and `stub_question_option_continue` with the text "Continue".
4. THE Start_Path, the Cancel_Path, the Answer_RPC and the Run_Read_Model SHALL return Copy_Keys or text read through the copy helper, and SHALL contain no inline user-visible text.
5. THE copy schema in `src/lib/config/schemas/copy.ts` SHALL include every new key with its placeholders.
6. THE new copy texts SHALL contain no phrase on the forbidden list of `src/lib/config/__tests__/copy-text.test.ts`.
7. THE `app-config/copy-text.yaml` file SHALL gain a section `stage_names` with one Drafted_Chrome_Key per Stage_Slot and no placeholder: `stage_names.interviewer` "Interview", `stage_names.literature` "Literature research", `stage_names.item_writer` "Item writing", `stage_names.language_reviewer` "Language review", `stage_names.content_panel` "LLM content screening", `stage_names.structural_screening` "Structural semantic screening", `stage_names.simulation` "Technical rehearsal", `stage_names.reporter` "Report".
8. THE Run_Read_Model and the failure rendering SHALL fill the `{stage}` placeholder of `pipeline_run.failed_attempts` from the Stage_Name_Key of the failing Stage_Slot, and SHALL use neither the raw Stage_Name nor any `labels.*` key for it.
9. IF a `stage_names` key is a Null_Value or missing, THEN THE Config_Loader SHALL reject `copy-text.yaml` at load with a ConfigError naming that key (the eight keys are Drafted_Chrome_Keys, so the committed-config test catches it before deploy), and THE failure rendering SHALL use no fallback to the raw Stage_Name or any `labels.*` key.
10. THE `labels.*` keys of `app-config/copy-text.yaml` SHALL stay unchanged by this spec.

### Requirement 14: Run read model

**User Story:** As the run-screen developer, I want one server-side function that returns the state of a run, so that the run screen can poll it (NFR-4).

#### Acceptance Criteria

1. WHEN a Creator requests an own Pipeline_Run, THE Run_Read_Model SHALL return the Run_Status, `current_stage`, the Loop_Round, the Loop_Count of each Loop_Reason, the Stub_Run marker, and for each Stage_Slot in Stage_Order its latest Stage_Attempt_Status, `attempt` and Stub_Flag, or `not_started`.
2. WHILE the Pipeline_Run is `awaiting_input`, THE Run_Read_Model SHALL return the open question with its id, Stage_Name, question text and options.
3. WHEN the Pipeline_Run has a Terminal_Status, THE Run_Read_Model SHALL return the Early_End_Outcome or the Failure_Reason with its Copy_Key.
4. THE Run_Read_Model SHALL read through the Session_Client, so that RLS limits every read to the Creator's own runs.
5. IF the run id is unknown or belongs to another Creator, THEN THE Run_Read_Model SHALL return the same empty result for both cases.
6. THE Run_Read_Model SHALL return no `resume_state`, no Worker_State data and no `stage_results.error_message`.
7. THE Run_Read_Model SHALL be readable by no `anon` caller.
8. THE Run_Read_Model SHALL return, for each Stage_Slot in the per-stage status list, its Stage_Name_Key next to its Stage_Name, and for a Failure_Reason `attempts_exhausted` the Stage_Name_Key of the failing Stage_Slot, so that the run screen shows the same names as the failure text.

### Requirement 15: Design constraints recorded for the design phase

**User Story:** As the owner, I want known SDK and security constraints carried into the design, so that the design verifies them instead of assuming.

#### Acceptance Criteria

1. THE design document SHALL compare the Strands Graph and a plain orchestrator for the Stage_Order, covering the Graph's AND-join semantics, the loop-back patterns listed in `.kiro/steering/strands-agents.md`, and interrupt persistence across a Worker restart (SDK `SessionManager` or the project's own Resume_State).
2. THE design document SHALL verify the chosen orchestration with a small smoke test against the pinned SDK version (one forward path, one loop back, one interrupt resumed in a new process) before the tasks adopt it, and SHALL record the result.
3. THE design document SHALL confirm every SDK member it uses against the installed SDK `.d.ts` files.
4. THE design document SHALL state for the Start_Path and the Cancel_Path whether each is a `SECURITY DEFINER` RPC or a server action using the Service_Role_Client, and SHALL show that no client component imports either the Service_Role_Client or `src/lib/supabase/service-role.ts`.
5. THE design document SHALL place the Worker and the orchestration under `src/pipeline/` or state why another path is chosen.
6. WHERE the smoke test of requirement 15.2 shows that the Strands Graph does not fit, THE design document SHALL replace the PRD §11 Graph decision with a plain orchestrator and state why.
7. WHERE the design replaces the PRD §11 Graph decision, THE tasks SHALL update `.kiro/steering/tech.md` and `.kiro/steering/strands-agents.md` to match, and SHALL tell the owner to update the PRD; THE tasks SHALL edit no file under `notes/`.

### Requirement 16: Testing

**User Story:** As the owner, I want the state machine, the database changes and a full stub run tested, so that the backbone is trustworthy before agents are plugged in.

#### Acceptance Criteria

1. THE test suite SHALL include fast-check property tests, with a fixed documented seed, showing that the Run_State_Machine accepts exactly the transitions of requirement 2.1, keeps every Terminal_Status final, and accepts `running → queued` only with the cause Abandon.
2. THE test suite SHALL include a property test showing that for any sequence of Stage_Outcomes, the Stage_Slots run in Stage_Order, a later slot never runs before an earlier one in the same Loop_Round, and each Loop_Reason's Loop_Count never exceeds that reason's Loop_Bound, with `panel_revision` bounded by `content_panel.max_revision_rounds` and `too_few_items` by the `rewrite` key for the run's Creator_Role.
3. THE test suite SHALL include a property test showing that, for any interleaving of Claim attempts by several simulated Workers, every Pipeline_Run is claimed by at most one Worker at a time.
4. THE test suite SHALL include a property test showing that for any sequence of failed, `asked` and `abandoned` Stage_Attempts, only `failed` Stage_Attempts in the current Loop_Round count toward `stages.max_attempts`.
5. THE test suite SHALL include a pgTAP test, run with `supabase test db`, for every new migration, RPC, trigger, policy, column and CHECK, running each case as `anon`, Creator A, Creator B and `service_role`; THE pgTAP tests SHALL cover sequential behaviour, grants and the `pg_advisory_xact_lock` call in the Start_RPC, and SHALL assert that lock through `pg_locks` only where that assertion is reliable on the local stack.
6. THE pgTAP tests SHALL show that the Creator cannot insert or update `pipeline_runs` directly and that sequential Claims never return one Pipeline_Run twice; THE integration test against the local Supabase stack SHALL show with parallel requests that two concurrent Claims of one Pipeline_Run let exactly one succeed and that concurrent starts by one Creator never exceed `runs.max_active_per_creator`.
7. THE pgTAP tests SHALL show that the new columns `pipeline_runs.request_text`, the Early_End_Outcome and Failure_Reason columns, `stage_results.is_stub` and `stage_results.loop_round` exist with their defaults, that the CHECKs reject a negative `loop_round` and a `status` outside the Stage_Attempt_Status values, and that `authenticated` and `anon` can neither read nor write Worker_State.
8. THE pgTAP tests SHALL show that the Answer_RPC stores the answer and moves the run to `queued` for the owning Creator, rejects an answer from Creator B and from `anon`, rejects an answer on a run that is not `awaiting_input` and on an answered interrupt, rejects an answer outside set options, and that `authenticated` has no UPDATE privilege on `interrupts` and the policy `interrupts_answer_own_run` no longer exists.
9. THE Stub_Run_Integration_Test SHALL run against the local Supabase stack a full stub run from start through one Stage_Question and its answer through the Answer_RPC to `succeeded`, and SHALL assert the Run_Status sequence, one `stage_results` row per Stage_Attempt with `is_stub` `true`, one answered `interrupts` row, the Config_Hash_Entries of the Config_Snapshot, and that no `scales` row was created.
10. THE test suite SHALL include a test that resumes a Pipeline_Run in a new Worker instance after the answer and appends a Config_Hash_Entry, a test that a Stale_Run is marked `failed`, a test that a Stale_Run with a Cancel_Request is marked `cancelled`, and a test that an Abandon returns the run to `queued` and a new Worker resumes the abandoned Stage_Slot.
11. THE test suite SHALL include tests for a ConfigError failing the run without retry, a Retryable_Error retried up to `stages.max_attempts`, a cancel of each Active_Run status, an Early_End finishing `succeeded` with its Early_End_Outcome, and an invalid answer found on resume failing the run with `unexpected_error`.
12. THE test suite SHALL include a source-scan test showing that no module under the Stub_Stage and Worker paths imports the Model_Factory, the Decision_Helper, the Structured_Call_Helper or an SDK provider subpath.
13. THE tests SHALL label every config value they set as `TEST ONLY`, use temporary config directories, and modify no committed file in `app-config/`.
14. THE test suite SHALL include a test showing that the `stage_names` keys of `app-config/copy-text.yaml` equal the Stage_Order and that each resolves to text, and a test showing that a TEST ONLY temp copy file with a Null_Value or absent `stage_names` key is rejected with a ConfigError naming that key.
