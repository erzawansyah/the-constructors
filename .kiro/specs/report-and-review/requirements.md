# Requirements Document

## Introduction

The report-and-review spec replaces the `reporter` Stub_Stage with the eighth and last real stage of The Constructors (PRD 7.9 FR-REP-1 to FR-REP-3), builds the report page that shows its result, and builds the Creator's review step between the committee's draft and a published scale (PRD 7.10 FR-REV-1 to FR-REV-3). It merges the two areas because they share one read model, one page family, one copy namespace and one set of owner decisions.

- **Reporter.** A deterministic stage with no model call. It assembles the Run_Report from rows the run already stored (Item_Pool_Store, `dropped_items`, `agent_decisions`, `interrupts`, `agent_calls`, `stage_results`, `sim_cfa_rehearsals`, `pipeline_runs.config_snapshot`), computes the Validity_Tier from stage evidence, creates the app-built Draft_Scale and links it to the run in one atomic, idempotent database call (`attach_run_scale`), and stores the Run_Report in its stage output.
- **Report page.** `/runs/[id]/report` shows the Run_Report to the run's Creator only: the validity ladder, the final items labeled AI-written or human-edited, the framework with citations, the existing scales found, every dropped item with its numbers, the panel, structural and rehearsal results, the decision log and the models used. A JSON export and a print stylesheet come with it. No PDF generator.
- **Review.** On a draft scale the Creator can change the text of an item, delete an item, rename the scale, and publish with an explicit data-policy confirmation. Every item change is recorded by the existing `track_item_edits` trigger and shown as "changed after screening". The tier does not change when an item is edited (OD-REV-1). No new RPC is needed for review.

The PRD names two things this spec does not build: "request a rewrite" for one item (OD-REV-2, roadmap) and any change of tier by a human edit. Both are stated in the report and in the write-up, not hidden.

### Dependencies and assumed interfaces

- `item-pool` (spec done; at the time of writing `src/agents/pool/` does not exist in the repository). Used: `PoolStore.load`, `buildPoolRecord`, `PoolRecord`, `ItemState`, `effectiveDimensionOf`, `DroppedItemWriter.listForRun`, the entry kinds `item_version`, `item_status`, `language_flag`, `panel_rating`, `revision_request`, `coverage_decision`, `structural_result`, `selection`. All access goes through one adapter file, `src/agents/reporter/pool-port.ts`.
- `content-panel` (spec done): `contentPanelOutputSchema` (fields `report`, `responseFormat`, `round`, `activeItemIds`, `droppedItemIds`, `panel`, `uncertainRule`, `sCviAve`, `sCviMeetsThreshold`, `items[]` with `iCvi`, `kappaStar`, `a`, `n`, `uncertain`, `verdict`, `failed`, `dropped`).
- `structural-and-rehearsal` (spec written: requirements, design and tasks; code runs before this spec): `structuralOutputSchema` (removed ids per method, NMI pair, `nmiDrop`, selected and reserve ids, embedding provider, model and dimensions, `report`, `responseFormat`) and `simulationOutputSchema` (`skipped`, `rehearsal` with `rehearsal.rehearsalPassed` inside it and `null` when skipped, `round`, `selectedItemIds`, `report`, `responseFormat`, copy key names). The reporter's `inputSchema` is `simulationOutputSchema` (FR-SIM-01 names that change). The exact field names are taken from that spec's design "Output" sections; task 1.1 re-reads them and adapts the single file `src/agents/reporter/source.ts` if a name differs. The assumed names are listed in design.md "Assumed interfaces".
- `literature-agent` (done): `literatureReportSchema` in `src/agents/literature/schemas.ts` (brief, framework with `modelKnowledge` and `emptySearchBasis` per statement, `existingScales` with `doi`, `doiStatus`, `licenseStatus` and the optional `note`, `theoryChoices` with `resolution` and the optional `briefField`, `briefAlternativeIndex`, `resolution.followedBrief`, `resolution.rationale`, `works`; the optional `framework.revisedAfterTheory`). The contract is `src/agents/literature/schemas.ts` after the literature-agent commits `e97b333` and `576dd39` and its design sections "Live-run fixes" and "Framework revision after theory". Every field listed as optional here may be absent, and `resolution.by` is exactly `creator` or `committee`. The framework in the report is already revised to follow every theory resolution; this spec reads it as it is and re-applies no resolution.
- `ui-shell`, `run-screen` (done): `ValidityLadderFull`, `ValidityBadge`, `MonoNumber`, `TemplateText`, `DisclaimerText`, `PageShell`, `RunNotFound`, `ScaleDetail`, `ShareLinkManager`, `src/app/runs/[id]`, `src/app/dashboard/scales/[id]`, `src/lib/run-screen/project.ts`.

Reused names that exist in the repository today (read for this spec):

- `src/pipeline/outcomes.ts` (`StageImplementation`, `StageContext`, `NonRetryableStageFailure`), `src/pipeline/registry.ts`, `src/pipeline/stages/reporter.ts` (Stub_Stage, `modelKey` `reporter`), `stub-common.ts`, `test-variants.ts`, `src/pipeline/read-model.ts` (`getRunView`).
- Tables and policies: `public.scales` (Creator `update` grant on `name, construct_name, status, items, dimensions, response_format, construct_framework, creator_role, data_policy, hide_results`; no grant on `validity_tier`, `response_count`, `pipeline_run_id`), `pipeline_runs.scale_id` (`on delete set null`), `item_edits` (written by `track_item_edits`), `stage_results.metrics.output`, `dropped_items`, `agent_decisions`, `interrupts`, `agent_calls`, `sim_cfa_rehearsals`, the own-run select policies of all of them, and `item_edits_select_own_scale`.
- Triggers and checks on `scales`: `enforce_scale_lifecycle` (status transitions, frozen fields after publish, no Creator write of tier or count), `validate_and_normalize_scale_insert` (item and dimension integrity on INSERT and UPDATE, no reverse-keyed item on an app-built scale), `scales_app_built_role_policy_match`, `scales_publish_completeness`, `scales_hide_results_private_only`, `create_catalog_link`.
- Copy: `validity_ladder.*` (including `draft` for rung 0 and `human_gate`), `badge.rung_template`, `screening_draft_disclaimer`, `business_disclaimer`, `labels.*`, `statements.*`, `literature.*`, `consent.data_policy_research`, `consent.data_policy_private`, `scale.*`, `dashboard.*`, `share.*`, `run_page.*`, `stage_names.*`.
- `src/lib/config` (`get`, `loadConfig`, file ids `procedure`, `model`, `copy`, `runtime`), `src/lib/copy/copy.ts` (`copy`), `src/lib/supabase/server.ts` (Session_Client), `service-role.ts` (Service_Role_Client), `surface-config-error.ts`.

**What this document does not decide.** Every number and every user-facing wording is a Null_Config_Key, an Owner_Wording_Key or a Drafted_Chrome_Key. The section "Owner decisions" lists each one. Nothing in this spec fills a value the owner has not set.

### Repository checks

These checks replace the "not verified" lists of contekan 06 and 07.

| Claim in the draft guidance | Result |
| --- | --- |
| A route folder named `report.json` works in this Next.js version. | Not relied on. Next.js 16 is installed, and public reports show dotted route folders returning 404 in some setups (vercel/next.js discussion 51948). The export is served at `/runs/[id]/report/export` (design choice D-RR3). |
| A Demo_Fixture of a run exists for page tests. | No. `supabase/dev-fixtures/demo-data.sql` and `seed.sql` hold no `pipeline_runs`. This spec adds TEST ONLY fixtures under `src/agents/reporter/__tests__/` and seeds rows inside its own integration test. |
| `scales.items[].dimension` holds a dimension id. | No. `validate_and_normalize_scale_insert` requires it to equal a dimension `name` of the same scale. The Draft_Scale therefore maps `d<i>` to the framework dimension name (FR-REP-12). The contekan sketch would have been rejected by the database. |
| Extra keys inside an item survive the trigger. | Yes. The trigger rebuilds each item with `v_item || {reverse_keyed}` and keeps every other key. `origin` and `indicator_id` stay. |
| A Creator may update `items` of a draft without other conditions. | Yes. The update grant covers `items`; `enforce_scale_lifecycle` freezes items only on published or archived scales; `validate_and_normalize_scale_insert` re-validates on UPDATE. |
| A Creator may read `item_edits` of an own scale. | Yes (`item_edits_select_own_scale`). No migration is needed to show the label. |
| `track_item_edits` records a text change as `text_changed`, a removal as `removed`, an addition as `added`, any other change as `modified`. | Yes (`20261130031306_trigger_functions.sql`). It fires on `UPDATE OF items` when the array changed. |
| `scales.updated_at` can serve as a concurrency token. | Yes. `set_updated_at` exists. The raw string returned by PostgREST is compared unchanged (FR-REV-12). |
| The scale page works for a draft. | No. `src/app/dashboard/scales/[id]/page.tsx` throws `The scale has no data_policy.` for `data_policy` null, which is the state of every Draft_Scale. The draft branch in FR-REV-01 removes that path for drafts. |
| The dashboard list handles a draft. | Yes. `DashboardList` takes `validityTier` and `status` only. |
| `pipeline_runs` accepts an update of `scale_id` by `service_role` while the run is `running`. | Yes. `enforce_pipeline_run_transition` returns early when `status` does not change. |
| `scales` allows two rows with one `pipeline_run_id`. | Today yes: external scales also carry `pipeline_run_id`. SC-REP1 adds a partial unique index for `app_built` rows (FR-REP-19). |
| `create_catalog_link` makes a link only for published research scales. | Yes. A published Business scale (`data_policy` `private`) never reaches the catalog. |
| `config_snapshot` shape. | `{ entries: [{ at, hashes: { <file>: <sha256> } }], values: [{ at, key, file, value }] }` (`append_config_snapshot`). |
| PostgREST returns every row of a table query. | No. A response is capped (1000 rows by default). The source loader pages with `range` (FR-REP-04). |
| The copy-text test blocks report wording. | `copy-text.test.ts` blocks "content validity", "expert panel validation", bare "validation", "diagnosis" other than "not a diagnosis", "diagnosed", "disorder". Report headings contain none of these. Report data (construct names, item texts) is not copy and is not scanned. No test exception is built (OD-REP-6). |
| Tier 0 label and screening-draft sentence are missing (catatan-lanjutan). | Both exist now: `validity_ladder.draft` ("Draft") and `screening_draft_disclaimer`. No new key. `ValidityLadderFull` marks no listed rung for tier 0. |

## Glossary

Reused unchanged from earlier specs: Creator, Creator_Role, Pipeline_Run, Stage_Name, Stub_Stage, Stage_Attempt, Stage_Outcome, NonRetryableStageFailure, Loop_Round, Service_Role_Client, Session_Client, ConfigError, Config_Loader, Null_Value, Null_Config_Key, Copy_Key, Owner_Wording_Key, Drafted_Chrome_Key, Interview_Brief, Literature_Report, Construct_Framework, Theory_Choice, Item_Id, Item_Version, Item_Status, Item_Pool_Store, Pool_Entry, Pool_Record, Coverage_Gate, Response_Format, Effective_Dimension, Selected_Item, Reserve_Item, Rehearsal_Outcome, Fake_Model, Validity_Ladder.

- **Reporter_Stage**: the real Stage_Implementation of Stage_Name `reporter`. It has no model key.
- **Report_Source**: the JSON-safe object `loadReportSource` builds from all rows of one run. `buildRunReport` reads nothing else.
- **Run_Report**: the JSON document that holds everything the Report_Page shows. Schema `runReportSchema`. Stored in `stage_results.metrics.output.report`.
- **Draft_Scale**: the `scales` row the Reporter_Stage creates: `source_type` `app_built`, `status` `draft`, `data_policy` null, `hide_results` false.
- **Rung_Evidence**: per rung 1 to 3, whether the stage behind it produced a pass (FR-REP-07).
- **Computed_Tier**: the highest rung r such that every rung 1..r has evidence; 0 when rung 1 has none. Never above 3.
- **Attach_RPC**: the SECURITY DEFINER function `public.attach_run_scale(p_run_id, p_scale, p_validity_tier)`, executable by `service_role` only.
- **Report_Page**: `/runs/[id]/report`. **Export_Route**: `GET /runs/[id]/report/export`.
- **Human_Edit_Overlay**: the live `item_edits` rows of the Draft_Scale read when the Report_Page or the export is requested. The stored Run_Report stays frozen at run end.
- **Edited_Item**: an item with at least one `item_edits` row of type `text_changed` or `modified` for this scale. An item with an `added` row and no earlier `removed` row is an **Added_Item**.
- **Review_Page**: the draft view of `/dashboard/scales/[id]` with edit controls.
- **Item_Edit_Form**, **Publish_Form**, **Rename_Form**: the three forms of the Review_Page.
- **Review_Action**: one of the Server Actions `editItemText`, `deleteItem`, `renameScale`, `addReserveItem`, `publishScale` in `src/app/actions/scale-review.ts`.
- **Review_Error_Code**: the machine code a Review_Action returns on refusal (design "Review actions"). The page maps each code to copy text and passes it down; client components never read copy.
- **Dimension_Minimum_Warning**: the notice shown when a dimension holds fewer items than `content_panel.min_items_per_dimension` after a delete.
- **Concurrency_Token**: the `updated_at` string read with the scale and compared in the update filter.
- **Tier_Note**: the Owner_Wording_Key text that says edited items were not re-screened.

## Requirements

Each criterion has a flat id `FR-REP-NN` or `FR-REV-NN`. Tasks link to these ids. A tag in parentheses names the PRD requirement the criterion serves.

### Requirement 1: The Reporter_Stage

1. `FR-REP-01` THE Stage_Registry SHALL hold a Reporter_Stage with `name` `reporter`, `modelKey` `null`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `simulationOutputSchema` and `outputSchema` `reporterOutputSchema`. The key `stages.reporter` of `model-config.yaml` stays unused.
2. `FR-REP-02` THE Reporter_Stage SHALL make no model call. A test SHALL assert that the core's dependency type holds no model builder, no Prompt_Registry and no Trace sink, and a source scan test SHALL assert that `src/agents/reporter/` imports nothing from `src/agents/models/`, `src/agents/prompt-registry/`, `src/agents/structured/`, any vendor SDK, and calls no `fetch`.
3. `FR-REP-03` THE core SHALL live under `src/agents/reporter/`, SHALL import nothing from `src/pipeline/`, SHALL be created by a factory that accepts injected dependencies (Report_Source loader, Scale attacher, clock), and SHALL make no network call, config read or Supabase client creation at import time.
4. `FR-REP-04` THE Report_Source loader SHALL use the Service_Role_Client, SHALL read only rows whose `run_id` is the stage's `ctx.runId`, SHALL read no `human_responses` row, and SHALL page every table query with `range` until a page is shorter than the page size, so that no row is lost to the response row cap (design "Source loader"). A test SHALL cover a table of more rows than one page.
5. `FR-REP-05` IF a stage output the report needs is missing or does not parse (`content_panel` or `structural_screening` output, or the input), THEN THE stage SHALL throw a `NonRetryableStageFailure` with code `report_source_missing`, copy key `pipeline_run.failed_generic` and the stage name in `details`, and SHALL have written nothing. IF the selected item list is empty, THEN THE stage SHALL throw one with code `report_no_items` and copy key `pipeline_run.failed_report_no_items` (Owner_Wording_Key, committed `null`).
6. `FR-REP-06` THE stage output SHALL validate against `reporterOutputSchema`: `{ report: Run_Report, scaleId: uuid, validityTier: 0..3 }`, strict, and SHALL be stored by the orchestrator in `stage_results.metrics.output` (`persistOutput`). The Report_Page SHALL need no recomputation (FR-REP-46).

### Requirement 2: Validity tier from evidence (PRD section 8)

1. `FR-REP-07` Rung_Evidence SHALL be computed by one pure function from stored facts: rung 1 holds when the latest succeeded `content_panel` attempt (highest `loop_round`, then highest `attempt`) has an output that parses and lists at least one active item; rung 2 holds when the latest succeeded `structural_screening` attempt has an output that parses and lists at least one selected item; rung 3 holds when the simulation input has `skipped` `false` and `rehearsal.rehearsalPassed` `true` (`rehearsal` is `null` when skipped). The pass rule of rung 3 is `simulation.rehearsal_pass_rule` (OD-SIM-5) applied by the simulation stage; the reporter reads the boolean and decides nothing about fit.
2. `FR-REP-08` THE Computed_Tier SHALL be computed by the pure function `computeTier(evidence)`: 0 when rung 1 lacks evidence, else the highest r in 1..3 such that every rung up to r has evidence. A rung above a missing rung SHALL not count. THE function SHALL never return a value above 3 (property).
3. `FR-REP-09` (PRD section 8) THE Reporter_Stage SHALL never set rung 4 or 5. Those rungs come from human responses only, past the human gate. A source scan test SHALL assert that `src/agents/reporter/` contains no write of `validity_tier` other than the argument of the Attach_RPC.
4. `FR-REP-10` THE Run_Report SHALL record, per rung 1 to 3, the Rung_Evidence boolean, the Stage_Name, the id of the attempt it rests on (or null), and for rung 3 the values `skipped` and `rehearsalPassed`. WHEN the rehearsal was skipped, THE Report_Page SHALL say so with the copy key `report.rehearsal_skipped` and SHALL show the ladder at rung 2 at most.

### Requirement 3: The Draft_Scale content

1. `FR-REP-11` THE Draft_Scale `items` SHALL hold each Selected_Item once, ordered by Construct_Framework dimension order and then by the numeric part of the Item_Id, as `{ id, text, dimension, reverse_keyed: false, origin, indicator_id }`, with `id` the Item_Id, `text` the current Item_Version text, `origin` the Item_Origin and `indicator_id` the indicator id.
2. `FR-REP-12` THE `dimension` of each item SHALL be the `name` of its Effective_Dimension (not its `d<i>` id), because the database requires it to equal a dimension name of the scale. THE Draft_Scale `dimensions` SHALL hold `{ name, definition, indicators }` per Construct_Framework dimension that is not dropped by a Coverage_Gate decision, in framework order, with `definition` the statement text and `indicators` the indicator description texts. Names SHALL be unique; a duplicate name SHALL throw a `NonRetryableStageFailure` with code `report_dimension_name_clash` and copy key `pipeline_run.failed_generic`.
3. `FR-REP-13` THE `response_format` SHALL equal the run's Response_Format unchanged. THE `construct_framework` SHALL hold the Literature_Report framework with its citations. THE `name` and `construct_name` SHALL both come from the Interview_Brief `constructName` (OD-REP-5).
4. `FR-REP-14` THE `creator_id` and `creator_role` SHALL come from the run row inside the Attach_RPC, never from the caller's JSON. `data_policy` SHALL stay null, `hide_results` false and `status` `draft` until publish (FR-REV-19).
5. `FR-REP-15` FOR ALL generated reports, THE Draft_Scale items SHALL be exactly the Selected_Items, SHALL all have `reverse_keyed` `false`, SHALL have unique ids and each `dimension` SHALL be a name in `dimensions` (property; a TypeScript mirror of the database integrity rules is used in the test).
6. `FR-REP-16` THE JSON passed to the Attach_RPC SHALL be validated by `draftScaleSchema` before the call.

### Requirement 4: The Attach_RPC (schema change SC-REP1)

1. `FR-REP-17` THE migration SC-REP1 SHALL create `public.attach_run_scale(p_run_id uuid, p_scale jsonb, p_validity_tier integer) returns uuid` as SECURITY DEFINER with an empty `search_path`, schema-qualified names, `revoke all` from `public, anon, authenticated` and `grant execute` to `service_role` only.
2. `FR-REP-18` THE function SHALL lock the run row (`for update`) and, WHEN `pipeline_runs.scale_id` is already set, SHALL return it unchanged and write nothing (idempotent retry).
3. `FR-REP-19` THE function SHALL insert one `scales` row with `source_type` `app_built`, `status` `draft`, the name, construct name, items, dimensions, response format and framework from `p_scale`, `creator_id` and `creator_role` from the run row, `validity_tier` from the argument and `pipeline_run_id` the run id, and SHALL set `pipeline_runs.scale_id` in the same call. The migration SHALL also create the partial unique index `scales_app_built_run_unique` on `scales (pipeline_run_id) where source_type = 'app_built' and pipeline_run_id is not null`.
4. `FR-REP-20` THE function SHALL refuse a null argument (`22004`), an unknown run (`P0002`) and a tier outside 0 to 3 (`23514`). The ceiling 3 is the human gate of the ladder, a structural rule, not an owner threshold; the migration SHALL say so in a comment.
5. `FR-REP-21` A row the database rejects (for example a reverse-keyed item, a dimension name that is not unique) SHALL abort the whole call: no `scales` row and no `scale_id` remain.
6. `FR-REP-22` A pgTAP file SHALL assert: the function exists as definer with a fixed `search_path`; only `service_role` can execute it; the scale is linked in both directions; a second call returns the same id and leaves one scale row; a tier of 4 and a missing run are refused; a failing insert leaves the run's `scale_id` null; the creator and role come from the run; the unique index rejects a second app-built scale for one run and still allows an external scale with the same `pipeline_run_id`. THE three existing files that enumerate functions (`schema_objects.test.sql`, `security_hardening.test.sql`, `pipeline_skeleton_grants.test.sql`) SHALL be updated, with their `plan(N)` counts, the way the literature migration updated them.
7. `FR-REP-23` THE Reporter_Stage SHALL call the Attach_RPC once per Stage_Attempt through the injected attacher, and SHALL treat a returned id as the only proof that the scale exists.

### Requirement 5: Run_Report content (PRD FR-REP-1, FR-REP-2, FR-REP-3)

The Run_Report SHALL hold, each as a strict section of `runReportSchema`:

1. `FR-REP-24` (envelope) `reportVersion` `1`, `runId`, `generatedAt` (from the injected clock), `creatorRole`, the Computed_Tier, the Rung_Evidence (FR-REP-10), and the copy key names `screening_draft_disclaimer`, and `business_disclaimer` when the role is Business.
2. `FR-REP-25` (PRD FR-REP-1) the Interview_Brief summary and the Construct_Framework with, per statement, `text`, `citations`, `modelKnowledge` and `emptySearchBasis`, plus the cited works (title, authors, year, DOI) of the Literature_Report.
3. `FR-REP-26` the existing scales found (name, construct measured, the committee's `note` when present, citation work, DOI and `doiStatus`, `licenseStatus`) or the empty-search basis, and the existing-scale gate outcome (`asked`, `choice`). THE `note` SHALL be shown apart from the name, under the label `report.scale_note_label`, and SHALL be omitted (no label) when absent.
4. `FR-REP-27` the Theory_Choices with their alternatives and resolutions (`by` is `creator` or `committee`, nothing else). WHEN `resolution.followedBrief` is `true`, THE report SHALL show the marker `report.followed_brief_label` and the `resolution.rationale` text (data, rendered as React text) beside that choice. `briefField` and `briefAlternativeIndex` are carried in the Run_Report when present and `null` or absent otherwise. WHEN `framework.revisedAfterTheory` is `true`, THE framework section SHALL show `report.framework_revised_note`. No field of this item is assumed present: the Run_Report schema marks each one optional.
5. `FR-REP-28` (PRD FR-REP-1, FR-REP-3) the final items: Item_Id, text, dimension id and name, indicator, feature, context, origin, version count, `labelAiWritten` `true` (every item the stage writes is AI-written; human edits arrive only through the Human_Edit_Overlay).
6. `FR-REP-29` the Reserve_Items (Item_Id, text, dimension) listed apart from the final items.
7. `FR-REP-30` (PRD FR-REP-1) every `dropped_items` row of the run exactly once: `itemRef`, `stage`, `reason`, `metricValues`, `thresholdValue`, `configHash`, item text of that version, in `created_at` order (property: the report's dropped list equals the source rows).
8. `FR-REP-31` the language flags per final item: each raised attribute flag with its trigger quote, and each Uncertain answer, as stored in the Pool_Record.
9. `FR-REP-32` the panel: judges (id, vendor, model id), per final item I-CVI, k\*, `n`, `a`, Uncertain count and verdict, S-CVI/Ave with `sCviMeetsThreshold`, the Uncertain rule, and the revision rounds used. The c and d indices are `null` and SHALL be shown as "not computed" (copy key `report.not_computed`), never as 0.
10. `FR-REP-33` the structural result: embedding provider, model and dimensions; UVA and bootEGA removals (`removed.uva`, `removed.bootega` from the structural output, with their scores read from the `dropped_items` `metric_values`); NMI initial and final (`nmi.initial`, `nmi.final`, each may be `null`); `nmiDrop`; the selected and reserve ids.
11. `FR-REP-34` the rehearsal: `skipped`, or persona count, Rehearsal_Outcome, convergence, the recovery check values, and fit indices exactly as stored, each carried with the label text stored in `sim_cfa_rehearsals.label_text`. A `null` value SHALL stay `null`.
12. `FR-REP-35` (PRD FR-REP-2) the decision log (`agent_decisions`: stage, decision, rationale, details) and the questions asked with their answers (`interrupts`: stage, question, options, answer, `purpose`).
13. `FR-REP-36` (PRD FR-REP-2) the models used: per distinct `(stage, prompt_stage, prompt_version, vendor, model_id, model_version, temperature, judge_id)` of `agent_calls` the number of calls, plus the embedding provider and model of the structural output.
14. `FR-REP-37` the config versions: the hashes of the last `config_snapshot.entries` element, and the recorded `values` (last value per `file` and `key`).
15. `FR-REP-38` THE Run_Report SHALL be JSON-safe (no `Map`, `Set`, `Date`, `undefined` or class instance), SHALL hold no API key, header, prompt body or raw model response, and SHALL parse with `runReportSchema` after a JSON round trip (property).

### Requirement 6: Honesty of the report

1. `FR-REP-39` (PRD section 9) EVERY report surface (Report_Page header, print view, Review_Page header) SHALL show `screening_draft_disclaimer`, and the Business surfaces SHALL also show `business_disclaimer`. A component test SHALL fail when either is missing.
2. `FR-REP-40` THE panel section SHALL show `statements.llm_judges` and the label `labels.llm_content_screening`; the structural section SHALL show `statements.structural_screening` and `labels.structural_screening`; the rehearsal section SHALL show the label `labels.simulation` and the rung label `validity_ladder.technical_rehearsal` and no fit index outside that section.
3. `FR-REP-41` NO component or code under `src/components/organisms/report/`, `src/lib/report/`, `src/agents/reporter/` or `src/lib/review/` SHALL write the words "valid", "validated", "validity" (other than through a copy key or an identifier), "reliable", "diagnosis", "diagnostic" or "pilot" in a string literal. A source scan test asserts it. A rendered-text test over a TEST ONLY copy set asserts the same for the page text outside data fields.
4. `FR-REP-42` Text that comes from data (item text, construct name, citations, rationale, trigger quotes, answers) SHALL be rendered as React text. No component SHALL use `dangerouslySetInnerHTML`. Scale-controlled keys (item ids, dimension names) SHALL be looked up with `Object.hasOwn` and maps built with `Object.fromEntries` (steering `ui-components.md`).
5. `FR-REP-43` THE Report_Page and the Reporter_Stage SHALL show no respondent data and SHALL read no `human_responses`, `response_count` or aggregate. A source scan test asserts it over the files of this requirement's paths.

### Requirement 7: The Report_Page and export

1. `FR-REP-44` THE route `src/app/runs/[id]/report/page.tsx` SHALL read through the Session_Client only. A malformed id, an unknown run and another Creator's run SHALL all show `run_page.not_found` with the same markup.
2. `FR-REP-45` WHILE the run is not `succeeded`, or no succeeded `reporter` attempt with output exists (an early-ended run, an Existing-scale end), THE page SHALL show the existing run status line and a link to the run page with `report.unavailable` (Drafted_Chrome_Key). It SHALL not compute a report.
3. `FR-REP-46` THE page SHALL read the report from `stage_results.metrics.output` of the latest succeeded `reporter` attempt and SHALL parse it with `reporterOutputSchema`. A parse failure SHALL surface as an error that names the run id; no fallback computation.
4. `FR-REP-47` THE page SHALL show, in this order: the header (scale name, tier badge through `ValidityBadge`, disclaimers, links), the full ladder through `ValidityLadderFull` with the reached rung marked, then the sections Draft scale, Dropped, Evidence (framework, existing scales, panel, structural, rehearsal), Log (decisions, questions, models, config) and Edit history. Sections are anchored headings with a nav of anchor links; no client tabs (design choice D-RR2).
5. `FR-REP-48` EVERY metric number SHALL render through `MonoNumber`, every copy template that holds a number through `TemplateText` with the raw template, and decimals SHALL follow `ui.report_decimals` (Null_Config_Key, OD-REP-8) in display only; the JSON export keeps full precision.
6. `FR-REP-49` (PRD FR-REP-3, FR-REV-2) THE page SHALL read the `item_edits` of the Draft_Scale through the Session_Client and SHALL show per final item the chip `report.label_ai_written` and, for an Edited_Item, the chip `review.edited_label`; for an Added_Item the chip `review.added_label`; and an Edit history table (item id, edit type, previous text, new text, time). WHEN the scale was deleted or has no edits, THE section SHALL show `report.no_edits`.
7. `FR-REP-50` THE header SHALL link to the scale page (`/dashboard/scales/<scaleId>`) when the scale exists, and the Tier_Note SHALL be shown when at least one Edited_Item or Added_Item exists.
8. `FR-REP-51` THE Export_Route `GET /runs/[id]/report/export` SHALL return for the run's Creator `application/json` with `Content-Disposition: attachment; filename=<runId>-report.json`, `Cache-Control: no-store` and the body `{ "report": <Run_Report>, "humanEdits": [<item_edits rows>] }`, and SHALL return 404 with an empty body for every other caller. THE body SHALL hold no copy text.
9. `FR-REP-52` THE stylesheet `src/app/globals.css` SHALL gain `@media print` rules that hide navigation, buttons and the export link, expand every section, avoid page breaks inside table rows, and keep chips and the ladder rung readable without color. A `PrintButton` molecule (client, label by prop) SHALL call `window.print()`.
10. `FR-REP-53` WHEN a run succeeded with a report, THE run page terminal panel SHALL show a link to the Report_Page with `run_page.report_link` in place of `run_page.succeeded_body`. An early-ended run keeps its early-end panel. The key `run_page.succeeded_body` SHALL be removed from the copy schema and file, and every reference replaced, in the same task (OD-REP-7).
11. `FR-REP-54` THE page SHALL have one `h1`, headings in order, tables with captions and `th scope`, and the reached rung marked by `aria-current` (the existing ladder behavior). A chip SHALL carry its meaning in text, not color alone.

### Requirement 8: Report copy and config

1. `FR-REP-55` THE copy schema SHALL gain these keys, all committed `null` except where the owner already wrote a text:

   | Key | Class |
   | --- | --- |
   | `report.heading`, `report.nav_draft`, `report.nav_dropped`, `report.nav_evidence`, `report.nav_log`, `report.nav_edits` | Drafted_Chrome_Key |
   | `report.section_framework`, `report.section_existing_scales`, `report.section_theory`, `report.section_items`, `report.section_reserve`, `report.section_dropped`, `report.section_panel`, `report.section_structural`, `report.section_rehearsal`, `report.section_decisions`, `report.section_questions`, `report.section_models`, `report.section_config`, `report.section_edits` | Drafted_Chrome_Key |
   | `report.label_ai_written`, `report.print_button`, `report.export_link`, `report.unavailable`, `report.back_to_run` | Drafted_Chrome_Key |
   | `report.not_computed` | Drafted_Chrome_Key |
   | `report.scale_note_label`, `report.followed_brief_label`, `report.framework_revised_note` (labels for the literature fields `existingScales[].note`, `resolution.followedBrief` with its `rationale`, and `framework.revisedAfterTheory`; committed `null`, the owner approves the text) | Drafted_Chrome_Key |
   | `report.no_existing_scales`, `report.no_dropped_items`, `report.rehearsal_skipped`, `report.no_edits`, `report.empty_search_note` | Owner_Wording_Key |
   | `report.table_*` column headings (one key per column, listed in design.md) | Drafted_Chrome_Key |
   | `run_page.report_link` | Drafted_Chrome_Key |
   | `pipeline_run.failed_report_no_items` | Owner_Wording_Key |

   THE runtime schema SHALL gain `ui.report_decimals` (positive integer, Null_Config_Key).
2. `FR-REP-56` NO Drafted_Chrome_Key text SHALL be invented by an agent. The draft texts are shown to the owner at gate task 6.1 and written after approval; until then the keys stay `null` and a page that needs one stops with the `ConfigError` that names the key.

### Requirement 9: Wiring, tests and documents (reporter and report page)

1. `FR-REP-57` THE pipeline tests that ran the `reporter` stub SHALL use `stubReporterVariant` in `src/pipeline/stages/test-variants.ts`, which completes with a `reporterOutputSchema` fixture labeled TEST ONLY and writes no scale. THE `reporter` input schema in the registry SHALL be `simulationOutputSchema`; the file `src/pipeline/stages/reporter.ts` SHALL stop importing `stub-common`.
2. `FR-REP-58` THE tests SHALL use an in-memory Report_Source, a fake attacher, TEST ONLY fixtures and the TEST ONLY config helpers (`src/lib/config/__tests__/fixtures.ts`). No unit test SHALL touch the network, a real key or a committed file of `app-config/`. One integration test (`npm run test:integration`) SHALL run the real loader and the real Attach_RPC against the local Supabase stack.
3. `FR-REP-59` THE documents `.kiro/steering/structure.md` (reporter and report rows, `src/lib/report/`, `src/lib/review/`), `.kiro/steering/psychometrics-screening.md` (reporter built, tier rule), `.kiro/steering/supabase-database.md` (SC-REP1), `.kiro/steering/ui-components.md` (report and review components, the ui-shell Requirement 10.5 note), `app-config/README.md` (new keys) and `src/agents/README.md` SHALL be updated in the task that changes what they describe.

### Requirement 10: The Review_Page (PRD FR-REV-1, FR-REV-2)

1. `FR-REV-01` WHEN the signed-in Creator opens `/dashboard/scales/[id]` for a scale whose `status` is `draft`, THE page SHALL show the Review_Page. The Session_Client under RLS is the owner check; another user's scale stays "not found". For `published` and `archived` scales the existing read-only view and share controls SHALL stay as they are. The draft branch SHALL not read `data_policy` as required (it is null).
2. `FR-REV-02` THE Review_Page header SHALL show the scale name, the tier badge, a link to the Report_Page (`review.report_link`, shown when `pipeline_run_id` is set and the run's report exists), `screening_draft_disclaimer`, `business_disclaimer` for a Business scale, and the Tier_Note when an Edited_Item or Added_Item exists.
3. `FR-REV-03` THE Review_Page SHALL mark every Edited_Item with `review.edited_label` and every Added_Item with `review.added_label`, from the `item_edits` of the scale. WHEN no `item_edits` row exists the item SHALL carry no label.
4. `FR-REV-04` THE read-only scale page SHALL also show `review.edited_label` and `review.added_label` for a published or archived scale, so the label survives publish (`ScaleDetail` gains an optional `editedItemIds` and `addedItemIds`).
5. `FR-REV-05` THE Review_Page SHALL show no control to request a rewrite of an item (OD-REV-2, roadmap). The write-up names this gap against PRD FR-REV-1.

### Requirement 11: Edit, delete and rename (PRD FR-REV-1)

1. `FR-REV-06` WHEN the Creator saves the Item_Edit_Form, `editItemText` SHALL update `scales.items` through the Session_Client, changing only that item's `text`; every other key of every item, the item count and the order SHALL stay equal.
2. `FR-REV-07` IF the new text is empty after trimming, THEN `editItemText` SHALL refuse with code `edit_empty`; IF it is longer than `review.max_item_chars` (counted in Unicode code points), with `edit_too_long`; IF the item id is not in the scale, with `edit_unknown_item`. A refusal SHALL write nothing. The text SHALL be stored trimmed.
3. `FR-REV-08` WHEN the Creator confirms a delete, `deleteItem` SHALL remove exactly that item and keep the order of the rest.
4. `FR-REV-09` WHEN the Creator saves the Rename_Form, `renameScale` SHALL update `name` only. An empty name (after trimming) SHALL be refused with `rename_empty`, a name longer than `review.max_name_chars` with `rename_too_long`.
5. `FR-REV-10` NO Review_Action SHALL write `validity_tier`, `response_count`, `pipeline_run_id`, `source_type`, `creator_id` or `item_edits`. THE update object SHALL be built from a closed list of column names (test).
6. `FR-REV-11` EVERY Review_Action SHALL re-check on the server that the id is a UUID, that the scale is readable by the caller and `draft`, and SHALL map any RLS, trigger or constraint refusal to the code `save_error`. A thrown database error message SHALL never reach the client.
7. `FR-REV-12` EVERY item or name update SHALL carry the Concurrency_Token: the update filter includes `.eq("updated_at", <raw string read with the scale>)` and `.eq("status", "draft")`; zero updated rows SHALL return code `save_conflict`.
8. `FR-REV-13` THE helpers `replaceItemText`, `removeItem`, `dimensionCounts` and `addItem` SHALL be pure functions in `src/lib/review/items.ts` with the properties of design.md (they change only what their name says; counts sum to the item count).
9. `FR-REV-14` WHEN a delete leaves a dimension with fewer items than `content_panel.min_items_per_dimension`, THE page SHALL show the Dimension_Minimum_Warning with the dimension name, the count and the minimum (template, numbers through `MonoNumber`) and SHALL still allow the delete (OD-REV-3). THE warning SHALL also show whenever the draft is rendered with such a dimension.

### Requirement 12: Reserve items (OD-REV-4; built only when the owner answers yes)

1. `FR-REV-15` WHEN OD-REV-4 is yes, THE Review_Page SHALL list the Reserve_Items of the stored Run_Report read-only, each with an "add to scale" control (`review.add_reserve_button`).
2. `FR-REV-16` `addReserveItem` SHALL take only the Item_Id from the client, SHALL read the item text, dimension and indicator from the stored Run_Report on the server, and SHALL refuse an id that is not a Reserve_Item (`reserve_unknown`), an id already in the scale (`reserve_duplicate`) and a dimension that is not in the scale (`reserve_dimension_missing`). The added item SHALL have `reverse_keyed` `false` and `origin` `ai_reserve`. The database records the addition as an `added` edit.

### Requirement 13: Publish (PRD FR-REV-3)

1. `FR-REV-17` THE Publish_Form SHALL show the data policy that the Creator_Role implies, using the respondent-facing sentence (`consent.data_policy_research` for a Scientist, `consent.data_policy_private` for a Business Creator), the confirmation text `review.policy_confirm` (Owner_Wording_Key) and a checkbox the Creator must tick.
2. `FR-REV-18` WHILE the Creator_Role is Business, THE Publish_Form SHALL offer the choice between `scale.results_hidden` and `scale.results_shown`. FOR a Scientist the form SHALL offer no such choice and `hide_results` SHALL be `false`.
3. `FR-REV-19` WHEN the Creator confirms, `publishScale` SHALL update `data_policy`, `hide_results` and `status` to `published` in one update. THE data policy SHALL be derived on the server from the stored `creator_role` (`research` for `scientist`, `private` for `business`), never from the form.
4. `FR-REV-20` `publishScale` SHALL refuse with a code and write nothing when: the scale has no items (`publish_empty`); a dimension of the scale has no item (`publish_dimension_empty`); the run of the scale is not `succeeded` (`publish_run_not_succeeded`) or the scale has no run; the checkbox is not ticked (`publish_not_confirmed`); the scale is not `draft` (`save_error`).
5. `FR-REV-21` AFTER a successful publish THE page SHALL show the read-only view and the existing share-link controls. A trigger refusal (for example `scales_hide_results_private_only`) SHALL map to `save_error`.
6. `FR-REV-22` THE Review_Page SHALL not offer publish while the draft holds an unsaved edit form open.

### Requirement 14: Honesty and privacy of review

1. `FR-REV-23` A published scale SHALL keep the tier it had at the draft. THE Tier_Note and the edited labels SHALL state that edited items were not screened again; the tier is not lowered (OD-REV-1). The limit SHALL be named in the write-up.
2. `FR-REV-24` THE publish flow SHALL add no field that identifies a respondent, for any Creator_Role (OD-REV-6). Respondents stay anonymous.
3. `FR-REV-25` THE Review_Page and the Review_Actions SHALL contain no diagnostic or validation wording in string literals (FR-REP-41 applies to `src/lib/review/`, `src/components/organisms/Review*`, `PublishForm`, `RenameScaleForm`, `ItemEditRow`, `ReserveItems` and `src/app/actions/scale-review.ts`).
4. `FR-REV-26` AN Item_Edit_Form text entered by the Creator is data: it is rendered as text, never as markup, and never sent to a model.

### Requirement 15: Review copy, config, tests and documents

1. `FR-REV-27` THE copy schema SHALL gain, committed `null`:

   | Key | Class |
   | --- | --- |
   | `review.policy_confirm`, `review.dimension_minimum_warning` (placeholders `{dimension}`, `{count}`, `{minimum}`), `review.tier_note` | Owner_Wording_Key |
   | `review.heading`, `review.edit_button`, `review.save_button`, `review.cancel_button`, `review.delete_button`, `review.delete_confirm`, `review.edited_label`, `review.added_label`, `review.rename_label`, `review.publish_heading`, `review.publish_button`, `review.report_link`, `review.reserve_heading`, `review.add_reserve_button` | Drafted_Chrome_Key |
   | `review.error_save`, `review.error_conflict`, `review.error_edit_empty`, `review.error_edit_too_long`, `review.error_rename_empty`, `review.error_rename_too_long`, `review.error_publish_empty`, `review.error_publish_dimension_empty`, `review.error_publish_run_not_succeeded`, `review.error_publish_not_confirmed`, `review.error_reserve` | Drafted_Chrome_Key |

   THE runtime schema SHALL gain `review.max_item_chars` and `review.max_name_chars` (positive integers, Null_Config_Keys).
2. `FR-REV-28` THE tests SHALL cover: the pure helpers (properties), each Review_Action against a fake Session_Client (every refusal code, the closed column list, the Concurrency_Token), the organisms with TEST ONLY props, the page branch, and a pgTAP file `review_edit_publish.test.sql` that asserts the database contract the actions rely on (design "pgTAP: review contract"). No test SHALL call a model or a real key.
3. `FR-REV-29` THE documents named in FR-REP-59 SHALL also record that ui-shell Requirement 10.5 (read-only scale page) is superseded for drafts.

## Coverage of the draft guidance

| Draft (contekan) | Covered by |
| --- | --- |
| 06 Requirement 1 (stage) | FR-REP-01 to FR-REP-06, FR-REP-23, FR-REP-57 |
| 06 Requirement 2 (Draft_Scale content) | FR-REP-11 to FR-REP-16 |
| 06 Requirement 3 items 1 to 16 (Run_Report content) | FR-REP-24 to FR-REP-38 (item 1 FR-REP-24; 2 FR-REP-10, FR-REP-24; 3 FR-REP-25; 4 FR-REP-25; 5 FR-REP-26; 6 FR-REP-27; 7 FR-REP-28; 8 FR-REP-29; 9 FR-REP-30; 10 FR-REP-31; 11 FR-REP-32; 12 FR-REP-33; 13 FR-REP-34; 14 FR-REP-35; 15 FR-REP-36; 16 FR-REP-37) |
| 06 Requirement 4 (page, 1 to 9) | FR-REP-44 (1), FR-REP-45 (2), FR-REP-47 (3), FR-REP-40 (4), FR-REP-48 (5), FR-REP-40 and FR-REP-41 (6), FR-REP-51 and FR-REP-52 (7), FR-REP-53 (8), FR-REP-50 (9) |
| 06 Requirement 5 (copy) | FR-REP-55, FR-REP-56 |
| 06 attach_run_scale and tier | FR-REP-07 to FR-REP-10, FR-REP-17 to FR-REP-22 |
| 07 Requirement 1 (Review_Page, 1 to 4) | FR-REV-01 to FR-REV-05, FR-REV-15 |
| 07 Requirement 2 (edits, 1 to 6) | FR-REV-06 to FR-REV-14 |
| 07 Requirement 3 (publish, 1 to 6) | FR-REV-17 to FR-REV-22 |
| 07 Requirement 4 (copy) | FR-REV-27 |
| PRD FR-REP-1, -2, -3 | FR-REP-25 to FR-REP-37, FR-REP-28, FR-REP-49 |
| PRD FR-REV-1, -2, -3 | FR-REV-06 to FR-REV-09, FR-REV-05 (rewrite gap), FR-REP-49, FR-REV-17 to FR-REV-19 |
| Added by this spec (not in the drafts) | idempotency index (FR-REP-19), row paging (FR-REP-04), dimension-name mapping (FR-REP-12), Concurrency_Token required (FR-REV-12), draft page crash fix (FR-REV-01), labels on the published view (FR-REV-04), edit history (FR-REP-49), `ui.report_decimals` (FR-REP-48), export at `/report/export` (FR-REP-51) |

## Owner decisions

Nothing below is decided. The recommendation is a suggestion; the owner decides. Every owner value stays `null` until the owner pastes it. The agent suggests no number and fills no key. "Confirm" means the built behavior stands unless the owner overturns it before the task named in "Blocks".

| Id | Decision | Options | Recommendation | Blocks |
| --- | --- | --- | --- | --- |
| OD-REP-1 | Does the reporter call a model | no; yes, for a narrative summary | No (built). More honest, free, cannot invent. Name it in the write-up as a design choice. | confirm only |
| OD-REP-2 | Evidence rule per rung | stage completed with items (built); also S-CVI/Ave meets threshold for rung 1; also all loadings positive for rung 3 | As built. Rung 3 follows OD-SIM-5. | task 1.2 |
| OD-REP-3 | Report export (core-rules open question 4) | JSON + print (built); PDF | JSON + print. | confirm only |
| OD-REP-4 | Report heading and empty-state wording | text | Kiro drafts the headings (Drafted_Chrome_Key), the owner approves; the owner writes the empty-state texts (`report.no_existing_scales`, `report.no_dropped_items`, `report.rehearsal_skipped`, `report.no_edits`, `report.empty_search_note`) and `pipeline_run.failed_report_no_items`. | task 6.1 |
| OD-REP-5 | Draft scale name | from `constructName` (built); Creator types it | From `constructName`; the Creator may rename in review. | confirm only |
| OD-REP-6 | Tier 0 label, screening-draft sentence, diagnosis-word test exception | keep `validity_ladder.draft` and `screening_draft_disclaimer`; new texts; add a test exception for named keys | Keep both existing keys. No test exception is built; add one only if an owner text for a report key needs a blocked term, and then only for that key in `copy-text.test.ts`. | confirm only |
| OD-REP-7 | Replace `run_page.succeeded_body` by `run_page.report_link` (the old key is removed) | replace; keep both | Replace. The old text says results cannot be viewed, which would be false. | task 6.1, task 9.5 |
| OD-REP-8 | `ui.report_decimals` | positive integer | Owner's value; display only. | task 6.2 |
| OD-REV-1 | Tier after a human edit | stay, label "changed after screening" (built); lower to 0 | Stay, with the label and the Tier_Note. Lowering needs a new service-role RPC. State the limit in the report and the write-up. | confirm only |
| OD-REV-2 | Ask the committee to rewrite one item | build now; roadmap | Roadmap. It needs a new run kind. No control is shown (FR-REV-05). | confirm only |
| OD-REV-3 | Delete below the dimension minimum, and publish with an empty dimension | warn and allow (built), refuse at zero items; block below the minimum | Warn and allow; refuse only an empty dimension at publish. A dimension with no item cannot be removed in this spec (shortcut; upgrade: a `removeDimension` action). | confirm only |
| OD-REV-4 | Show Reserve_Items for swapping | yes; no | Yes, because the structural spec stores the reserve list. If the owner says no, task 12 is skipped and FR-REV-15, FR-REV-16 do not apply. | task 12 |
| OD-REV-5 | Wording of `review.policy_confirm` | text | The owner writes it; it is a promise about respondents' data. | task 6.1 |
| OD-REV-6 | Respondent identification for Business scales (core-rules open question 7) | anonymous for all roles (built); employee id | Anonymous. This spec adds no identification field. | confirm only |
| OD-REV-7 | Wording of `review.dimension_minimum_warning` and `review.tier_note` | text | The owner writes both. | task 6.1 |
| OD-REV-8 | `review.max_item_chars`, `review.max_name_chars` | positive integers | Owner's values. | task 6.2 |
| OD-REV-9 | Concurrency_Token on every update | required (built); none | Required. A stale tab cannot overwrite a newer edit. | confirm only |

## Before a live run

### Keys to fill

| Key | File | State |
| --- | --- | --- |
| `report.*` Owner_Wording_Keys (five) and `pipeline_run.failed_report_no_items` | `copy-text.yaml` | new, `null`, owner writes |
| `report.*` Drafted_Chrome_Keys, `run_page.report_link` | `copy-text.yaml` | new, `null`, owner approves drafts |
| `review.policy_confirm`, `review.dimension_minimum_warning`, `review.tier_note` | `copy-text.yaml` | new, `null`, owner writes |
| `review.*` Drafted_Chrome_Keys | `copy-text.yaml` | new, `null`, owner approves drafts |
| `ui.report_decimals`, `review.max_item_chars`, `review.max_name_chars` | `pipeline-runtime.yaml` | new, `null` |
| Every key of the earlier specs a run needs | all files | see the earlier specs |

### Not verified

- The field names of `structuralOutputSchema` and `simulationOutputSchema` are now copied from the structural-and-rehearsal design (checked 3 Dec 2026; the code does not exist yet, task 1.1 re-reads it); the Pool_Record accessor for language flags and panel verdicts (item-pool code does not exist yet). Task 1.1 re-reads them.
- Whether the Next.js 16 `Content-Disposition` response from a route handler is shown by the browser as a download in the owner's browser (standard behavior, not run here).
- The size of a Run_Report for a large run against any column limit: `stage_results.metrics` is `jsonb` with no limit, but the size was not measured.
- Print layout in a real browser; the print rules are tested as CSS text only.
