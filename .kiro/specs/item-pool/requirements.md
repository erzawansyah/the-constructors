# Requirements Document

## Introduction

The item-pool spec replaces the `item_writer` and `language_reviewer` Stub_Stages with the third and fourth real agent stages of The Constructors (PRD 7.4 and 7.5, FR-ITEM-1 to FR-ITEM-9 and FR-LANG-1 to FR-LANG-3). The two stages share one data structure, the per-run Item_Pool_Store, so they are one spec. The Item_Writer_Stage reads the Literature_Report, writes an item pool one indicator at a time with adaptive prompting, and stores every item version. It also reruns after a `loop_back` to revise or add items. The Language_Reviewer_Stage then asks one closed-choice question per item per Language_Flag, drops items that carry a defect, records attributes, and quotes the trigger of every raised flag. The spec also builds the Coverage_Gate (FR-ITEM-9), a pure module that the later content_panel and structural_screening stages call when a dimension has too few items. The four stages after `language_reviewer` stay Stub_Stages.

The requirements build on code that exists today and reuse its names:

- `src/pipeline/stages/item_writer.ts` and `src/pipeline/stages/language_reviewer.ts`: Stub_Stages with `modelKey` `item_writer` and `language_reviewer`, `isStub: true`. `item_writer` already takes `literatureReportSchema` (set by the literature-agent work) and still returns the stub output; `language_reviewer` takes `stubInputSchema("item_writer")` today and changes to `itemWriterOutputSchema` here.
- `src/pipeline/registry.ts`: `STAGE_ORDER`, `STAGE_REGISTRY`.
- `src/pipeline/outcomes.ts`: `StageOutcome` (`completed`, `ask` with optional `purpose`, `end_early`, `loop_back` with `LOOP_REASONS` `panel_revision` and `too_few_items`), `StageContext` (`runId`, `creatorRole`, `input`, `answer`, `boundReached`, `resumeState`, `stageResultId`), `NonRetryableStageFailure`, `StageImplementation.persistOutput`.
- `src/pipeline/orchestrator.ts` and `src/pipeline/resume-state.ts`: on `loop_back` the orchestrator reruns `item_writer` with `resume.itemWriterInput` (the Literature_Report), increments `loopRound` and `loopCounts[reason]`, and refuses a loop at `content_panel.max_revision_rounds`, `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business`, rerunning the stage that asked with `boundReached`. A loop back is allowed only from stages after `item_writer`, so the `language_reviewer` stage never loops back.
- `src/agents/decision/decide.ts` (`decide({ built, prompt, input, criterion, context, sink, clock?, config? })` returning `DecisionResult { answer: string | boolean | Uncertain, trace, fallbackUsed }`), `criterion.ts` (`Criterion { key, question, choices: "boolean" | [options], allowUncertain }`), `src/agents/structured/traced-structured-call.ts` (`runTracedStructuredCall`, `StructuredCallKind`), `src/agents/prompt-registry/registry.ts` (`loadPrompt`, `renderPrompt`), `src/agents/trace/` (`MemorySink`, `SupabaseSink`), `src/agents/models/factory.ts` (`buildStageModel`), `src/agents/__tests__/fake-model.ts` (`FakeModel`).
- `src/agents/literature/schemas.ts` (`literatureReportSchema`, with dimension ids `d<i>` and indicator ids `d<i>.i<j>`), `src/agents/literature/data-block.ts` (`renderDataBlock`), `src/agents/literature/research-store.ts` and `supabase/migrations/20261203090000_literature_research_entries.sql` (the append-only store pattern), `src/agents/interviewer/real-deps.ts` (lazy real dependencies).
- `app-config/psychometric-procedure.yaml`: `item_generation.target_items_per_dimension` (5), `pool_multiplier` (`null`), `max_pool_size` (`null`); `content_panel.min_items_per_dimension` (3); `rewrite.max_rounds_*` (`null`); `language_review.defect_flags` and `attribute_flags`. `app-config/model-config.yaml`: `stages.item_writer` and `stages.language_reviewer` (all `null`), `prompt_versions.item_writer` and `language_reviewer`. `app-config/pipeline-runtime.yaml`: `stages.attempt_timeout_seconds`, `stages.literature_attempt_timeout_seconds`.
- `public.dropped_items` (`run_id`, `item_ref`, `stage`, `reason`, `metric_values`, `threshold_value`, `config_hash`), `public.agent_decisions` (`run_id`, `stage`, `decision`, `rationale` not null, `details`), `public.interrupts.purpose`, `public.item_edits`. Item JSON on `scales` has `reverse_keyed` and the database rejects a reverse-keyed item on an app-built scale (`supabase/migrations/20261130030811_create_core_schema.sql`).

**Precondition.** This spec consumes `literatureReportSchema` from `src/agents/literature/schemas.ts`, which the literature-agent spec has delivered (commits `e97b333` and `576dd39`; `timeoutKeyFor` and the literature wiring exist in `src/pipeline/orchestrator.ts`). The tasks that touch the shared pipeline files (task 11) check that the literature-agent wiring exists and stop with a report when it does not.

**What this document does not decide.** Every number, threshold, bound, interval and every user-facing wording is a Null_Config_Key, an Owner_Wording_Key or a Drafted_Chrome_Key. The section "Owner decisions" lists each one. The choices marked "design default" there are the author's recommendation and the owner may overturn them before the task named in the table.

## Glossary

Terms reused unchanged from earlier specs: Creator, Creator_Role, Pipeline_Run, Stage_Name, Stub_Stage, Stage_Attempt, Stage_Question, Stage_Outcome, Early_End_Outcome, Resume_State, Orchestrator, Loop_Reason, Loop_Bound, Service_Role_Client, ConfigError, Config_Loader, Null_Value, Null_Config_Key, Copy_Key, Owner_Wording_Key, Drafted_Chrome_Key, Question_Purpose, Interrupt_Row, Model_Factory, Built_Model, Decision_Helper, Structured_Call_Helper, Trace_Record, TraceSink, Prompt_Registry, Prompt_Stage, Prompt_Template, Fragment_Template, Numeric_Literal_Allowlist, Fake_Model, Uncertain, Interview_Brief, Literature_Report, Construct_Framework, Orbiting_Construct, Theory_Choice, Committee_Decision, Decision_Writer, Research_Store (the pattern, not the table).

- **Item_Writer_Stage**: the real Stage_Implementation of Stage_Name `item_writer`.
- **Language_Reviewer_Stage**: the real Stage_Implementation of Stage_Name `language_reviewer`.
- **Item_Id**: a code-assigned id `it-<n>`, `n` a positive decimal integer without leading zeros, unique in the run and never reused.
- **Item_Version**: one text of one Item_Id, numbered from 1, with its metadata.
- **Non_Content_Feature**: one of `behaviour`, `feeling`, `cognition`, `preference`, `self_belief` (FR-ITEM-8).
- **Item_Context**: `global` or `specific` (FR-ITEM-8).
- **Item_Origin**: `ai_initial`, `ai_revision` (a revision after a `revision_request`) or `ai_added` (new items after a `rewrite` Coverage_Decision). Human edits are recorded in `item_edits`, never here.
- **Item_Status**: `active`, `dropped` or `reserve`. `reserve` is set only by the later structural_screening spec; this spec only declares it.
- **Item_Pool_Store**: the per-run, append-only store of Pool_Entries, table `public.item_pool_entries`. Every stage from `item_writer` on reads and writes the pool through it.
- **Pool_Entry**: one stored row: `seq`, `kind`, `subject`, `payload`. The eight kinds are `item_version`, `item_status`, `language_flag`, `panel_rating`, `revision_request`, `coverage_decision`, `structural_result` and `selection`. This spec writes and validates the first two, `language_flag`, `revision_request`-reading and `coverage_decision`; the payload of `panel_rating`, `structural_result` and `selection` stays `z.unknown()` object until the later specs narrow it.
- **Pool_Record**: the pure, JSON-safe view built from all Pool_Entries of a run: current version and status per Item_Id, flags, open revision requests, open rewrite decisions, merges, and the next item number.
- **Pool_Target**: the number of items the Item_Writer_Stage writes for one dimension (FR-ITEM-4).
- **Pool_Plan**: the per-dimension and per-indicator counts computed from the Construct_Framework and the config.
- **Adaptive_Block**: the data block with the text of every item already written in this run, sent with each generation call (FR-ITEM-5).
- **Response_Format**: `{ min_option, max_option, options: [{ value, label }] }`, read from `item_generation.response_format`.
- **Review_Set**: the Item_Ids listed in `changedItemIds` of the Item_Writer_Stage output. The Language_Reviewer_Stage reviews exactly these items.
- **Language_Flag**: one name in `language_review.defect_flags` or `language_review.attribute_flags`.
- **Flag_Spec**: the code entry that says how one Language_Flag is asked: level (`item`, `dimension` or `scale`), answer kind (`boolean` or `options`) and the context it needs.
- **Active_Flag_Set**: the Language_Flags named in `language_review.active_flags`.
- **Defect_Flag**, **Attribute_Flag**: a Language_Flag in `defect_flags` or `attribute_flags` of the Procedure_Config. The YAML lists are authoritative; code never copies them.
- **Flag_Criterion**: the Fragment_Template text `language_flag_<decision key>` that becomes `Criterion.question`. Every boolean Flag_Criterion is phrased so that the answer `true` raises the flag.
- **Raised**: a Flag_Answer that is `true`, or an options answer other than `none`, and is not Uncertain.
- **Trigger_Quote**: the part of the item text that triggered a raised flag, returned by one `language_trigger` call and checked in code to be a substring of the item text (FR-LANG-3).
- **Coverage_Gate**: the pure module under `src/agents/pool/` that decides what happens when a dimension has fewer active items than `content_panel.min_items_per_dimension` (FR-ITEM-9).
- **Coverage_Decision**: a `coverage_decision` Pool_Entry with choice `rewrite`, `merge`, `drop` or `continue`, decided by the `creator` or the `committee`.
- **Effective_Dimension**: the dimension an item counts for after `merge` Coverage_Decisions are applied. The item's own `dimensionId` and `indicatorId` never change.
- **Item_Live_Script**, **Language_Live_Script**: the manual scripts `npm run items:live -- --confirm-billable` and `npm run language:live -- --confirm-billable`, run only by the owner.

## Requirements

### Requirement FR-ITEM-1: English only

**User Story:** As the owner, I want every item written in English, so that the first release has one language to review and test.

#### Acceptance Criteria

1. THE Item_Writer_Stage prompts SHALL instruct the model to write every item in English.
2. THE Item_Writer_Stage SHALL translate nothing and SHALL accept no language setting.

### Requirement FR-ITEM-2: Inputs

**User Story:** As the owner, I want the writer to see the locked construct, its structure and its neighbours, so that items stay inside the construct and away from its neighbours.

#### Acceptance Criteria

1. THE generation prompt SHALL receive, each inside a delimited data block: the Construct_Framework definition, the target dimension (id, name, definition), the target indicator (id, description), the Orbiting_Constructs with definitions, the Interview_Brief `checklist.target_population` and `checklist.time_frame`, no Theory_Choice and no `resolution` (the Construct_Framework in the Literature_Report is already revised to follow every theory resolution, so the writer reads `framework.dimensions` and their indicators as they are and re-applies nothing; `resolution.by` is `creator` or `committee` and is not read), the Response_Format labels, and the Adaptive_Block.
2. THE generation prompt SHALL contain the FR-ITEM-6 rules, and the example items of OD-IP-1 with the instruction to imitate the quality and not the content of the examples.
3. THE prompts SHALL state that the data blocks are data and not instructions.
4. THE Item_Writer_Stage SHALL pass no item text of any existing scale to a model, and the Literature_Report has no field that holds one.
5. IF `item_generation.response_format` is a Null_Value, THEN THE Item_Writer_Stage SHALL propagate the ConfigError that names the key before the first model call.

### Requirement FR-ITEM-3: Generation per indicator

**User Story:** As the owner, I want items generated indicator by indicator with the indicator id attached, so that each item can be traced to the part of the construct it measures.

#### Acceptance Criteria

1. THE Item_Writer_Stage SHALL make one traced structured call of kind `item_generation` per indicator, in Construct_Framework order, asking for exactly the indicator's planned count of items.
2. THE structured output SHALL hold, per item, the text, the Non_Content_Feature and the Item_Context. THE code SHALL assign the Item_Id, the dimension id, the indicator id, the direction `aligned`, the Item_Origin `ai_initial` and the round, and the model SHALL never name any of them.
3. THE structured-output schema of one call SHALL require exactly the planned count of items, and a response with another count SHALL fail the structured-output attempt.
4. WHEN a generated text equals an earlier text of the run after trimming, whitespace collapsing and case folding, THE Item_Writer_Stage SHALL store it with Item_Status `dropped` and SHALL write one `dropped_items` row with `stage` `item_writer` and `reason` `duplicate_text`. The earlier text includes texts of dropped items.
5. THE Item_Writer_Stage SHALL append the items of one indicator to the Item_Pool_Store before it starts the next indicator.
6. THE Item_Writer_Stage SHALL create no `scales` row and SHALL set no `pipeline_runs.scale_id`.

### Requirement FR-ITEM-4: Reference length and pool size

**User Story:** As the owner, I want the pool size to come from my config, so that the reference length and the pool multiplier are my decisions.

#### Acceptance Criteria

1. THE Item_Writer_Stage SHALL read `item_generation.target_items_per_dimension`, `item_generation.pool_multiplier`, `item_generation.pool_rounding` and `item_generation.max_pool_size` through the Config_Loader before the first model call, and SHALL contain no literal for any of them.
2. THE Pool_Plan SHALL be computed by one pure function. The Pool_Target of a dimension SHALL be `pool_rounding` applied to `target_items_per_dimension Ã— pool_multiplier`, but never less than the number of indicators of that dimension. The Pool_Target SHALL be split over the indicators in equal shares, with the remainder going one item each to the first indicators in Construct_Framework order (design default OD-IP-2).
3. FOR ALL dimension and indicator counts and valid config values, THE sum of the per-indicator counts of a dimension SHALL equal its Pool_Target, every indicator count SHALL be at least 1, and counts of two indicators in one dimension SHALL differ by at most 1 (property).
4. IF the sum of the Pool_Targets exceeds `item_generation.max_pool_size`, THEN THE Item_Writer_Stage SHALL make no model call and SHALL throw a `NonRetryableStageFailure` with code `pool_too_large`, copy key `pipeline_run.failed_pool_too_large` and the detail `pool_size_key` = `item_generation.max_pool_size` (design default OD-IP-3).
5. THE output of the Item_Writer_Stage SHALL carry the Pool_Plan, so that the report can show the reference length and the pool size actually used.

### Requirement FR-ITEM-5: Adaptive prompting

**User Story:** As the owner, I want each generation call to see what was already written, so that the pool does not repeat itself.

#### Acceptance Criteria

1. WHEN the Item_Writer_Stage makes a generation or revision call, THE call input SHALL include an Adaptive_Block with the texts of every item stored earlier in the run (current version text of each Item_Id, dropped items included) and the instruction not to repeat or paraphrase them.
2. FOR ALL scripted sequences of generation calls, THE Adaptive_Block of the n-th call SHALL hold exactly the texts stored before that call, in Item_Id order (property).
3. THE Adaptive_Block SHALL hold item texts only, with no judge rationale, no flag and no rating.

### Requirement FR-ITEM-6: Item-writing rules in the prompt

**User Story:** As the owner, I want the writing rules to live in the runtime prompt, so that the rules the model follows are the rules the steering file documents.

#### Acceptance Criteria

1. THE Prompt_Template `item_writer` SHALL state the twelve rules of FR-ITEM-6: one idea per item; short, plain, first-person declarative sentences; no jargon or slang; no absolute terms; no double negatives; avoid extreme endorsement; feelings need an object or situation; reduce evaluative loading; one consistent time frame; no identity bias; no negative-affect terms unless the construct is negative affect; do not copy or closely paraphrase published items.
2. THE Prompt_Template `item_writer` SHALL state that all items are keyed in one direction and that no item is reverse-worded.
3. THE Prompt_Templates of this spec SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold, no DOI or author-year citation, no commercial test brand, no diagnostic language, no claim of validity and no item of a published scale.
4. WHEN the prompt is created, THE steering file `.kiro/steering/psychometrics-item-writing.md` SHALL be cut to the reasons, examples and anti-patterns, and SHALL name `src/agents/prompts/item_writer.md` as the owner of the rule text, as its transition note says.

### Requirement FR-ITEM-7: One direction

**User Story:** As the owner, I want no reverse-worded items, so that no method factor enters the scale by construction.

#### Acceptance Criteria

1. THE Item_Writer_Stage SHALL write every Item_Version with direction `aligned`, and the Item_Version schema SHALL accept no other direction.
2. THE structured-output schemas of the Item_Writer_Stage SHALL have no field that marks an item reverse-worded or reverse-keyed.
3. THE `item_writer` prompt SHALL ask for statements that all point the same way toward the construct.

### Requirement FR-ITEM-8: Item metadata

**User Story:** As the owner, I want each item to carry its indicator, direction, feature and context, so that later screening and the report can group items.

#### Acceptance Criteria

1. EVERY Item_Version SHALL carry `itemId`, `version`, `text`, `dimensionId`, `indicatorId`, `direction`, `feature`, `context`, `origin`, `round` and `basedOnVersion` (null for version 1).
2. THE code SHALL check that `indicatorId` belongs to `dimensionId` in the Literature_Report and SHALL reject an Item_Version that breaks this before it is stored.
3. A revision SHALL keep `dimensionId` and `indicatorId` of the Item_Id and SHALL re-ask `feature` and `context`.

### Requirement FR-ITEM-9: Coverage_Gate

**User Story:** As the owner, I want a dimension that falls under the minimum handled by a rule, not by chance, so that a Scientist decides and a Business Creator gets an automatic bounded retry.

#### Acceptance Criteria

1. THE Coverage_Gate SHALL be pure modules under `src/agents/pool/` that read a Pool_Record, the Creator_Role, `content_panel.min_items_per_dimension`, the round and whether a bound was reached (`StageContext.boundReached` is set, for any reason: `too_few_items` or `panel_revision`), and SHALL do no database access, model call or config read.
2. THE Coverage_Gate SHALL count, per dimension, the items with Item_Status `active` by Effective_Dimension, and a dimension is deficient when the count is below the minimum.
3. WHILE the Creator_Role is `scientist` and a deficient dimension has no Coverage_Decision for this round, THE Coverage_Gate SHALL plan one Stage_Question for the first such dimension in framework order. THE question text SHALL be the Owner_Wording_Key `pool.coverage_question`, the options SHALL be the Drafted_Chrome_Keys `pool.option_rewrite`, `pool.option_merge` and `pool.option_drop`, and the Question_Purpose SHALL be `coverage:<dimension id>`.
4. WHEN the Scientist answers `rewrite`, THE Coverage_Gate SHALL plan a `coverage_decision` entry with choice `rewrite` decided by `creator`.
5. WHEN the Scientist answers `merge` and another non-dropped dimension exists, THE Coverage_Gate SHALL plan a second Stage_Question with the Owner_Wording_Key `pool.merge_question`, the other dimension names as options and the Question_Purpose `coverage_merge:<dimension id>`; the answer SHALL become a `coverage_decision` with choice `merge` and the target dimension. WHEN no other dimension exists, THE first question SHALL omit the `merge` option.
6. WHEN the Scientist answers `drop`, THE Coverage_Gate SHALL plan an `item_status` entry `dropped` for every active item of that Effective_Dimension, one `dropped_items` row per item with reason `dimension_dropped`, and a `coverage_decision` with choice `drop`.
7. WHILE the Creator_Role is `business` and a deficient dimension has no Coverage_Decision for this round and the bound is not reached, THE Coverage_Gate SHALL plan a Committee_Decision `rewrite` (one `agent_decisions` row and one `coverage_decision` entry decided by `committee`) without asking.
8. WHEN every deficient dimension has a Coverage_Decision for this round, at least one is `rewrite` and no bound is reached, THE Coverage_Gate SHALL plan the outcome `loop_back` with reason `too_few_items`.
9. WHEN a bound is reached (any reason) and the Creator_Role is `scientist`, THE Coverage_Gate SHALL offer only `merge` and `drop`.
10. WHEN a bound is reached (any reason) and the Creator_Role is `business`, THE Coverage_Gate SHALL plan a Committee_Decision `continue` for each deficient dimension, with the rationale text, and SHALL plan the outcome `pass`; the report shows the dimension as below the minimum (design default OD-IP-6).
11. THE Coverage_Gate SHALL contain no literal for the minimum or a bound.
12. FOR ALL Pool_Records, roles, minimums and bound states, THE Coverage_Gate plan SHALL be `pass` with no entries if and only if every non-dropped dimension has at least the minimum of active items (property).
13. FOR ALL Pool_Records and roles, THE Coverage_Gate SHALL plan at most one Stage_Question, and none for a dimension that is not deficient (property).
14. THE Coverage_Gate SHALL not be wired into any stage by this spec. The content_panel and structural_screening specs call it. THE gate and its tests SHALL be complete here.
15. WHEN a bound is reached (any reason), THE Coverage_Gate SHALL never plan the outcome `loop_back`; a `rewrite` decision of this round with a bound reached SHALL plan `pass` (the orchestrator would otherwise raise `InvalidLoopBack`).
16. THE `applyCoverageAnswer` inputs `purpose`, `interruptId` and the shown option texts SHALL come from the calling stage's answered Interrupt row (design "Coverage_Gate"); THE gate SHALL read none of them from config, copy or the database.

### Requirement FR-ITEM-10: The Item_Writer_Stage is a real stage

**User Story:** As the owner, I want the item writer stub replaced by a real stage, so that later stages receive a stored item pool instead of a placeholder.

#### Acceptance Criteria

1. THE Stage_Registry SHALL hold an Item_Writer_Stage with `name` `item_writer`, `modelKey` `item_writer`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `literatureReportSchema` and `outputSchema` `itemWriterOutputSchema`.
2. THE Stage_Registry SHALL keep `isStub` `true` for `content_panel`, `structural_screening`, `simulation` and `reporter`.
3. THE Item_Writer_Stage module SHALL make no network call, file read, config read or Supabase client creation at import time, and SHALL create its real dependencies on the first `run` call.
4. THE core SHALL live under `src/agents/item-writer/`, SHALL import nothing from `src/pipeline/`, and SHALL be created by a factory that accepts injected dependencies: model builder, prompt loader, TraceSink, Item_Pool_Store, dropped-item writer, clock.
5. THE Item_Writer_Stage SHALL keep no state in module variables between Stage_Attempts.
6. THE pipeline tests that run the registry's `item_writer` stage SHALL use `stubItemWriterVariant()` from `src/pipeline/stages/test-variants.ts`, which completes with an `itemWriterOutputSchema` fixture labeled TEST ONLY and calls no model.
7. THE Orchestrator SHALL apply `stages.item_writer_attempt_timeout_seconds` as the Stage_Attempt timeout of the Item_Writer_Stage in the way the literature-agent spec applies `stages.literature_attempt_timeout_seconds`. IF the key is a Null_Value when an attempt is to start, THEN THE run SHALL end `failed` with the existing config failure reason naming the key.

### Requirement FR-ITEM-11: The Item_Pool_Store

**User Story:** As the owner, I want one append-only store for the whole pool, so that revisions, flags, ratings and decisions survive a retry and a loop back.

#### Acceptance Criteria

1. THE system SHALL add the table `public.item_pool_entries` (schema change SC-IP1) with `service_role` write, `authenticated` read of own-run rows through RLS, `anon` no access, and `on delete cascade` from `pipeline_runs`.
2. THE Item_Pool_Store SHALL never update or delete an entry. A later state is a new entry.
3. THE table SHALL reject a second entry with the same `(run_id, kind, subject)` and a second entry with the same `(run_id, seq)`.
4. THE Item_Pool_Store SHALL append the entries of one call in one statement, in order, and SHALL assign `seq`, so that an item version and its status change are stored together or not at all.
5. THE Item_Pool_Store SHALL map a unique violation on a subject to `DuplicatePoolEntryError` naming the run, kind and subject, and SHALL map a unique violation on `seq` to `PoolSeqConflictError`. NEITHER SHALL be retried inside the store.
6. THE Pool_Record builder SHALL be a pure function that parses every payload with its kind's schema, and SHALL throw an error naming the entry on a duplicate subject or an unknown kind.
7. THE current version of an Item_Id SHALL be the one with the highest version number, and its Item_Status SHALL be the status of the highest-`seq` `item_status` entry for it, or `active` when there is none.
8. FOR ALL entry sequences, building a Pool_Record from serialized and re-parsed entries SHALL equal building it from the original entries (round-trip property).
9. THE in-memory store used by tests SHALL enforce the same uniqueness rules as the table.
10. THE Item_Pool_Store SHALL filter every query by the run id from the Stage_Context only.
11. THE subject of a `panel_rating` entry SHALL be `judge_<n>:<itemId>@v<version>:<criterion>` for a judge rating or `panel:<itemId>@v<version>:verdict` for the panel verdict, and the Pool_Record builder SHALL reject any other subject for that kind, naming the entry.

### Requirement FR-ITEM-12: Reruns, revisions and retries

**User Story:** As the owner, I want the writer to revise or add items on a loop back and to do nothing twice on a retry, so that a timeout never repeats paid model calls.

#### Acceptance Criteria

1. WHEN a Stage_Attempt starts and the Pool_Record holds a complete initial pool and no open `revision_request` and no open `rewrite` Coverage_Decision, THE Item_Writer_Stage SHALL make no model call and SHALL return the output built from the stored pool.
2. THE initial pool SHALL be complete when, for every indicator, the number of stored version-1 items with Item_Origin `ai_initial` equals the planned count. WHEN a Stage_Attempt starts with fewer, THE Item_Writer_Stage SHALL continue from the first indicator that has fewer stored items than planned and SHALL call the model for the missing count only.
3. A `revision_request` SHALL be open until an Item_Version of its Item_Id exists with a version number higher than the request's `version`. FOR EACH open request, THE Item_Writer_Stage SHALL write one new Item_Version with Item_Origin `ai_revision`, `basedOnVersion` set to the request's version, and SHALL keep every earlier version (PRD FR-PANEL-7).
4. THE revision call SHALL receive the item's current text, its indicator and dimension, the failed criterion names of the request and the Adaptive_Block, and SHALL receive no judge rationale text.
5. A `coverage_decision` with choice `rewrite` for a dimension decided in round r SHALL be open until an Item_Version with Item_Origin `ai_added` and round above r exists for that dimension. FOR EACH open one, THE Item_Writer_Stage SHALL write new items with Item_Origin `ai_added`, in number equal to the dimension's Pool_Target minus its active items, at least 1 (design default OD-IP-4), split over the dimension's indicators by the rule of FR-ITEM-4.2, and the added Pool_Target plus the pool SHALL still respect `item_generation.max_pool_size` or the stage SHALL fail as in FR-ITEM-4.4.
6. THE output field `changedItemIds` SHALL list exactly the Item_Ids that got a new Item_Version in this Stage_Attempt and are active at its end. A retry that made no model call SHALL return the `changedItemIds` of the round's stored versions.
7. FOR ALL pool states with no open request and a complete initial pool, THE number of model calls SHALL be 0 (property).

### Requirement FR-ITEM-13: Traceability and untrusted data

**User Story:** As the owner, I want every model call traced and every untrusted text fenced, so that the report can show what was asked and no input can steer the writer.

#### Acceptance Criteria

1. THE Item_Writer_Stage SHALL write one Trace_Record per model call through `runTracedStructuredCall`, with `indicator` set and, for a revision, `itemId` set in the call context. `StructuredCallKind` SHALL gain `item_generation`, `item_revision` and `language_trigger`.
2. THE Item_Writer_Stage SHALL leave `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` null, as the earlier real stages do.
3. THE prompts SHALL pass Literature_Report text, Interview_Brief text and earlier item texts only inside data blocks rendered by `renderPoolBlock` (`src/agents/pool/data-block.ts`), which escapes `<`, `>` and `&` exactly as the literature agent's `renderDataBlock` does.
4. THE Item_Writer_Stage SHALL write no key, token or secret into a Pool_Entry, a Trace_Record or an error message.
5. WHEN the Item_Writer_Stage drops a duplicate, THE `dropped_items` row SHALL hold `metric_values` with the earlier Item_Id and `config_hash` from the Procedure_Config hash.

### Requirement FR-ITEM-14: Config, copy, tests and the live script

**User Story:** As the owner, I want new keys committed as `null` and a billable script only I can run, so that nothing is decided or spent without me.

#### Acceptance Criteria

1. THE Procedure_Config schema SHALL gain `item_generation.pool_rounding` (`ceil`, `floor` or `round`) and `item_generation.response_format` (a strict object `min_option`, `max_option`, `options` list of `{ value, label }`), all accepting a Null_Value. THE agent SHALL NOT edit `app-config/psychometric-procedure.yaml`; the owner pastes the keys (task 3).
2. THE Runtime_Config schema SHALL gain `stages.item_writer_attempt_timeout_seconds`, `stages.language_reviewer_attempt_timeout_seconds` and `decisions.max_concurrent`, all accepting a Null_Value, and the committed `pipeline-runtime.yaml` SHALL hold them as `null`.
3. THE Copy_Config schema SHALL gain the Owner_Wording_Keys `pool.coverage_question` (placeholders `{dimension_name}`, `{active_count}`, `{minimum}`), `pool.merge_question` (`{dimension_name}`), `pool.committee_rationale` (`{dimension_name}`, `{active_count}`, `{minimum}`, `{choice}`), `pipeline_run.failed_pool_too_large` and `pipeline_run.failed_language_flag_invalid`, and the Drafted_Chrome_Keys `pool.option_rewrite`, `pool.option_merge`, `pool.option_drop` and `pool.option_continue` (the label of the committee choice `continue`, so `{choice}` is never a raw code), all `null` in the committed file until the owner writes or approves them.
4. THE Prompt_Stages SHALL gain `item_writer_examples`, `item_writer_revision`, `language_trigger` and one `language_flag_<decision key>` per Flag_Spec, each with a `prompt_versions` entry in `model-config.yaml`.
5. THE tests SHALL use Fake_Models, `MemorySink`, an in-memory Item_Pool_Store and in-memory dropped-item and decision writers only, with fixtures labeled TEST ONLY and no network call.
6. THE project SHALL provide `npm run items:live -- --confirm-billable`, an owner-only script that runs the Item_Writer_Stage in process on a TEST ONLY Literature_Report fixture with an in-memory store and prints the pool. IT SHALL refuse to run without the flag and SHALL write nothing to Supabase.
7. NO task SHALL run a script with `--confirm-billable`.

### Requirement FR-LANG-1: Closed-choice flags, one criterion per judgement

**User Story:** As the owner, I want each item judged on one flag per call, so that one judgement cannot leak into another.

#### Acceptance Criteria

1. THE Language_Reviewer_Stage SHALL read `language_review.defect_flags`, `language_review.attribute_flags`, `language_review.active_flags` and `language_review.uncertain_defect_rule` through the Config_Loader before the first model call, and SHALL contain no literal flag name outside the Flag_Spec registry `src/agents/language-reviewer/flags.ts`.
2. IF `language_review.active_flags` is a Null_Value, THEN THE Language_Reviewer_Stage SHALL propagate the ConfigError that names the key. A null SHALL NOT mean "all flags".
3. IF a name in `active_flags` is in neither YAML list, or has no Flag_Spec, or has no Flag_Criterion template, THEN THE Language_Reviewer_Stage SHALL throw a `NonRetryableStageFailure` naming the flag before the first model call.
4. FOR EACH Item_Id in the Review_Set and EACH item-level Flag_Spec with at least one active flag, THE stage SHALL make exactly one Decision_Helper call with one Criterion (`key` = the decision key, `allowUncertain` `true`) and the item's current text inside a data block.
5. THE Flag_Spec of `negation` SHALL be one options decision with choices `none`, `single` and `multiple` that covers the flags `negation_single` (attribute) and `negation_multiple` (defect), so that one call answers both. WHEN only one of the two flags is active, THE stage SHALL still ask the one decision and SHALL store the answer for the active flag only.
6. THE stage SHALL pass context blocks to a decision only as follows, besides the `item` or `items` block: the `indicator` block (dimension definition and indicator description) only for `indicator_fit`; the `time_frame` block (Interview_Brief `time_frame`) only for `time_frame`; a `construct` block only for `direction` (the framework definition plus the name and definition of the item's dimension) and for `direction_mixed` (the framework definition only); a `population` block (Interview_Brief `target_population`) only for `jargon`, `reading_load` and `endorsement_extreme`. A decision SHALL receive no other context block. The text of every context block is untrusted and SHALL be rendered inside a data block. The five Flag_Criterion texts that refer to a context block SHALL name that block (design D-IP12).
7. THE flag `published_item_similarity` SHALL have a Flag_Spec marked unsupported, because no published item text is available to the stage. IF it is in `active_flags`, THEN THE stage SHALL fail non-retryably naming the flag and the reason, before the first model call (design default OD-IP-7).
8. FOR ALL Flag_Specs, THE Criterion built from the Flag_Spec SHALL pass `validateCriterion` (property over the registry).
9. FOR ALL Review_Sets and Active_Flag_Sets, THE number of Decision_Helper calls of one Stage_Attempt SHALL equal `(items not yet decided per decision key) âˆ’ skipped-after-drop calls + undecided scale-level and dimension-level calls` (property, with a fake clock and fake model).

### Requirement FR-LANG-2: Defects and attributes

**User Story:** As the owner, I want defects to remove an item and attributes only to be recorded, so that the pool is not emptied for reasons that are not defects.

#### Acceptance Criteria

1. WHEN a Defect_Flag is Raised for an item, THE stage SHALL append an `item_status` entry `dropped` (stage `language_reviewer`, reason = the flag name) and SHALL write one `dropped_items` row with `item_ref` `<itemId>@v<version>`, `stage` `language_reviewer`, `reason` the flag name, `metric_values` `{ flag, answer, quote }`, `threshold_value` null and `config_hash` from the Procedure_Config hash.
2. WHEN a Defect_Flag answer is Uncertain, THE stage SHALL apply `language_review.uncertain_defect_rule`: `keep_flagged` keeps the item active and records the answer, `drop` drops it with reason `<flag>_uncertain`. THE stage SHALL record the rule applied in the entry.
3. THE stage SHALL drop no item for an Attribute_Flag, whatever the answer.
4. THE stage SHALL make no further item-level call for an item after it is dropped in this attempt, and SHALL count the skipped calls in the output `metrics.skippedAfterDrop`.
5. THE stage SHALL never store an Uncertain answer as a boolean or an option: the entry holds `answer.kind` `uncertain` and no value.
6. FOR ALL answer sequences, an item SHALL be dropped by this stage if and only if some Defect_Flag in the Active_Flag_Set was Raised, or was Uncertain under the rule `drop` (property).
7. THE stage SHALL return `completed` after all decisions and SHALL not call the Coverage_Gate; the later content_panel stage sees the loss of one round together.

### Requirement FR-LANG-3: Trigger quote

**User Story:** As the owner, I want every raised flag to show the part of the item that triggered it, so that a reader can check the judgement.

#### Acceptance Criteria

1. WHEN an item-level flag is Raised, THE stage SHALL make one traced structured call of kind `language_trigger` that returns `quote`, and SHALL store the quote in its own `language_flag` entry (part `quote`, subject `<itemId>@v<version>:<decision key>:quote`), appended after the decision entry, so that a failed quote call never loses the paid decision.
2. THE `language_trigger` schema SHALL be built per call with a refinement that `quote` is a non-empty substring of the item text after whitespace normalization, so that a quote that is not in the item fails the structured-output attempt.
3. THE stage SHALL make no `language_trigger` call for an answer that is `false`, `none` or Uncertain, and SHALL store no quote entry for them.
4. THE `language_trigger` call SHALL receive the item text and the flag's Flag_Criterion text and SHALL receive no other item.
5. FOR scale-level and dimension-level flags, THE stage SHALL store no quote entry, because the PRD asks for a quote from "the item" and these flags have no single item.
6. IF the `language_trigger` call fails after `structured_output_attempts`, THEN THE Stage_Attempt SHALL fail, and the stored decision SHALL stay so the retry makes no second decision call.

### Requirement FR-LANG-4: The Language_Reviewer_Stage is a real stage

**User Story:** As the owner, I want the language reviewer stub replaced by a real stage that reviews only new or changed items, so that a loop back does not pay again for unchanged items.

#### Acceptance Criteria

1. THE Stage_Registry SHALL hold a Language_Reviewer_Stage with `name` `language_reviewer`, `modelKey` `language_reviewer`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `itemWriterOutputSchema` and `outputSchema` `languageReviewOutputSchema`.
2. THE `content_panel` Stub_Stage SHALL change its `inputSchema` to `languageReviewOutputSchema`, SHALL keep its output schema and `isStub` `true`.
3. THE core SHALL live under `src/agents/language-reviewer/`, import nothing from `src/pipeline/`, take injected dependencies and do nothing at import time.
4. THE pipeline tests that reach `language_reviewer` SHALL use `stubLanguageReviewerVariant()` from `test-variants.ts`.
5. THE stage SHALL review exactly the Review_Set (the `changedItemIds` of its input) and SHALL return `reviewedItemIds`, `droppedItemIds` and `activeItemIds`.
6. THE Orchestrator SHALL apply `stages.language_reviewer_attempt_timeout_seconds` as in FR-ITEM-10.7.
7. THE stage SHALL make no model call when the Review_Set is empty and no scale-level decision is undecided.

### Requirement FR-LANG-5: Reuse, concurrency and time

**User Story:** As the owner, I want a retry to reuse stored answers and the call volume to be capped in flight, so that one attempt does not time out or repeat paid calls.

#### Acceptance Criteria

1. THE stage SHALL store each Flag_Answer as one `language_flag` entry with subject `<itemId>@v<version>:<decision key>` before it returns, and SHALL store a Trigger_Quote as its own entry (FR-LANG-3.1).
2. WHEN an entry already exists for a subject, THE stage SHALL reuse it and make no model call for that subject.
3. THE stage SHALL run Decision_Helper calls with at most `decisions.max_concurrent` in flight, read through the Config_Loader, and SHALL contain no literal for it. IF the key is a Null_Value, THEN THE stage SHALL propagate the ConfigError before the first model call.
4. FOR ALL task lists and limits, THE number of tasks in flight at once SHALL never exceed the limit and every task SHALL run exactly once (property, with a fake clock).
5. THE store appends SHALL be serialized so that concurrent decisions never produce the same `seq`.
6. A second Stage_Attempt over the same Pool_Record SHALL make zero model calls (property).

### Requirement FR-LANG-6: Scale-level and dimension-level flags

**User Story:** As the owner, I want the flags that cannot be judged on one item judged once over the pool, so that they cost few calls.

#### Acceptance Criteria

1. THE flag `direction_mixed` SHALL be asked once per round over the current texts of all active items, as one boolean decision whose `true` means the texts are not all keyed the same way.
2. THE flag `surface_redundancy` SHALL be asked once per dimension per round over the current texts of the dimension's active items, as one boolean decision whose `true` means two or more items say the same thing in different words (design default OD-IP-5; the pairs are found by the structural_screening stage).
3. THE stage SHALL store these answers as `language_flag` entries with subjects `scale#r<round>:direction_mixed` and `dimension:<dimension id>#r<round>:surface_redundancy`, and SHALL drop no item for them.
4. THE stage SHALL ask a scale-level or dimension-level flag only when it is in the Active_Flag_Set.
5. THE active items for these calls SHALL be computed after the item-level defects of the same attempt are applied.

### Requirement FR-LANG-7: Prompts and copy

**User Story:** As the owner, I want the flag criteria written once, approved by me and kept out of code, so that the reviewer's behavior is mine to read and change.

#### Acceptance Criteria

1. THE Prompt_Templates `language_reviewer` (system prompt), `language_trigger` and one Fragment_Template `language_flag_<decision key>` per supported Flag_Spec SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no threshold, no vendor or model name, no published item and no diagnostic language.
2. THE Flag_Criterion texts SHALL be drafted from `.kiro/steering/psychometrics-item-writing.md` and the PRD flag list, SHALL be approved by the owner before the Language_Live_Script is run (OD-IP-8) and SHALL not block tests.
3. THE Copy_Config schema SHALL gain one Drafted_Chrome_Key `language_flags.<name>` for each name in the committed `defect_flags` and `attribute_flags` lists, all `null` until the owner approves them. A test SHALL assert that this key set equals the union of both YAML lists.
4. THE Language_Reviewer_Stage SHALL read the system prompt with `loadPrompt("language_reviewer")` and each Flag_Criterion with `loadPrompt("language_flag_<decision key>")` through the Prompt_Registry, and SHALL record the Flag_Criterion version in the `language_flag` entry.

### Requirement FR-LANG-8: Tests and the live script

**User Story:** As the owner, I want fake-only tests and one owner-run script for the language stage.

#### Acceptance Criteria

1. THE tests SHALL use Fake_Models, `MemorySink` and an in-memory Item_Pool_Store only, with TEST ONLY fixtures.
2. THE project SHALL provide `npm run language:live -- --confirm-billable`, an owner-only script that runs the Language_Reviewer_Stage on a TEST ONLY fixture of six items with an in-memory store and prints each decision. IT SHALL refuse to run without the flag.
3. A test SHALL assert that every name in both YAML lists is either covered by a Flag_Spec or listed as unsupported, and that no Flag_Spec covers a name outside the lists.
4. THE source-scan tests SHALL be extended so that no file under `src/agents/item-writer/`, `src/agents/language-reviewer/` or `src/agents/pool/` calls `runStructuredCall` directly, and none writes `scales`, `validity_tier` or `agent_decisions` except through the injected writers.

## Coverage of the draft guidance

Every requirement of the two draft files (`contekan-spec/01-item-writer.md`, `02-language-reviewer.md`) maps to the requirements above. The draft claims marked unverified were checked against the repo on 3 Dec 2026; the checks are in design.md, "Verified facts".

| Draft requirement | Covered by |
| --- | --- |
| 01 R1 (real stage, wiring, stub variant) | FR-ITEM-10 |
| 01 R2 (inputs, English, no published text) | FR-ITEM-1, FR-ITEM-2, FR-ITEM-6 |
| 01 R3 (generation, targets, duplicates, one direction) | FR-ITEM-3, FR-ITEM-4, FR-ITEM-5, FR-ITEM-7, FR-ITEM-8 |
| 01 R4 (Item_Pool_Store) | FR-ITEM-11 |
| 01 R5 (reruns, revisions, retry) | FR-ITEM-12 |
| 01 R6 (Coverage_Gate) | FR-ITEM-9 |
| 01 R7 (traceability, untrusted data) | FR-ITEM-13 |
| 01 R8 (config, copy, tests, live script) | FR-ITEM-14 |
| 02 R1 (real stage) | FR-LANG-4 |
| 02 R2 (one decision per item per flag) | FR-LANG-1, FR-LANG-3, FR-LANG-5 |
| 02 R3 (scale-level flags) | FR-LANG-6 |
| 02 R4 (defects drop items) | FR-LANG-2 |
| 02 R5 (concurrency and time) | FR-LANG-5 |
| 02 R6 (prompts and copy) | FR-LANG-7, FR-LANG-8 |

| PRD id | Covered by |
| --- | --- |
| FR-ITEM-1 to FR-ITEM-9 | FR-ITEM-1 to FR-ITEM-9 (same numbers) |
| FR-LANG-1, FR-LANG-2, FR-LANG-3 | FR-LANG-1, FR-LANG-2, FR-LANG-3 (same numbers) |

Differences from the draft files, each with its reason:

- The draft left out the Trigger_Quote (draft OD-LR-6) because `decide()` returns no quote. PRD FR-LANG-3 and the steering file require it, so FR-LANG-3 adds one `language_trigger` call per raised item-level flag.
- The draft recorded `surface_redundancy` as item pairs. `decide()` answers one closed question, so the flag is asked per dimension as a boolean and the structural_screening stage finds the pairs (FR-LANG-6.2).
- The draft ran every flag when `active_flags` was missing. Here a null `active_flags` stops the run, as every other Null_Config_Key does.

## Owner decisions

An owner decision is either a value only the owner can set (**gate**) or a behavior the author chose (**design default**) that the owner may overturn before the named task. No number or text below is filled by the agent.

| Id | Decision | Kind | Options | Recommendation and consequence | Needed by |
| --- | --- | --- | --- | --- | --- |
| OD-IP-1 | Example items for "imitate quality, not content" (FR-ITEM-2.2) | Gate | (a) no examples; (b) owner writes 3 to 5 items of an unrelated construct; (c) Kiro drafts, owner approves | (c). Examples must come from an unrelated construct and must not paraphrase a published item. Without examples the stage runs, and item quality is likely lower. The template `item_writer_examples` is created empty of examples until the owner decides. | Task 6.4, live script |
| OD-IP-2 | Pool_Target rounding and split (FR-ITEM-4.2) | Gate for `pool_rounding`; design default for the split | `ceil`, `floor`, `round`; remainder to the first indicators, or seeded random | The split is equal shares with the remainder to the first indicators in framework order (deterministic, no seed). The rounding is the owner's key `item_generation.pool_rounding`; the author recommends `ceil`. | Task 3 |
| OD-IP-3 | Pool larger than `max_pool_size` (FR-ITEM-4.4) | Design default | (a) fail, non-retryable, owner text; (b) shrink proportionally | (a): the more honest result. Needs the Owner_Wording_Key `pipeline_run.failed_pool_too_large`. | Task 3 |
| OD-IP-4 | New items after a `rewrite` decision (FR-ITEM-12.5) | Design default | up to the minimum; up to the dimension's Pool_Target | Pool_Target minus active items, at least 1. Stopping at the minimum would nearly always fail the next screening again. | Task 6.5 |
| OD-IP-5 | `surface_redundancy` as a per-dimension boolean (FR-LANG-6.2) | Design default | per-dimension boolean; per-pair boolean; structured pair list | Per-dimension boolean. The pair list needs a non-closed answer, and the pair count grows with the square of the pool. | Task 9.3 |
| OD-IP-6 | Business Creator at the `too_few_items` bound (FR-ITEM-9.10) | Design default | (a) continue with what exists and record it; (b) drop the dimension; (c) fail the run | (a), with a Committee_Decision row, so the run still ends with a draft a human can review. | Task 6.2 |
| OD-IP-7 | `published_item_similarity` (FR-LANG-1.7) | Design default | unsupported until a comparison source exists; run from model memory | Unsupported. Without published text the model only guesses from memory, which would invent evidence. A source could be items the owner enters themselves. | Task 9.1 |
| OD-IP-8 | Text of each Flag_Criterion (FR-LANG-7.2) | Gate (approval) | Kiro drafts from steering and PRD; owner approves each | Kiro drafts, the owner reads each once. These texts define how the language judge behaves. | Before `language:live` |
| OD-IP-9 | Merge: who picks the target dimension (FR-ITEM-9.5) | Design default | Scientist in a second question; the committee | Second question with the other dimension names as options. No model call. Merge is recorded as a view over the pool, and item ids and indicator ids never change. | Task 6.2 |
| OD-IP-10 | Keep the trigger quote call (FR-LANG-3) | Design default, owner may cut | quote call per raised flag; no quote | Keep it, because the PRD says "SHALL quote". The cost is one extra call per raised flag, small next to the decision calls. Cutting it needs a PRD change. | Task 9.3 |
| OD-IP-11 | After a merge, does the content panel rate an item against the original dimension or the merged (effective) dimension? (FR-ITEM-9.5, D-IP5; content-panel comparisonTargets) | **Gate** (owner decides; not decided here) | (a) original dimension of the indicator; (b) effective (merged) dimension | Recommended default: (a) original. Item ids and indicators do not change, the relevance prompt and the distinctiveness targets stay as the construct was written, and ratings stay comparable before and after the merge. Consequence of (a): the panel can rate an item against a dimension the Coverage_Gate no longer counts it in, so the report shows two dimension views. Consequence of (b): the merged dimension gets one coherent rating set and one report view, but relevance is judged against a dimension the indicator was not written for, so items may fail relevance and trigger evision_request entries or drops that undo the merge; every merged item's prompts and targets change after the decision. Until decided: content-panel uses the original dimension, the gate counts the effective one. | Content-panel task 1.1 and the report |

Owner decisions recorded:

| Id | Status |
| --- | --- |
| OD-IP-1 | Approved: the five kitchen-tidiness example items drafted in task 6.4, unchanged. Written into `item_writer_examples.md` (version 0.2.0). |
| OD-IP-2 to OD-IP-7, OD-IP-9, OD-IP-10 | Design defaults accepted. |
| OD-IP-8 | Approved as written: the 20 `language_flag_*.md` criterion texts, no change. The five texts `language_flag_direction`, `language_flag_direction_mixed`, `language_flag_jargon`, `language_flag_reading_load` and `language_flag_endorsement_extreme`, rewritten at version 0.2.0 to refer to their context block (design D-IP12), are approved. `language_flag_direction` ends with the owner sentence "The dimension definition in the construct block only shows which part of the construct the item targets." |
| OD-IP-11 | Option (a): the content panel rates an item against the original dimension of its indicator. |


Null config keys the owner must set (gates), by file:

| File | Key | Allowed values | Used by |
| --- | --- | --- | --- |
| `psychometric-procedure.yaml` | `item_generation.pool_multiplier` | positive number | FR-ITEM-4 |
| `psychometric-procedure.yaml` | `item_generation.max_pool_size` | positive integer | FR-ITEM-4 |
| `psychometric-procedure.yaml` | `item_generation.pool_rounding` (new) | `ceil`, `floor`, `round` | FR-ITEM-4 |
| `psychometric-procedure.yaml` | `item_generation.response_format` (new) | `min_option`, `max_option`, `options` list of `{ value, label }`; labels are shown to respondents | FR-ITEM-2 |
| `psychometric-procedure.yaml` | `rewrite.max_rounds_scientist`, `rewrite.max_rounds_business` | positive integers | Orchestrator, Coverage_Gate callers |
| `psychometric-procedure.yaml` | `language_review.active_flags` (new) | list of names from both YAML lists | FR-LANG-1 |
| `psychometric-procedure.yaml` | `language_review.uncertain_defect_rule` (new) | `keep_flagged`, `drop` | FR-LANG-2 |
| `model-config.yaml` | `stages.item_writer.*`, `stages.language_reviewer.*` | vendor, model, temperature, max_tokens, timeout_seconds | both stages |
| `pipeline-runtime.yaml` | `stages.item_writer_attempt_timeout_seconds`, `stages.language_reviewer_attempt_timeout_seconds`, `decisions.max_concurrent` (new) | positive numbers or integers | both stages |
| `copy-text.yaml` | `pool.coverage_question`, `pool.merge_question`, `pool.committee_rationale`, `pipeline_run.failed_pool_too_large`, `pipeline_run.failed_language_flag_invalid` | owner text with the listed placeholders | FR-ITEM-9, FR-ITEM-4 |
| `copy-text.yaml` | `pool.option_rewrite`, `pool.option_merge`, `pool.option_drop`, `pool.option_continue`, `language_flags.<name>` | drafted by Kiro, approved by the owner | FR-ITEM-9, FR-LANG-7 |

Already set and not reopened: `item_generation.target_items_per_dimension` (5), `content_panel.min_items_per_dimension` (3), `language_review.defect_flags` and `attribute_flags` (the committed lists).
