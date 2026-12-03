# Requirements Document

> Note: the Stage_List / StageList parts of this spec are superseded by the visual-committee spec (CommitteeBench, FloorCard, MinutesList). `run_page.succeeded_body` will be removed by report-and-review task 9.5.

## Introduction

The run screen connects the ui-shell screens to the pipeline-skeleton backend. A Creator starts a Pipeline_Run from the Measure_Box on the Landing_Page, watches the run on its own page, answers the run's Stage_Questions and cancels the run. Every Stage_Implementation is still a Stub_Stage; this spec builds screens and wiring, not agents.

The spec reuses the server functions that exist today and adds no database table, no RPC, no column and no migration (Requirement 14). The Run_Read_Model gains one field, `requestText`, read from the existing `request_text` column (Requirement 14.6). It adds one config key (`ui.poll_interval_seconds`, `null`), new Drafted_Chrome_Keys (approved by the owner), and changes to the Landing_Page, the session proxy, the Dashboard and the `/generate` route.

Sources read: PRD §6.1, §7.1 (FR-ENTRY), §7.13 (FR-ASK), §9 and NFR-4; `.kiro/specs/pipeline-skeleton/` (requirements, design); `.kiro/specs/ui-shell/` (requirements, design); the code listed below.

### Existing facts this spec relies on (verified against the code)

- **Start_Path** `startRun(requestText, creatorRole)` in `src/app/actions/pipeline-run.ts` returns `{ status: "started", runId }` or `{ status: "refused", message }`. The message is already copy text: `measure.validation_empty` (refusal `empty` or `invalid_role`), `pipeline_run.start_refused_too_long` with `{limit}`, `pipeline_run.start_refused_active_limit` with `{limit}`, `errors.page_config` with `{key}` when a `runs.*` key is unset, and `pipeline_run.start_error` for no session or an RPC or transport error. It logs no Request_Text.
- **Cancel_Path** `cancelRun(runId)` returns `{ status: "cancelled", message }` (`pipeline_run.cancel_confirmed`, for `queued` and `awaiting_input` ended at once and for a Cancel_Request on `running`), `{ status: "refused", message }` (`pipeline_run.cancel_refused`) or `{ status: "not_found" }` for an unknown or foreign run.
- **Answer wrapper** `answerInterrupt(interruptId, answer)` returns `{ status: "answered" }` or `{ status: "refused", message }` with `pipeline_run.answer_refused_invalid_option`, `pipeline_run.answer_refused_not_awaiting` or `pipeline_run.answer_error`. The Answer_RPC compares the JSON answer with the elements of the interrupt's `options` array and rejects a null answer; it does not reject an empty string.
- **Run_Read_Model** `getRunView(runId)` in `src/pipeline/read-model.ts` (`server-only`) returns `null` for no session, an unknown id, an invalid uuid and another Creator's run. Otherwise it returns `status`, `currentStage`, `loopRound`, `loopCounts`, `isStubRun`, `stages` (all eight Stage_Slots in Stage_Order, each with `name`, `nameKey`, the latest attempt `status` or `not_started`, `attempt` and `isStub`), `openQuestion` (`id`, `stage`, `question`, `options: string[] | null`, only while `awaiting_input`) and `terminal` (`earlyEnd` as `{ code, stage, basis }`, `failure` as a `RunFailure`). It selects no `resume_state`, no Worker_State data and no `stage_results.error_message`. **The Run_Read_Model already exposes the Stub_Flag per Stage_Slot (`isStub`) and per run (`isStubRun`), so no field is added for Requirement 10.** Today it does not return the Request_Text or `created_at`; this spec adds `requestText` (Requirements 5.9 and 14.6) and leaves `created_at` out.
- **`renderFailureText(failure)`** fills `pipeline_run.failed_attempts` with the `stage_names.<stage>` text, fills `pipeline_run.failed_config` with the config key, and otherwise returns the text of the failure's `copyKey`. It does not render the config file name (`configFile`), which pipeline-skeleton Requirement 9.6 asks the page to show.
- **Copy keys that exist:** `pipeline_run.status_{queued,running,awaiting_input,succeeded,failed,cancelled}`, `pipeline_run.cancel_confirmed`, `pipeline_run.cancel_refused`, the answer refusals, `pipeline_run.failed_*`, `pipeline_run.stub_question` and `pipeline_run.stub_question_option_continue`, `pipeline_run.stub_run_notice` (`null`), `pipeline_run.early_end_existing_scale` (`null`), `stage_names.*` (eight keys), `errors.page_config`, `measure.*`, `pipeline_pending.body`, `dashboard.*`. No key exists for Stage_Attempt_Status labels, run page headings, answer form labels, cancel confirmation or a poll error.
- **`app-config/pipeline-runtime.yaml`** has the sections `worker`, `stages` and `runs`, every value `null`. Its schema `src/lib/config/schemas/runtime.ts` is a `z.strictObject` with no `ui` section, so the new key needs a schema change.
- **Landing_Page** (`src/app/page.tsx`): the `generate` server action reads only the role. Signed-in, it redirects to `/generate`; signed-out, it redirects to `/sign-up?role=<role>&next=/generate`. The topic typed in the Measure_Box is discarded. The Measure_Box (`src/components/organisms/MeasureBox.tsx`) is a Client_Component holding the text and role in React state; it checks for an empty text or missing role and shows `measure.validation_empty`.
- **References to `/generate`** (grep of `src/`, `app-config/`, `supabase/`, `.kiro/steering/`): `src/app/page.tsx` (`GENERATE_PATH`), `src/app/generate/page.tsx` and `src/app/generate/error.tsx`, `src/lib/supabase/proxy.ts` (`PROTECTED_PREFIXES`), `src/lib/supabase/proxy.test.ts`, `src/lib/auth/__tests__/auth-links.test.ts` (as a sample path), and `.kiro/steering/ui-components.md` (proxy paragraph and the list of segment `error.tsx` files). The approved ui-shell spec documents (Requirements 4.3 to 4.5) also name it.
- **Auth return path:** sign-in and sign-up redirect to the `next` query value when `resolveReturnPath` accepts it as a same-site relative path, otherwise to `/dashboard`.
- **Proxy:** `src/lib/supabase/proxy.ts` sends a signed-out request for `/dashboard/**` or `/generate/**` to `/sign-in?next=<path and query>`. `/runs` is not protected today.
- **Dashboard** (`src/app/dashboard/page.tsx`) lists the Creator's app-built scales through the Session_Client. `authenticated` has SELECT on `pipeline_runs` with the policy `pipeline_runs_select_own`, so the Creator's runs, including `request_text`, `status` and `created_at`, can be read without a new grant.

## Glossary

Terms reused unchanged from pipeline-skeleton: Creator, Creator_Role, Request_Text, Pipeline_Run, Run_Status, Active_Run, Terminal_Status, Start_Path, Cancel_Path, Cancel_Request, Answer_RPC, Session_Client, Service_Role_Client, Stage_Slot, Stage_Name, Stage_Name_Key, Stage_Order, Stub_Stage, Stub_Flag, Stub_Run, Stage_Attempt, Stage_Attempt_Status, Stage_Question, Early_End_Outcome, Failure_Reason, Run_Read_Model, ConfigError, Config_Loader, Runtime_Config_File, Null_Value, Copy_Key, Drafted_Chrome_Key, Owner_Wording_Key.

Terms reused unchanged from ui-shell: Web_App, Copy_Helper, Landing_Page, Measure_Box, Pipeline_Pending_Page (the `/generate` placeholder that Requirement 3 retires), Auth_Module, Dashboard, Component_Layer, Client_Component, Component_Gallery, Theme, UI_Steering_File.

New terms:

- **Run_Page**: the page at `/runs/[id]` that shows one own Pipeline_Run.
- **Run_Not_Found_View**: the single view the Run_Page shows when the Run_Read_Model returns `null`, with the text of the Drafted_Chrome_Key `run_page.not_found`.
- **Stage_List**: the part of the Run_Page that lists the eight Stage_Slots in Stage_Order.
- **Question_Panel**: the part of the Run_Page that shows the open Stage_Question and its answer form while the Run_Status is `awaiting_input`.
- **Option_Answer**: an answer chosen from the Stage_Question's options list; submitted as the chosen option string.
- **Free_Text_Answer**: an answer typed by the Creator when the Stage_Question's options are `null`; submitted as the typed string.
- **Cancel_Control**: the Run_Page control that cancels the run after a confirmation step.
- **Terminal_Panel**: the part of the Run_Page that shows the outcome of a run in a Terminal_Status.
- **Stub_Notice**: the text of the Owner_Wording_Key `pipeline_run.stub_run_notice` shown on the Run_Page of a Stub_Run.
- **Run_Poller**: the Client_Component on the Run_Page that requests a fresh view of the run at the Poll_Interval while the run is not in a Terminal_Status.
- **Poll_Interval**: the value of the new key `ui.poll_interval_seconds` in the Runtime_Config_File, read through the Config_Loader.
- **Poll_Error_Text**: the text of the Drafted_Chrome_Key `run_page.poll_error`, shown when one poll fails.
- **Pending_Request**: the Request_Text and Creator_Role a signed-out visitor entered in the Measure_Box before activating Generate, kept in the browser's sessionStorage for the visitor's return after sign-up or sign-in.
- **sessionStorage**: the browser's per-tab Web Storage area, cleared by the browser when the tab's session ends. The app signs a new user in directly after sign-up, so sign-up and sign-in return in the same tab.
- **Run_List**: the list of the Creator's own Pipeline_Runs on the Dashboard.
- **Early_End_Copy_Map**: the one mapping in code from an Early_End_Outcome `code` to the Copy_Key whose text the Terminal_Panel shows.
- **Displayed_Stage_Status**: the status the Stage_List shows for a Stage_Slot: one of the nine values of Requirement 5.5 or `answered` (Requirement 16.1). It is derived in the projection from the Stage_Attempt_Status and the Run_Status.

## Requirements

### Requirement 1: Start a run from the Measure_Box

**User Story:** As a signed-in Creator, I want Generate to start a run with what I typed and the role I chose, so that I see my run without retyping anything.

#### Acceptance Criteria

1. WHEN a signed-in Creator activates Generate with a non-empty text and a chosen role, THE Landing_Page SHALL call `startRun` with the typed text as the Request_Text and the chosen role as the Creator_Role.
2. WHEN `startRun` returns `status` `started`, THE Web_App SHALL send the Creator to `/runs/{runId}`.
3. WHEN `startRun` returns `status` `refused`, THE Measure_Box SHALL show the returned `message` next to the box and keep the typed text and the chosen role.
4. THE Measure_Box SHALL show the refusal message of `startRun` unchanged, so that the refusals `empty`, `invalid_role`, `too_long`, `active_limit`, an unset `runs.*` key (`errors.page_config`) and a start error each show the text the Start_Path chose.
5. WHILE a `startRun` call from the Measure_Box is in progress, THE Measure_Box SHALL keep Generate disabled.
6. IF Generate is activated with an empty or whitespace-only text or no role chosen, THEN THE Measure_Box SHALL show `measure.validation_empty`, call no server function and keep the typed text and the chosen role.
7. WHEN the Creator activates Generate again after a refusal, THE Measure_Box SHALL clear the previous refusal message before showing the result of the new call.
8. IF the Creator's session has ended by the time Generate is activated, THEN THE Web_App SHALL follow the signed-out path of Requirement 2 and SHALL NOT show `pipeline_run.start_error` for the missing session.

### Requirement 2: Signed-out Generate and return

**User Story:** As a visitor without a session, I want to sign up or sign in and come back to my typed text and role, so that I can start the run without losing what I wrote.

#### Acceptance Criteria

1. WHEN a signed-out visitor activates Generate with a non-empty text and a chosen role, THE Web_App SHALL keep the Pending_Request and send the visitor to the sign-up page with the chosen role preselected.
2. WHEN a visitor who left a Pending_Request completes sign-up or sign-in, THE Web_App SHALL send the visitor to the Landing_Page.
3. WHEN the Landing_Page is shown to a signed-in Creator and a Pending_Request is kept, THE Measure_Box SHALL fill the text input with the kept Request_Text and select the kept Creator_Role.
4. WHEN the Measure_Box is filled from a Pending_Request, THE Measure_Box SHALL show the text of the Drafted_Chrome_Key `measure.restored_notice` and start no run until the Creator activates Generate.
5. THE Web_App SHALL keep the Request_Text of a Pending_Request out of every URL, query string, redirect target and `Referer` value.
6. THE Web_App SHALL keep the Request_Text of a Pending_Request out of every server log line, proxy log line and database row until the Creator activates Generate while signed in.
7. WHEN `startRun` returns `status` `started`, THE Web_App SHALL delete the kept Pending_Request.
8. WHEN a visitor follows the link from the sign-up page to the sign-in page, THE Web_App SHALL keep the Pending_Request and the return target of criterion 2.
9. THE Web_App SHALL keep the Pending_Request only in the sessionStorage of the tab in which Generate was activated, and in no cookie, no localStorage entry, no server-side store and no URL.
10. THE Web_App SHALL carry the Creator_Role of a Pending_Request to the sign-up page only through the existing `role` query parameter, which holds no Request_Text.
11. WHEN the Creator signs out, THE Web_App SHALL delete the kept Pending_Request.
12. THE Web_App SHALL set no expiry time on the Pending_Request, so that only criterion 7, criterion 11 or the browser's end of the tab's session removes the Pending_Request.

### Requirement 3: Retire the Pipeline_Pending_Page

**User Story:** As the owner, I want the `/generate` placeholder gone now that Generate starts real runs, so that no screen tells Creators the committee is not connected.

#### Acceptance Criteria

1. THE Web_App SHALL replace `src/app/generate/page.tsx` with a route that redirects every request for `/generate` to the Landing_Page.
2. THE Web_App SHALL remove `src/app/generate/error.tsx`.
3. THE Web_App SHALL remove `/generate` from the protected prefixes in `src/lib/supabase/proxy.ts`, so that a signed-out request for `/generate` reaches the redirect of criterion 1 without a sign-in step.
4. THE Web_App SHALL remove `GENERATE_PATH` and every other reference to `/generate` from `src/app/page.tsx`.
5. THE Web_App SHALL update `src/lib/supabase/proxy.test.ts` and `src/lib/auth/__tests__/auth-links.test.ts` so that no test expects `/generate` to be a protected path or a return target, keeping every other assertion.
6. THE Web_App SHALL update `.kiro/steering/ui-components.md` so that its proxy paragraph and its list of segment `error.tsx` files match the new routes.
7. THE Web_App SHALL remove the `pipeline_pending` section from `app-config/copy-text.yaml`, from the copy schema in `src/lib/config/schemas/copy.ts`, and from the test data that lists it (`src/lib/config/__tests__/arbitraries.ts` and `src/lib/copy/__tests__/owner-texts.test.ts`) in the same change.
8. THE Web_App SHALL record in the task report that ui-shell Requirements 4.3, 4.4 and 4.5 are superseded by this spec, and SHALL change no file of `.kiro/specs/ui-shell/`.

### Requirement 4: Run page access

**User Story:** As a Creator, I want my run on its own page that only I can open, so that nobody else sees my request or my answers.

#### Acceptance Criteria

1. THE Run_Page SHALL read the run through `getRunView` with the `[id]` route segment.
2. IF `getRunView` returns `null`, THEN THE Run_Page SHALL show the Run_Not_Found_View, the same view for an unknown id, an id that is not a uuid and another Creator's run.
3. THE Web_App SHALL add `/runs` to the protected prefixes in `src/lib/supabase/proxy.ts`, so that a signed-out request for `/runs/**` goes to `/sign-in?next=<path and query>`.
4. THE Run_Page SHALL have its own segment `error.tsx` that passes `{ error, reset }` to `PageErrorView`, following the UI_Steering_File.
5. THE Run_Page SHALL show a link to `/dashboard` labeled by the Drafted_Chrome_Key `run_page.back_to_dashboard`.
6. IF `getRunView` throws, THEN THE Run_Page SHALL stop rendering and show the segment error view.

### Requirement 5: Run status and stage slots

**User Story:** As a Creator, I want to see where my run is and how each step went, so that I know what the committee is doing.

#### Acceptance Criteria

1. THE Run_Page SHALL show the Run_Status with the label of `pipeline_run.status_<Run_Status>`.
2. THE Stage_List SHALL show the eight Stage_Slots returned by the Run_Read_Model in Stage_Order.
3. THE Stage_List SHALL show each Stage_Slot's name from its Stage_Name_Key (`stage_names.<Stage_Name>`) and no raw Stage_Name.
4. THE Stage_List SHALL show each Stage_Slot's latest Stage_Attempt_Status, or `not_started`, with the label of the Drafted_Chrome_Key `run_page.attempt_status.<status>`.
5. FOR ALL nine values (`not_started` and the eight Stage_Attempt_Status values), THE Web_App SHALL define exactly one label key under `run_page.attempt_status`.
6. IF the Run_Read_Model returns a stage status with no label key under `run_page.attempt_status`, THEN THE Run_Page SHALL throw an error that names the status.
7. WHILE the Run_Status is `awaiting_input`, THE Run_Page SHALL show the Run_Status and the `asked` Stage_Slot in the Theme's amber color for states that wait on the user.
8. THE Run_Page SHALL show the Stage_Slot equal to the Run_Read_Model's `currentStage` as the current step.
9. THE Run_Read_Model SHALL return the field `requestText` with the value of the run's `request_text` column in `pipeline_runs`.
10. THE Run_Page SHALL show the run's Request_Text from the Run_Read_Model's `requestText`.
11. THE Web_App SHALL treat the Request_Text on the Run_Page as data read from the database, exempt from the Copy_Key rule in the same way as scale names and item texts (ui-shell Requirement 1.6), and SHALL render the Request_Text as text, not as HTML.

### Requirement 6: Live status by polling

**User Story:** As a Creator, I want the page to update while the run works, so that I do not have to reload it (NFR-4).

#### Acceptance Criteria

1. WHILE the Run_Status is not a Terminal_Status, THE Run_Poller SHALL request a fresh view of the run once per Poll_Interval and update the Run_Status, the Stage_List, the Question_Panel, the Terminal_Panel and the Stub_Notice from the response.
2. WHEN a poll response carries a Terminal_Status, THE Run_Poller SHALL show the Terminal_Panel and stop polling.
3. WHEN the Run_Page is rendered for a run already in a Terminal_Status, THE Run_Poller SHALL make no poll.
4. THE Run_Poller SHALL get each fresh view through server code that calls `getRunView` with the Creator's session, and SHALL use no Supabase Realtime subscription.
5. THE Web_App SHALL add the key `ui.poll_interval_seconds` to `app-config/pipeline-runtime.yaml` with the value `null`, and a `ui` section with that key to the strict schema in `src/lib/config/schemas/runtime.ts`, accepting a positive number or a Null_Value.
6. IF `ui.poll_interval_seconds` is unset, THEN THE Run_Page SHALL stop rendering with the ConfigError naming `ui.poll_interval_seconds` and show the segment error view.
7. IF one poll fails, THEN THE Run_Page SHALL keep the last shown view, show the Poll_Error_Text and keep polling at the Poll_Interval.
8. WHEN a poll succeeds after a failed poll, THE Run_Page SHALL hide the Poll_Error_Text.
9. IF a poll returns no run (the Run_Read_Model returns `null`), THEN THE Run_Page SHALL show the Run_Not_Found_View and stop polling.
10. WHILE a poll request is in progress, THE Run_Poller SHALL start no second poll request for the same Run_Page.
11. WHEN the Creator leaves the Run_Page, THE Run_Poller SHALL stop polling.
12. THE Web_App SHALL document `ui.poll_interval_seconds`, its unit (seconds) and its range (positive number) in `app-config/README.md`, with no recommended value.

### Requirement 7: Answering a Stage_Question

**User Story:** As a Creator, I want to answer the committee's question on the run page, so that the run can continue (FR-ASK).

#### Acceptance Criteria

1. WHILE the Run_Status is `awaiting_input` and the Run_Read_Model returns an `openQuestion`, THE Question_Panel SHALL show the question heading from the Drafted_Chrome_Key `run_page.question_heading`, the Stage_Slot name from `stage_names.<stage>`, and the question text exactly as returned in `openQuestion.question`.
2. WHERE `openQuestion.options` is a list, THE Question_Panel SHALL show one choice per option, with the option string as its display text, under the label `run_page.answer_options_label`, and SHALL accept only an Option_Answer.
3. WHERE `openQuestion.options` is `null`, THE Question_Panel SHALL show a text input labeled `run_page.answer_text_label` and SHALL accept only a Free_Text_Answer.
4. WHEN the Creator activates the submit button labeled `run_page.answer_submit_button`, THE Question_Panel SHALL call `answerInterrupt` with `openQuestion.id` and the Option_Answer or the Free_Text_Answer as a JSON string.
5. IF the submit button is activated with no option chosen, or with a Free_Text_Answer that is empty or whitespace-only, THEN THE Question_Panel SHALL show the Drafted_Chrome_Key text `run_page.answer_empty` and call no server function.
6. WHEN `answerInterrupt` returns `status` `refused`, THE Question_Panel SHALL show the returned `message` and keep the chosen option or the typed text.
7. WHEN `answerInterrupt` returns `status` `answered`, THE Question_Panel SHALL show the Drafted_Chrome_Key text `run_page.answer_sent`, disable the answer form, and leave the next poll to show the new Run_Status.
8. WHILE an `answerInterrupt` call is in progress, THE Question_Panel SHALL keep the submit button disabled.
9. WHILE the Run_Status is not `awaiting_input`, THE Run_Page SHALL show no answer form.
10. THE Web_App SHALL treat the question text and the option strings as data read from the database, exempt from the Copy_Key rule in the same way as scale names and item texts (ui-shell Requirement 1.6), and SHALL render them as text, not as HTML.
11. WHILE the Run_Status is `awaiting_input` and the Run_Read_Model returns no `openQuestion`, THE Run_Page SHALL show the Run_Status and no answer form.

### Requirement 8: Cancelling a run

**User Story:** As a Creator, I want to cancel a run I no longer need, with a confirmation step, so that I do not cancel by accident.

#### Acceptance Criteria

1. WHILE the Run_Status is `queued`, `running` or `awaiting_input`, THE Run_Page SHALL show the Cancel_Control labeled by the Drafted_Chrome_Key `run_page.cancel_button`.
2. WHILE the Run_Status is a Terminal_Status, THE Run_Page SHALL show no Cancel_Control.
3. WHEN the Creator activates the Cancel_Control, THE Run_Page SHALL show a confirmation step with the texts of `run_page.cancel_confirm_prompt`, `run_page.cancel_confirm_yes` and `run_page.cancel_confirm_no`, and call no server function.
4. WHEN the Creator activates `run_page.cancel_confirm_no`, THE Run_Page SHALL close the confirmation step and call no server function.
5. WHEN the Creator activates `run_page.cancel_confirm_yes`, THE Run_Page SHALL call `cancelRun` with the run id.
6. WHEN `cancelRun` returns `status` `cancelled` or `refused`, THE Run_Page SHALL show the returned `message` (`pipeline_run.cancel_confirmed` or `pipeline_run.cancel_refused`).
7. WHEN `cancelRun` returns `status` `not_found`, THE Run_Page SHALL show the Run_Not_Found_View.
8. WHEN `cancelRun` returns `status` `cancelled` for a `running` run, THE Run_Poller SHALL keep polling until the poll response carries a Terminal_Status.
9. WHILE a `cancelRun` call is in progress, THE Run_Page SHALL keep `run_page.cancel_confirm_yes` disabled.

### Requirement 9: Terminal outcome

**User Story:** As a Creator, I want to see how my run ended in plain words, so that I know what to do next.

#### Acceptance Criteria

1. WHEN the Run_Status is `succeeded` and the Run_Read_Model returns no Early_End_Outcome, THE Terminal_Panel SHALL show the text of the Drafted_Chrome_Key `run_page.succeeded_body`.
2. WHEN the Run_Status is `succeeded` and the Run_Read_Model returns an Early_End_Outcome, THE Terminal_Panel SHALL show the heading `run_page.early_end_heading`, the text of the Copy_Key that the Early_End_Copy_Map gives for the outcome's `code`, and the template `run_page.early_end_stage_template` with `{stage}` filled from `stage_names.<stage>` of the outcome's Stage_Name.
3. THE Early_End_Copy_Map SHALL map the code `existing_scale` to `pipeline_run.early_end_existing_scale`.
4. IF an Early_End_Outcome carries a `code` that the Early_End_Copy_Map does not contain, THEN THE Run_Page SHALL throw an error that names the code.
5. IF the Copy_Key mapped to the Early_End_Outcome's code is unset, THEN THE Run_Page SHALL stop rendering with the ConfigError naming that key.
6. THE Terminal_Panel SHALL show no field of the Early_End_Outcome's `basis`.
7. WHEN the Run_Status is `failed` and the Run_Read_Model returns a Failure_Reason, THE Terminal_Panel SHALL show the text returned by `renderFailureText` for that Failure_Reason.
8. WHEN the Failure_Reason carries a config file name, THE Terminal_Panel SHALL also show the template `run_page.failure_config_file_template` with `{file}` filled with that file name.
9. IF the Run_Status is `failed` and the Run_Read_Model returns no Failure_Reason, THEN THE Terminal_Panel SHALL show the text of `pipeline_run.failed_generic` and THE Run_Page SHALL write a server log line naming the run id and the missing Failure_Reason.
10. WHEN the Run_Status is `cancelled`, THE Terminal_Panel SHALL show the label `pipeline_run.status_cancelled` and, when a Stage_Slot has the status `cancelled`, the template `run_page.cancelled_stage_template` with `{stage}` filled from `stage_names.<stage>` of that slot. THE Run_Page SHALL hide the header status chip at every Terminal_Status and show the Terminal_Panel directly under the Request_Text, and SHALL move focus to the Terminal_Panel after a cancel result.
11. THE Terminal_Panel SHALL show no stack trace, no `stage_results.error_message` and no Worker_State data.

### Requirement 10: Stub honesty notice

**User Story:** As the owner, I want every run made of stub stages to say so on its page, so that a Creator does not read a test run as committee work.

#### Acceptance Criteria

1. WHILE the Run_Read_Model returns `isStubRun` `true`, THE Run_Page SHALL show the Stub_Notice above the Stage_List.
2. THE Run_Page SHALL read `pipeline_run.stub_run_notice` through the Copy_Helper on every render, whether or not the run is a Stub_Run yet, so that an unset key stops the page on first open and not partway through a run.
3. IF `pipeline_run.stub_run_notice` is unset, THEN THE Run_Page SHALL stop rendering with the ConfigError naming `pipeline_run.stub_run_notice` and show the segment error view, as every page does for an unset Copy_Key (ui-shell Requirement 1.12).
4. THE Web_App SHALL keep `pipeline_run.stub_run_notice` `null` in `app-config/copy-text.yaml` in every task of this spec; the owner writes its text personally, outside the tasks.
5. WHEN a poll response changes `isStubRun` from `false` to `true`, THE Run_Page SHALL show the Stub_Notice.
6. THE Run_Page SHALL take the Stub_Run decision only from the Run_Read_Model's `isStubRun`, which the Run_Read_Model derives from the Stub_Flag of the run's Stage_Attempts, and SHALL read no other column for it.

### Requirement 11: Run list on the Dashboard

**User Story:** As a Creator, I want my runs on the Dashboard next to my scales, so that I can get back to a run in progress.

#### Acceptance Criteria

1. WHEN a signed-in Creator opens `/dashboard`, THE Dashboard SHALL show the Run_List under the heading `dashboard.runs_heading` and the existing scale list under the heading `dashboard.scales_heading`.
2. THE Dashboard SHALL read the Run_List through a `pipeline_runs` select with the Session_Client, which RLS limits to rows with `creator_id` equal to the Creator's id, selecting only `id`, `status`, `request_text` and `created_at`.
3. THE Run_List SHALL show every Active_Run before every run in a Terminal_Status.
4. THE Run_List SHALL order the Active_Runs by `created_at`, newest first, and the runs in a Terminal_Status by `created_at`, newest first.
5. THE Run_List SHALL show for each run its Request_Text, its Run_Status label from `pipeline_run.status_<Run_Status>`, and its `created_at` through the Drafted_Chrome_Key template `dashboard.run_created_template` with a `{date}` placeholder.
6. THE Run_List SHALL link each run to `/runs/{id}`.
7. WHEN the Creator has no runs, THE Run_List SHALL show the text of the Drafted_Chrome_Key `dashboard.runs_empty`.
8. THE Run_List SHALL show a Request_Text of any length without horizontal scrolling at a viewport width of 360 CSS pixels.
9. IF the `pipeline_runs` select fails, THEN THE Dashboard SHALL stop rendering and show the segment error view.
10. FOR ALL sets of runs, THE Run_List order function SHALL return every Active_Run before every run in a Terminal_Status, and within each group no run SHALL come before a run with a later `created_at`.
11. THE Dashboard SHALL read no `resume_state`, `config_snapshot`, `failure_reason`, Worker_State or `stage_results` data for the Run_List.

### Requirement 12: Copy keys

**User Story:** As the owner, I want every new text in `copy-text.yaml` for my review, so that one file carries all the wording.

#### Acceptance Criteria

1. THE Web_App SHALL take every new user-visible string of this spec from a Copy_Key through the Copy_Helper, except the Request_Text (on the Run_List and the Run_Page), the question text and option strings of a Stage_Question, and the TEST ONLY sample props of the Component_Gallery.
2. THE Web_App SHALL add the Drafted_Chrome_Keys of the table in "Chrome copy (approved by the owner)" to `app-config/copy-text.yaml` with the approved text exactly as written in the table, and the matching fields to the copy schema in `src/lib/config/schemas/copy.ts`, in the same change.
3. THE copy schema SHALL require the placeholder `{stage}` in `run_page.early_end_stage_template`, `{file}` in `run_page.failure_config_file_template` and `{date}` in `dashboard.run_created_template`.
4. THE Web_App SHALL list every Drafted_Chrome_Key of this spec with its owner-approved text in the task report, so that the owner can check the committed text against the approved table.
5. THE Web_App SHALL keep every new text free of the forbidden phrases and diagnostic terms checked by `src/lib/config/__tests__/copy-text.test.ts`, with that test unchanged.
6. THE Web_App SHALL add no new Owner_Wording_Key and SHALL keep `pipeline_run.stub_run_notice` and `pipeline_run.early_end_existing_scale` `null` in every task of this spec; the owner writes `pipeline_run.stub_run_notice` personally.
7. THE Web_App SHALL pass every text a Client_Component shows through props or through the response of a server function, so that no Client_Component imports the Copy_Helper.

### Requirement 13: Component architecture and layout

**User Story:** As the owner, I want the run screen built like the ui-shell screens, so that the structure stays reviewable and privileged code stays on the server.

#### Acceptance Criteria

1. THE Web_App SHALL place every new component in exactly one Component_Layer, following the UI_Steering_File.
2. THE Web_App SHALL mark a new component as a Client_Component only when the component uses state, event handlers or browser APIs (the Run_Poller, the answer form, the Cancel_Control, the Measure_Box).
3. THE Web_App SHALL keep every new Client_Component free of imports from `src/agents/`, `src/pipeline/`, `src/lib/supabase/admin.ts`, `src/lib/supabase/service-role.ts` and the Copy_Helper, checked by the existing import-graph test extended to the new modules.
4. THE Web_App SHALL render the Run_Page, the Dashboard and the Landing_Page without horizontal scrolling at a viewport width of 360 CSS pixels.
5. THE Web_App SHALL use lucide icons for every new icon and the Theme tokens for every new color.
6. WHILE the Web_App runs in development mode, THE Component_Gallery SHALL render the new presentational components with TEST ONLY sample props, including a Stage_List with every Stage_Attempt_Status, a Question_Panel with options and with free text, and each Terminal_Panel variant.
7. THE Run_Page and the poll response of the Run_Poller SHALL pass to Client_Components only the fields the Run_Page displays, including the Request_Text, so that no `loopCounts`, `loopRound` or Early_End_Outcome `basis` reaches the browser.

### Requirement 14: Reuse of existing server functions

**User Story:** As the owner, I want the run screen to reuse the pipeline-skeleton server functions, so that the database surface stays the one already reviewed.

#### Acceptance Criteria

1. THE Web_App SHALL start, cancel and answer runs only through `startRun`, `cancelRun` and `answerInterrupt` in `src/app/actions/pipeline-run.ts`.
2. THE Web_App SHALL read the Run_Page view only through `getRunView` and render failure text only through `renderFailureText` in `src/pipeline/read-model.ts`.
3. THE Web_App SHALL add no database table, no RPC, no column and no migration.
4. WHERE a change to `startRun`, `cancelRun`, `answerInterrupt`, `getRunView` or `renderFailureText` is needed to meet a criterion of this spec, THE design SHALL name the criterion and the change, and the change SHALL keep every existing test of those functions passing.
5. THE Web_App SHALL read no Worker_State row from the Run_Page, the Run_Poller, the Measure_Box or the Dashboard.
6. THE Web_App SHALL change `getRunView` only by adding the `requestText` field of Requirement 5.9, read from the existing Creator-readable `request_text` column of `pipeline_runs`, with no database change, as a change under criterion 4 that keeps every existing test of `getRunView` passing.

### Requirement 15: Tests

**User Story:** As the owner, I want the run screen covered by tests, so that the wiring keeps working as agents replace the stubs.

#### Acceptance Criteria

1. THE Web_App SHALL include a property test that, FOR ALL sets of runs with Run_Statuses and `created_at` values, checks the Run_List order of Requirement 11.10.
2. THE Web_App SHALL include a property test that, FOR ALL Run_Read_Model views, checks that the Stage_List shows the eight Stage_Slots in Stage_Order with one label per Stage_Attempt_Status, and that the Run_Poller's stop decision is true exactly for a Terminal_Status.
3. THE Web_App SHALL include example tests for each `startRun` result shown by the Measure_Box (started, each refusal message, kept text and role), for each `answerInterrupt` result, for each `cancelRun` result, for the Run_Not_Found_View, for each Terminal_Panel variant, for the Stub_Notice, and for an unset `ui.poll_interval_seconds` and an unset `pipeline_run.stub_run_notice`.
4. THE Web_App SHALL include a test that the Pending_Request's Request_Text appears in no URL, query string or redirect target produced by the signed-out Generate path, and in no server log line written by that path.
5. THE Web_App SHALL include a test that `/runs` and `/runs/**` are protected paths and `/generate` is not, and that a request for `/generate` is redirected to the Landing_Page.
6. THE Web_App SHALL use TEST ONLY labeled values for every config value and copy text in tests, use temporary config directories, and modify no committed file in `app-config/` from a test.
7. THE Web_App SHALL include a test that the Pending_Request is written only to sessionStorage (no cookie and no localStorage entry) and is deleted after `startRun` returns `started` and after sign-out (Requirements 2.7, 2.9 and 2.11).
8. THE Web_App SHALL include a test that `getRunView` returns the run's `request_text` as `requestText`, and a test that the Run_Page shows a Request_Text containing HTML-like content (for example `<b>TEST ONLY</b>`) literally as text (Requirements 5.9 to 5.11).

### Requirement 16: Follow-up from the manual test

**User Story:** As a Creator, I want the run screen to show a truthful stage state after I answer or cancel, and to be reachable and usable by keyboard and screen reader, so that the page matches what happened to my run.

This requirement records the problems found in the owner's manual test of Requirements 1 to 15. It changes no database object (Requirement 14). Where it refines a criterion above, the criterion here wins: 5.8 (current-step mark), 5.4 (the label of an `asked` slot), 7.7 (where `run_page.answer_sent` shows) and 8.6 (how long the cancel message shows).

#### Acceptance Criteria

1. WHEN the latest Stage_Attempt_Status of a Stage_Slot is `asked`, THE projection SHALL choose the Displayed_Stage_Status from the Run_Status: WHILE the Run_Status is `awaiting_input`, `asked` (label `run_page.attempt_status.asked`, amber tone); WHILE the Run_Status is `cancelled`, `cancelled` (label `run_page.attempt_status.cancelled`, neutral tone); IN any other Run_Status, `answered` (label `run_page.answered_label`, neutral tone).
2. FOR ALL Stage_Slots whose latest Stage_Attempt_Status is not `asked`, THE projection SHALL show the Stage_Attempt_Status unchanged, as before.
3. THE Displayed_Stage_Status SHALL be computed from the Run_Read_Model's current values on every render and every poll, so that a run cancelled from `awaiting_input` shows the `cancelled` label also after the page is reloaded.
4. THE Web_App SHALL meet criteria 1 to 3 in the projection only: `cancelRun`, `answerInterrupt`, `getRunView` and the database stay unchanged (Requirement 14).
5. WHILE the Run_Status is a Terminal_Status, THE Stage_List SHALL mark no Stage_Slot as the current step: THE projection SHALL return `currentStage` `null` and THE Stage_List SHALL show no `aria-current="step"` and no `run_page.current_step_label`.
6. WHEN `answerInterrupt` returns `status` `answered`, THE Run_Page SHALL show the text `run_page.answer_sent` under the Run_Status, outside the Question_Panel, and SHALL keep showing it after the Question_Panel is removed, until a poll returns the Run_Status `awaiting_input` with a Stage_Question other than the answered one, or a Terminal_Status.
7. WHEN a poll returns a Terminal_Status, THE Run_Page SHALL hide the message that `cancelRun` returned (`pipeline_run.cancel_confirmed` or `pipeline_run.cancel_refused`); WHILE the Run_Status is not a Terminal_Status, THE message SHALL stay visible as in Requirement 8.6.
8. WHEN the Cancel_Control opens its confirmation step, THE Cancel_Control SHALL move keyboard focus to the `run_page.cancel_confirm_no` button.
9. WHEN the confirmation step closes without a cancellation (the Creator activated `run_page.cancel_confirm_no`), THE Cancel_Control SHALL return keyboard focus to the `run_page.cancel_button` button.
10. WHILE the Measure_Box shows a refusal or validation message, THE Measure_Box SHALL link that message to the topic input with `aria-describedby`, and SHALL set no `aria-describedby` for a message when none is shown.
11. WHILE a visitor is signed in, THE Landing_Page SHALL show a link to `/dashboard` with the text of `nav.dashboard_link`.
12. THE Dashboard SHALL show a link to `/` with the text of `nav.new_run_link`.
13. THE Web_App SHALL add the Drafted_Chrome_Keys of the follow-up rows (`run_page.answered_label`, `nav.dashboard_link`, `nav.new_run_link`) of "Chrome copy (approved by the owner)" to `app-config/copy-text.yaml` and to the copy schema with the approved text exactly as written in that table, SHALL add no Owner_Wording_Key, and SHALL keep `copy-text.test.ts` unchanged and passing (Requirement 12.5).
14. THE Web_App SHALL include: a property test of the Displayed_Stage_Status and the `currentStage` rule over all Run_Statuses and stage statuses (criteria 1, 2, 5); example tests for a run cancelled from `awaiting_input` (also with the view rebuilt as after a reload) and for the state right after an answer (Run_Status `queued` and `running`); component tests for criteria 6 to 12; and the update of the Property 2 test so that it expects criteria 1 and 2.
15. THE Web_App SHALL change no value in `app-config/pipeline-runtime.yaml`, and no existing value in `app-config/copy-text.yaml`, in any task for this requirement.

## Chrome copy (approved by the owner)

Every key below is a Drafted_Chrome_Key, drafted by Kiro. **Owner decided:** the texts are approved as written in the table; `run_page.succeeded_body` was reworded by the owner. The last three rows (`run_page.answered_label`, `nav.dashboard_link`, `nav.new_run_link`) were drafted for the manual-test follow-up (Requirement 16) and approved by the owner as written, with the owner's example texts for the two `nav` keys. Tasks commit these texts exactly. No placeholder holds a metric number. Each text was checked by hand against the lists in `copy-text.test.ts` (`FORBIDDEN_PHRASES`, `VALIDATION_PATTERN`, `DIAGNOSTIC_TERMS`, `DIAGNOSIS_PATTERN`): none contains a forbidden phrase, "validation", "validated", "you have", "diagnosis" or a condition or risk term.

| Key | Placeholder | Approved text |
| --- | --- | --- |
| `measure.restored_notice` | — | "Your description and role were kept. Press Generate to start." |
| `run_page.heading` | — | "Scale-building run" |
| `run_page.stages_heading` | — | "Steps" |
| `run_page.current_step_label` | — | "Current step" |
| `run_page.attempt_status.not_started` | — | "Not started" |
| `run_page.attempt_status.running` | — | "In progress" |
| `run_page.attempt_status.succeeded` | — | "Done" |
| `run_page.attempt_status.failed` | — | "Did not finish" |
| `run_page.attempt_status.asked` | — | "Waiting for your answer" |
| `run_page.attempt_status.ended_early` | — | "Ended the run early" |
| `run_page.attempt_status.looped_back` | — | "Sent back for rewriting" |
| `run_page.attempt_status.abandoned` | — | "Paused, will resume" |
| `run_page.attempt_status.cancelled` | — | "Cancelled" |
| `run_page.question_heading` | — | "A question for you" |
| `run_page.answer_options_label` | — | "Choose an answer" |
| `run_page.answer_text_label` | — | "Your answer" |
| `run_page.answer_submit_button` | — | "Send answer" |
| `run_page.answer_empty` | — | "Choose or type an answer before sending." |
| `run_page.answer_sent` | — | "Your answer was sent. The run will continue." |
| `run_page.cancel_button` | — | "Cancel run" |
| `run_page.cancel_confirm_prompt` | — | "Cancel this run? A cancelled run cannot be restarted." |
| `run_page.cancel_confirm_yes` | — | "Yes, cancel the run" |
| `run_page.cancel_confirm_no` | — | "Keep the run" |
| `run_page.poll_error` | — | "The latest status could not be loaded. Showing the last known status." |
| `run_page.not_found` | — | "That run was not found." |
| `run_page.succeeded_body` | — | "The run has ended. Its results cannot be viewed yet." |
| `run_page.early_end_heading` | — | "The run ended early" |
| `run_page.early_end_stage_template` | `{stage}` | "Ended at the {stage} step." |
| `run_page.failure_config_file_template` | `{file}` | "Settings file: {file}" |
| `run_page.back_to_dashboard` | — | "Back to dashboard" |
| `dashboard.scales_heading` | — | "Scales" |
| `dashboard.runs_heading` | — | "Runs" |
| `dashboard.runs_empty` | — | "No runs yet." |
| `dashboard.run_created_template` | `{date}` | "Requested {date}" |
| `run_page.answered_label` | — | "Answered" |
| `nav.dashboard_link` | — | "Your runs" |
| `nav.new_run_link` | — | "Start a new run" |

Wording notes: `run_page.answered_label` sits beside `run_page.attempt_status`, not inside it, because the nine `attempt_status` keys are exactly the nine values of `ATTEMPT_STATUS_VALUES` (Requirement 5.5); `nav` is a new copy section. `run_page.attempt_status.asked` reuses the wording of `pipeline_run.status_awaiting_input` so both read the same. `run_page.succeeded_body` (owner's wording) avoids "finished" or "complete" because a Stub_Run or an early end also ends `succeeded` and must not read as a finished scale (pipeline-skeleton owner decision 9). `run_page.attempt_status.failed` reads "Did not finish" because a failed latest attempt may still be retried.

## Keys the owner must fill before a manual run works

A manual run here means: sign in, Generate on the Landing_Page, watch the Run_Page, answer the `interviewer` stub's question, and see the run end. Stub_Stages call no model, ask one question, and never loop back or end early.

New config key (this spec):

| File | Key | Range | Needed by |
| --- | --- | --- | --- |
| `app-config/pipeline-runtime.yaml` | `ui.poll_interval_seconds` | positive number, seconds | Run_Page (Requirement 6.6) |

Existing config keys, all `null` today (pipeline-skeleton):

| File | Key | Needed by |
| --- | --- | --- |
| `app-config/pipeline-runtime.yaml` | `runs.max_active_per_creator` | Start_Path |
| `app-config/pipeline-runtime.yaml` | `runs.max_request_chars` | Start_Path |
| `app-config/pipeline-runtime.yaml` | `worker.poll_interval_seconds` | Worker |
| `app-config/pipeline-runtime.yaml` | `worker.heartbeat_interval_seconds` | Worker (must be smaller than the timeout) |
| `app-config/pipeline-runtime.yaml` | `worker.heartbeat_timeout_seconds` | Worker |
| `app-config/pipeline-runtime.yaml` | `worker.shutdown_grace_seconds` | Worker |
| `app-config/pipeline-runtime.yaml` | `stages.max_attempts` | Worker |
| `app-config/pipeline-runtime.yaml` | `stages.attempt_timeout_seconds` | Worker |

Owner_Wording_Keys:

| Key | State | Needed by |
| --- | --- | --- |
| `pipeline_run.stub_run_notice` | `null`; the owner writes it personally, and it stays `null` in every task (Requirements 10.4, 12.6) | Every Run_Page render (Requirement 10.2) |
| `pipeline_run.early_end_existing_scale` | `null` | Only a run that ends early with code `existing_scale`; no Stub_Stage does, so a stub manual run works without it |

Already set and still needed: `feedback_tiers.tier3_min` in `app-config/psychometric-procedure.yaml` (the Landing_Page catalog reads it). The loop bounds (`content_panel.max_revision_rounds`, `rewrite.max_rounds_scientist`, `rewrite.max_rounds_business`) are read only on a `loop_back`, which no Stub_Stage returns.

## Owner decisions

1. **Chrome copy.** Owner decided: the drafted texts are approved, except `run_page.succeeded_body`, which reads exactly "The run has ended. Its results cannot be viewed yet." (Requirement 12.2).
2. **Stub notice wording.** Owner decided: the owner writes `pipeline_run.stub_run_notice` personally; the key stays `null` in every task (Requirements 10.4, 12.6). Until the owner fills it, the Run_Page shows the segment error view for every run (Requirement 10.3).
3. **`/generate` route and `pipeline_pending.body`.** Owner decided: `/generate` redirects to the Landing_Page (Requirement 3.1), and the `pipeline_pending` section and its schema field are removed (Requirement 3.7).
4. **Early-end code.** Owner decided: the Early_End_Copy_Map maps `existing_scale` to `pipeline_run.early_end_existing_scale` (Requirement 9.3).
5. **Run_List length.** Owner decided: the Run_List shows every run of the Creator, with no count limit and no new config key (Requirement 11).
6. **Pending_Request lifetime.** Owner decided: the Pending_Request is kept in the tab's sessionStorage only, deleted after `startRun` returns `started` and at sign-out, with no time limit and no new config key (Requirements 2.7, 2.9, 2.11, 2.12).
7. **Free-text answer length.** Owner decided: out of scope for this spec; a limit belongs in the interviewer-agent spec, enforced in the Answer_RPC (see "Dependencies and sequencing").
8. **Request_Text on the Run_Page.** Owner decided: the Run_Page shows the Request_Text, read through a new `requestText` field of the Run_Read_Model from the existing `request_text` column, rendered as text (Requirements 5.9 to 5.11, 14.6, 15.8).
9. **Failed run with no Failure_Reason.** Owner decided: the Terminal_Panel shows `pipeline_run.failed_generic` and the Run_Page writes a server log line (Requirement 9.9).
10. **Unset copy or config key on the Run_Page.** Owner decided: follow the existing pages; the Run_Page stops and shows the segment error view with the ConfigError message (ui-shell Requirement 1.12; Requirements 6.6, 9.5, 10.3). `errors.page_config` stays the message of server actions such as the `startRun` refusal for an unset `runs.*` key (Requirement 1.4).

11. **Follow-up from the manual test.** Owner decided: items 1 to 7 of the manual-test list are in scope as Requirement 16; the visual redesign items (Terminal_Panel position, chip layout at 360 px, Dashboard text clamping, textarea, link colours, dark mode, not-found status code) are out of scope here. Owner confirmed these five choices that Kiro drafted:
    - The `answered` Displayed_Stage_Status also shows for an `asked` slot in a `failed` or `succeeded` run, because the owner's rule says "any other Run_Status" (Requirement 16.1).
    - The retained `run_page.answer_sent` text clears when a poll shows `awaiting_input` with a different Stage_Question, so a poll that still shows the answered question does not clear it (Requirement 16.6).
    - The `run_page.answer_sent` text moves from the Question_Panel to the Run_Page, so it shows once, not twice (Requirement 16.6).
    - The focus rule of Requirement 16.9 applies only when the Creator closes the confirmation; after `run_page.cancel_confirm_yes` no focus is moved.

12. **Follow-up chrome copy.** Owner decided: `run_page.answered_label` "Answered", `nav.dashboard_link` "Your runs" and `nav.new_run_link` "Start a new run" are approved as written (Requirement 16.13).

## Open questions for the owner

None.

## Dependencies and sequencing

- pipeline-skeleton is built: `startRun`, `cancelRun`, `answerInterrupt`, `getRunView`, `renderFailureText`, the `pipeline_run` and `stage_names` copy sections and `app-config/pipeline-runtime.yaml` exist.
- ui-shell is built: the Landing_Page, Measure_Box, Auth_Module, Dashboard, proxy, Copy_Helper, `PageErrorView` and the Component_Gallery exist. This spec supersedes ui-shell Requirements 4.3 to 4.5 and changes no ui-shell spec file.
- Follow-up (interviewer-agent spec): a length limit on a Free_Text_Answer, enforced in the Answer_RPC, with its own `null` config key. This spec adds no limit, and the Answer_RPC accepts any non-null string today.
- Out of scope: real agent stages, the report view, item review and editing, publishing, Supabase Realtime, Business-mode polish, and any database change.
