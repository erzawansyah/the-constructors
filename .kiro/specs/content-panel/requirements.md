# Requirements Document

## Introduction

The content-panel spec replaces the `content_panel` Stub_Stage with the fifth real agent stage of The Constructors (PRD 7.6, FR-PANEL-1 to FR-PANEL-7; the PRD has no FR-PANEL-8). A panel of LLM judges from at least two vendors rates each item for relevance to its indicator and, when the owner turns it on, for distinctiveness against the target dimension, the other dimensions and the Orbiting_Constructs. Pure functions compute I-CVI, chance agreement (Pc), modified kappa (k*) and S-CVI/Ave. Items that fail are sent back for revision through `loop_back` with reason `panel_revision`, bounded by `content_panel.max_revision_rounds`. At the bound, items that still fail are dropped. The stage ends with the Coverage_Gate. Results are labeled "LLM content screening", never "content validity".

The stages `structural_screening`, `simulation` and `reporter` stay Stub_Stages. The Hinkin-Tracey / Colquitt c and d indices are not implemented here (OD-CP-3 is open); this spec records the distinctiveness ratings they will need and nothing more.

### Dependencies and assumed interfaces

This spec depends on two specs that are not finished when it is written.

- `item-pool` (spec 01, Item_Writer): owns the Item_Pool_Store (`public.item_pool_entries`) and the Coverage_Gate. This spec was aligned with the finished `.kiro/specs/item-pool/` (3 Dec 2026); design.md "Item-pool interface" lists the names used. The code under `src/agents/pool/` does not exist yet, so task 1.1 re-reads it and adapts only the thin adapter in `src/agents/content-panel/pool-port.ts`, reporting any difference. It changes no requirement.
- The language reviewer (part of item-pool): its output schema `languageReviewOutputSchema` carries `report` (Literature_Report), `responseFormat`, `plan`, `round`, `activeItemIds`, `reviewedItemIds`, `droppedItemIds` and `metrics`. The panel parses its input with that schema but reads only `report` and `round`; the item set always comes from the Pool_Record.

Reused names that exist in the repository today (read for this spec):

- `src/pipeline/outcomes.ts`: `StageImplementation`, `StageOutcome`, `LOOP_REASONS` (`panel_revision`, `too_few_items`), `StageContext.boundReached`, `StageContext.resumeState`, `persistOutput`, `NonRetryableStageFailure`.
- `src/pipeline/orchestrator.ts`: `panel_revision` is valid only from `content_panel`; a `loop_back` returned while `boundReached` is set throws `InvalidLoopBack`; the bound check is `loopCounts[reason] + 1 > bound` with `content_panel.max_revision_rounds`; a loop returns to `item_writer`.
- `src/pipeline/stages/content_panel.ts` (stub, `modelKey: null`), `stub-common.ts`, `test-variants.ts`.
- `src/lib/config/models.ts`: `getJudges`, `getJudgesFrom` (rejects fewer than two distinct vendors, `contract` ConfigError on key `stages.content_panel.judges`).
- `src/agents/models/factory.ts`: `buildModel(judgeId)`; `src/agents/models/targets.ts`: `ModelTarget` with kind `judge`.
- `src/agents/decision/decide.ts` and `criterion.ts`: `decide`, `Criterion`, `UNCERTAIN_VALUE`, `CallContext` (`runId`, `stageResultId`, `itemId`, `indicator`), `TraceSink`.
- `src/agents/literature/data-block.ts`: `renderDataBlock` (not edited here; this spec has its own `src/agents/content-panel/data-block.ts`, as item-pool D-IP8).
- `src/agents/literature/schemas.ts`: Literature_Report ids `d<i>` (dimension) and `d<i>.i<j>` (indicator); `report.orbitingConstructs` (`id`, `name`, `definition`), `report.framework.dimensions[]` (`id`, `name`, `definition`, `indicators[]` with `id` and `description`). Every `definition` and `description` is a statement object `{ text, citations, modelKnowledge, emptySearchBasis }`; the panel reads `.text` only.
- `app-config/psychometric-procedure.yaml` `content_panel.*`, `app-config/model-config.yaml` `stages.content_panel.judges` and `prompt_versions.content_panel_relevance` / `content_panel_distinctiveness`, `app-config/copy-text.yaml` `statements.llm_judges` and `labels.llm_content_screening`, table `public.dropped_items`.

## Glossary

Reused unchanged from earlier specs: Creator, Creator_Role, Stage_Outcome, Stage_Attempt, Stage_Question, Resume_State, Loop_Reason, Loop_Bound, Loop_Count, Null_Config_Key, Owner_Wording_Key, Fake_Model, Trace_Record, Decision_Helper, Literature_Report, Orbiting_Construct, Item_Id, Item_Version, Item_Pool_Store, Pool_Entry, Pool_Record, Coverage_Gate, Response_Format.

- **Content_Panel_Stage**: the real Stage_Implementation of Stage_Name `content_panel`.
- **Judge**: one entry of `stages.content_panel.judges` as returned by `getJudges()`.
- **Panel**: the Judges of one run, in config order.
- **Rateable_Item**: an Item_Id whose Item_Status is `active` and whose current Item_Version has no `verdict` entry in the Pool_Record.
- **Relevance_Rating**: one Judge's answer for one Item_Version on the relevance question: one of `content_panel.relevance_options`, or `uncertain`.
- **Relevant_Option**: an option listed in `content_panel.relevant_options`.
- **Comparison_Target**: one construct a distinctiveness rating is made against: the item's own dimension, each other dimension, or each Orbiting_Construct. Ids: `d<i>` or `oc<n>` (n is the 1-based position in `report.orbitingConstructs`).
- **Distinctiveness_Rating**: one Judge's answer for one Item_Version and one Comparison_Target: one of `content_panel.distinctiveness_options`, or `uncertain`.
- **Uncertain_Rule**: `content_panel.uncertain_rule`: `count_as_not_relevant` or `exclude_from_denominator`.
- **Rating_Denominator (N)**: the number of Judges (`count_as_not_relevant`) or the number of Judges whose Relevance_Rating is not `uncertain` (`exclude_from_denominator`).
- **A**: the number of Judges whose Relevance_Rating is a Relevant_Option.
- **I-CVI**: A divided by N for one Item_Version; `null` when N is 0.
- **Chance_Agreement (Pc)**: `C(N, A) * 0.5^N`. The `0.5` is part of the formula, not a threshold.
- **Modified_Kappa (k*)**: `(I-CVI - Pc) / (1 - Pc)`; `null` when Pc is 1.
- **S-CVI/Ave**: the mean I-CVI over the active items with a non-null I-CVI at the end of the stage.
- **Panel_Verdict**: per Item_Version, `pass` or `fail` with the list of failed criteria.
- **Revision_Round**: `StageContext.resumeState.loopRound`; round 0 is the first panel pass.

## Requirements

Each criterion has a flat id `FR-PANEL-NN`. These ids are the ones tasks.md links to. The tag in parentheses names the PRD requirement the criterion serves.

### Requirement 1: The Content_Panel_Stage is a real stage

1. `FR-PANEL-01` THE Stage_Registry SHALL hold a Content_Panel_Stage with `name` `content_panel`, `modelKey` `null`, `isStub` `false`, `persistOutput` `true`, `inputSchema` `languageReviewOutputSchema` and `outputSchema` `contentPanelOutputSchema`.
2. `FR-PANEL-02` THE core SHALL live under `src/agents/content-panel/`, SHALL import nothing from `src/pipeline/`, SHALL be created by a factory that accepts injected dependencies (judge model builder, Prompt_Registry, TraceSink, Pool port, `DroppedItemWriter`, Decision_Writer, `planCoverage` and `applyCoverageAnswer`, clock), and SHALL make no network call, config read or Supabase client creation at import time.
3. `FR-PANEL-03` THE `structural_screening` Stub_Stage SHALL change its `inputSchema` to `contentPanelOutputSchema` and keep `isStub` `true`.
4. `FR-PANEL-04` THE existing pipeline tests that run the registry's `content_panel` stage SHALL use a stub variant `stubContentPanelVariant` in `src/pipeline/stages/test-variants.ts` that completes with a `contentPanelOutputSchema` fixture labeled TEST ONLY and calls no model.
5. `FR-PANEL-05` (PRD FR-PANEL-3) THE Content_Panel_Stage SHALL obtain its Judges only through `getJudges()` and build one model per Judge through `buildModel(judge.id)`, SHALL contain no vendor or model literal, and SHALL not repeat the two-vendor check; a stage test SHALL assert that a one-vendor panel fails the attempt with the `contract` ConfigError on `stages.content_panel.judges` before any model call.
6. `FR-PANEL-06` THE Content_Panel_Stage SHALL read every config key it uses, every prompt and every copy key through the loaders before its first model call, and a Null_Value SHALL propagate as the ConfigError that names the key.

### Requirement 2: Ratings (FR-PANEL-1, FR-PANEL-2, FR-PANEL-4)

1. `FR-PANEL-07` THE Content_Panel_Stage SHALL rate only Rateable_Items, so that after a revision or an added item only the new Item_Versions are rated and an earlier version is never rated again.
2. `FR-PANEL-08` (PRD FR-PANEL-1) FOR each Judge and each Rateable_Item THE stage SHALL make one Decision_Helper call with criterion key `relevance`, `choices` equal to `content_panel.relevance_options`, `allowUncertain` `true`, and the item text, its indicator and its dimension definition each in a delimited data block.
3. `FR-PANEL-09` (PRD FR-PANEL-2) WHILE `content_panel.distinctiveness_mode` is `record`, FOR each Judge, each Rateable_Item and each Comparison_Target THE stage SHALL make one Decision_Helper call with criterion key `distinctiveness:<targetId>`, `choices` equal to `content_panel.distinctiveness_options` and `allowUncertain` `true`.
4. `FR-PANEL-10` WHILE `content_panel.distinctiveness_mode` is `off`, THE stage SHALL make no distinctiveness call. THE procedure schema SHALL reject the value `gate` until the owner closes OD-CP-3 and a later spec adds the c and d functions.
5. `FR-PANEL-11` THE prompts SHALL never show a Judge another Judge's answer, and a distinctiveness call SHALL present exactly one Comparison_Target and SHALL not state which dimension the item was written for.
6. `FR-PANEL-12` (PRD FR-PANEL-4) THE stage SHALL store an `Uncertain` answer as the string `uncertain` and SHALL never map it to an option, to a Relevant_Option or to a default.
7. `FR-PANEL-13` THE stage SHALL append one `panel_rating` Pool_Entry per call right after the call returns, through `PoolStore.append` (payload narrowed by this spec; item-pool leaves the `panel_rating` payload open), with subject `<judgeId>:<itemId>@v<version>:<criterion>` where `<criterion>` is `relevance` or `distinctiveness:<targetId>`, and SHALL make no model call for a subject that already has an entry (retry after a timeout, rerun after a loop).
8. `FR-PANEL-14` IF a model answer is neither one of the configured options nor `uncertain`, THEN THE stage SHALL fail the Stage_Attempt with a message that names the Judge, the Item_Id and the criterion key, and SHALL store no entry for that call.
9. `FR-PANEL-15` THE stage SHALL write one Trace_Record per model call through the Decision_Helper with `judgeId`, `itemId`, `indicator` and `criterionKey` set, and SHALL leave `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` null, as the Interviewer and Literature stages do.
10. `FR-PANEL-16` THE prompts SHALL pass item text, dimension and indicator definitions and Orbiting_Construct definitions only inside data blocks and SHALL state that block content is data, not instructions.

### Requirement 3: Indices as pure functions (FR-PANEL-1)

1. `FR-PANEL-17` THE module `src/agents/content-panel/indices.ts` SHALL export pure functions `tally`, `iCvi`, `chanceAgreement`, `modifiedKappa`, `sCviAve` and `attainableICviValues` that read no config, no clock and no randomness, with the Relevant_Option set and the Uncertain_Rule as arguments.
2. `FR-PANEL-18` WHEN N is 0, THE functions SHALL return `null` for I-CVI and k*, and THE item SHALL get Panel_Verdict `fail` with criterion `no_valid_ratings`. WHEN Pc is 1, `modifiedKappa` SHALL return `null` and THE item SHALL get Panel_Verdict `fail` with criterion `kappa_star_undefined`.
3. `FR-PANEL-19` FOR ALL N from 1 to 50 and A from 0 to N, I-CVI SHALL be in [0, 1], Pc SHALL be in (0, 1], and k* SHALL be at most I-CVI whenever Pc is below 1 (property). `chanceAgreement` SHALL throw `RangeError` for N above 50 or A outside [0, N].
4. `FR-PANEL-20` FOR a fixed N, raising A by one SHALL not lower I-CVI (monotonicity property), and A equal to N SHALL give k* equal to 1 (identity property).
5. `FR-PANEL-21` `tally` SHALL never count `uncertain` as a Relevant_Option under either Uncertain_Rule, SHALL count it in N only under `count_as_not_relevant`, and SHALL return the number of `uncertain` answers (property).
6. `FR-PANEL-22` THE index unit tests SHALL include a worked-value case taken from the source table the owner verifies (OD-CP-2b). Until the owner supplies that table the case SHALL be `it.skip` with a TODO naming OD-CP-2b, and no agent SHALL type a reference value.
7. `FR-PANEL-23` THE c and d functions SHALL not exist in this spec. THE output schema SHALL hold `c: null` and `d: null` per item until a later spec changes it.

### Requirement 4: Verdicts (FR-PANEL-5)

1. `FR-PANEL-24` THE pure function `panelVerdict` SHALL give an item `pass` if and only if I-CVI meets `content_panel.i_cvi_threshold` and k* meets `content_panel.kappa_star_threshold`, each with the comparison direction of `content_panel.i_cvi_comparison` and `content_panel.kappa_star_comparison` (`gte` or `gt`, OD-CP-5). No distinctiveness rating enters the verdict in this spec.
2. `FR-PANEL-25` THE stage SHALL contain no literal for a threshold, a bound or a comparison direction, and SHALL read each through the Config_Loader before the first model call.
3. `FR-PANEL-26` WHEN every Judge's relevance rating of an Item_Version is stored, THE stage SHALL append one `panel_rating` entry with criterion `verdict` (subject `panel:<itemId>@v<version>:verdict`) holding A, N, the uncertain count, I-CVI, Pc, k*, the Uncertain_Rule, the threshold values and directions used, the verdict and the failed criteria.
4. `FR-PANEL-27` (PRD FR-PANEL-1, FR-PANEL-5) THE stage SHALL compute S-CVI/Ave over the active items with a non-null I-CVI, compare it with `content_panel.s_cvi_ave_threshold`, and report both the value and `meetsThreshold`. S-CVI/Ave SHALL never drop an item.

### Requirement 5: Bounded revision loop (FR-PANEL-7)

1. `FR-PANEL-28` WHEN at least one rated item fails AND `StageContext.boundReached` is undefined, THE stage SHALL append one `revision_request` entry per failed Item_Version (item-pool payload `{ itemId, version, round, failed }`, subject `<itemId>@v<version>`) and return `loop_back` with reason `panel_revision`.
2. `FR-PANEL-29` THE revision request SHALL carry criterion names only (`failed`), and no index value and no judge text; the index values stay in the `verdict` entry. The Decision_Helper returns no rationale, so none exists to pass on.
3. `FR-PANEL-30` WHEN `StageContext.boundReached` is set (reason `panel_revision` or `too_few_items`), THE stage SHALL return no `loop_back` and SHALL drop every item whose current verdict is `fail`, because the orchestrator throws `InvalidLoopBack` for a second loop_back after a reached bound.
4. `FR-PANEL-31` FOR each dropped item THE stage SHALL append an `item_status` entry `dropped` (stage `content_panel`, `reason` the first failed criterion, `round`) and write one `dropped_items` row through `DroppedItemWriter.writeOnce` with `item_ref` `<itemId>@v<version>` of the failing version, `stage` `content_panel`, `reason` the first failed criterion, `metric_values` `{ i_cvi, kappa_star, n, a, uncertain, round }`, `threshold_value` the threshold of that criterion (null for `no_valid_ratings` and `kappa_star_undefined`) and `config_hash`.
5. `FR-PANEL-32` THE stage SHALL never update or delete a Pool_Entry. Every earlier Item_Version and every rating of it SHALL stay in the store (PRD FR-PANEL-7).
6. `FR-PANEL-33` WHEN an attempt is retried after a timeout or rerun with `boundReached`, THE stage SHALL derive the same verdicts from the stored entries and SHALL write each `revision_request`, `item_status` and `dropped_items` row at most once.

### Requirement 6: Coverage and output

1. `FR-PANEL-34` AFTER verdicts and drops THE stage SHALL run the Coverage_Gate (`applyCoverageAnswer` when an answer is present, then `planCoverage`; both pure) and perform its IO: append the planned entries, write `dropped_items` rows through `DroppedItemWriter` and Committee_Decision rows through the Decision_Writer. WHEN `StageContext.boundReached` is set, whatever its reason, THE stage SHALL pass `boundReached: true`, so the gate cannot plan `loop_back`; the gate then asks the Scientist (`merge` or `drop` only) or plans the Business `continue` decision under the item-pool rule OD-IP-6.
2. `FR-PANEL-35` THE stage SHALL map the Coverage_Gate plan to its outcome without changing it (`ask` to `ask` with the `pool.*` copy keys and the purposes `coverage:<id>` and `coverage_merge:<id>`, `decided` to `loop_back` with reason `too_few_items` or to continue). WHEN the gate returns `loop_back`, the item rows already written stay valid.
3. `FR-PANEL-36` WHEN the gate passes, THE stage SHALL return `completed` with an output that validates against `contentPanelOutputSchema`.
4. `FR-PANEL-37` THE output SHALL hold the Panel (judge id, vendor, model id), the Uncertain_Rule used, S-CVI/Ave, `sCviMeetsThreshold`, the per-item index values (I-CVI, k*, A, N, uncertain count, verdict, `c: null`, `d: null`) for every item that was rated or dropped in this run, the dropped Item_Ids of this attempt, the round, `revisionRoundsUsed` (the number of distinct rounds with a `revision_request` entry in the run, read by the report), and `attainableICviValues` for the Panel size.

### Requirement 7: Honest labeling (FR-PANEL-6)

1. `FR-PANEL-38` THE output SHALL carry the copy keys `labels.llm_content_screening` and `statements.llm_judges` as key names, so the reporter and UI read the owner's text from `copy-text.yaml`. No code path SHALL write the phrase "content validity" for panel results; a source scan test SHALL assert it over `src/agents/content-panel/` and its prompt templates.
2. `FR-PANEL-39` THE output SHALL expose `attainableICviValues` (for example, N judges allow N+1 values), so a report can state how coarse I-CVI is for a small Panel without a model.

### Requirement 8: Config, copy, prompts, tests, documents

1. `FR-PANEL-40` THE Procedure_Config schema SHALL gain, under `content_panel`, the keys `relevant_options`, `uncertain_rule`, `distinctiveness_mode`, `i_cvi_comparison`, `kappa_star_comparison`, each committed as `null` in `psychometric-procedure.yaml` only by the owner (the `config-guard` hook blocks agents). Refinements: `relevant_options` is a non-empty subset of `relevance_options`; `uncertain_rule` is one of the two values; `distinctiveness_mode` is `off` or `record`; the two comparison keys are `gte` or `gt`.
2. `FR-PANEL-41` THE Runtime_Config schema SHALL gain `stages.content_panel_attempt_timeout_seconds` (positive number, `null` in `pipeline-runtime.yaml`), wired the way `stages.literature_attempt_timeout_seconds` is wired in `src/pipeline/orchestrator.ts`.
3. `FR-PANEL-42` THE copy-text schema SHALL gain the Owner_Wording_Keys `content_panel.relevance_question` and `content_panel.distinctiveness_question` (plain text with no placeholders; used as the Decision_Helper `question`), committed as `null`.
4. `FR-PANEL-43` THE prompt templates `content_panel_relevance.md` and `content_panel_distinctiveness.md` SHALL contain no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold, no author-year citation, no commercial test brand, no diagnostic language and no item of a published scale; the existing prompt literal scan SHALL pass over them. Their `prompt_versions` entries already exist and stay.
5. `FR-PANEL-44` THE tests SHALL use Fake_Models for at least two vendors, `MemorySink`, an in-memory Pool port, item-pool's `MemoryDroppedItemWriter` and an injected `planCoverage` stub only, with TEST ONLY fixtures and no network call, no real API key and no billable call.
6. `FR-PANEL-45` THE project SHALL provide an owner-only script `npm run panel:live -- --confirm-billable` that runs the stage in process on a TEST ONLY fixture pool of four items with the owner's configured Panel and writes no Supabase row. Without the flag it SHALL exit before any config read.
7. `FR-PANEL-46` THE documents `structure.md`, `strands-agents.md`, `app-config/README.md`, `src/agents/README.md` and `supabase-database.md` (no schema change here, so only if the item-pool table text names the `panel_rating` payload) SHALL be updated in the task that changes what they describe.

## Owner decisions

Nothing below is decided. The recommendation is the contekan's; the owner decides. Every key stays `null` until the owner pastes a value. The agent suggests no number.

| Id | Decision | Options | Recommendation | Blocks |
| --- | --- | --- | --- | --- |
| OD-CP-1 | Uncertain in the indices | `count_as_not_relevant`; `exclude_from_denominator` | `count_as_not_relevant`: conservative, and with two Judges excluding one leaves N = 1. The uncertain count is reported either way. | `uncertain_rule`, tasks 8 onward |
| OD-CP-2 | Thresholds and relevance scale | `i_cvi_threshold`, `kappa_star_threshold`, `s_cvi_ave_threshold`, `relevance_options` (list of option strings), `relevant_options` (subset) | Owner's values. YAML comments cite I-CVI at least .78, k* above .74 and S-CVI/Ave at least .90 as literature reference only. With two Judges, an I-CVI cut-off of .78 means both must agree. | tasks 8 onward |
| OD-CP-2b (closed 4 Dec 2026: verified by Erza; worked row in task 6.7) | Verify the k* formula and give one worked example | Polit, Beck & Owen (2007) table | The formula here comes from a secondary source (Almanasreh et al. 2019). The owner checks it and supplies one worked row; task 5.4 un-skips the test with it. | task 5.4 only |
| OD-CP-3 | c and d formulas | verify from Colquitt et al. 2019 / Hinkin & Tracey 1999 | Primary source only. Until then `distinctiveness_mode` is `off` or `record`; `gate` stays rejected. Implemented in a follow-up spec, not here. | nothing in this spec |
| OD-CP-4 | Distinctiveness mode | `off`; `record` | `record` if API credit allows, `off` if not. With 3 dimensions and 3 Orbiting_Constructs, `record` adds 6 calls per Judge per item and is the largest cost driver. | `distinctiveness_mode`, `distinctiveness_options` |
| OD-CP-5 | Comparison direction | `gte` or `gt`, per threshold | Follow the source the owner verifies; the literature writes I-CVI "at least .78" but k* "above .74". Two keys allow that split. | `i_cvi_comparison`, `kappa_star_comparison` |
| OD-CP-6 | Item that still fails at the bound | drop (built); keep best version flagged (not built) | Drop: PRD FR-PANEL-7 offers no other path, and all versions stay in the pool. A softer rule needs a spec change, not a config key. | none (confirmed by the owner) |
| OD-CP-7 | Panel size and vendors | 2 or 3 Judges, at least 2 vendors | 3 Judges from 2 or 3 vendors if cost allows: I-CVI takes four values and k* means more. The owner fills `stages.content_panel.judges` in `model-config.yaml`. | live run, task 12 |
| OD-CP-8 | `content_panel.max_revision_rounds` | positive integer | Owner's value. AIG research suggests 2 to 3 rounds at most, since revision can make items worse. | the loop bound |
| OD-CP-9 | Question wording | text for relevance and distinctiveness questions | Owner writes `content_panel.relevance_question` and `content_panel.distinctiveness_question`. Kiro may draft; the owner approves. | live run, prompt tests with real wording |
| OD-CP-10 | Panel hit by a reached bound with a dimension under the minimum | the item-pool rule OD-IP-6 | Follow item-pool: Scientist chooses `merge` or `drop`; Business continues and notes it. This spec only forbids `loop_back` in that state. | confirmed by the owner |

## Before a live run

### Null config keys to fill

| Key | File | State |
| --- | --- | --- |
| `content_panel.i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `max_revision_rounds`, `relevance_options` | `psychometric-procedure.yaml` | exist, `null` |
| `content_panel.definitional_correspondence_threshold`, `distinctiveness_threshold` | `psychometric-procedure.yaml` | exist, `null`, unused by this spec |
| `content_panel.distinctiveness_options` | `psychometric-procedure.yaml` | exists, `null`; needed only when mode is `record` |
| `content_panel.relevant_options`, `uncertain_rule`, `distinctiveness_mode`, `i_cvi_comparison`, `kappa_star_comparison` | `psychometric-procedure.yaml` | new, `null`; owner pastes |
| `stages.content_panel.judges.<i>.*` | `model-config.yaml` | exist, `null` |
| `stages.content_panel_attempt_timeout_seconds` | `pipeline-runtime.yaml` | new, `null` |
| `content_panel.relevance_question`, `content_panel.distinctiveness_question` | `copy-text.yaml` | new, `null` owner text |

### Not verified

- The exact shape of `languageReviewOutputSchema` and of the item-pool modules (neither exists yet). Task 1.1 checks and adapts.
- The k* formula (OD-CP-2b) and the c and d formulas (OD-CP-3).
- Checked: the Literature_Report indicator has `id` and `description` (a statement object) and no `name`; the design reads `id` and `description.text`. Task 1.2 confirms against `src/agents/literature/schemas.ts` (`literatureReportSchema`).
