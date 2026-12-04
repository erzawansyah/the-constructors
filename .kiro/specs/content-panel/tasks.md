# Implementation Plan: content-panel

## Overview

TypeScript (Node 22, Next.js App Router, Strands Agents SDK, Zod, vitest, fast-check) and two Markdown prompt templates. It follows design.md as written and implements requirements.md. Neither document changes in any task. No SQL migration is needed: the spec writes entries of the Item_Pool_Store that the item-pool spec creates.

Order:

1. Read item-pool and language-reviewer outputs, then write the pure core: indices, verdict, targets, schemas, with property tests.
2. Config schemas, committed `null` keys, copy keys.
3. **Owner gate:** the owner pastes the new `content_panel` keys; the agent checks the load read-only.
4. Prompt templates and data blocks.
5. The pool port and the core `panel.ts`, with unit and property tests.
6. Pipeline wiring: stage adapter, stub variant, `structural_screening` input, timeout.
7. Loop test, live script, documents, final checkpoint.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit.
- Never edit `.kiro/specs/content-panel/requirements.md` or `design.md`, anything in `notes/`, any other spec folder (`item-pool` included), or `.env*`.
- Never edit `app-config/psychometric-procedure.yaml`; the `config-guard` hook blocks it and only the owner edits it (task 3). Do not work around the hook.
- Invent no number, threshold, bound, formula value, comparison direction or wording. Every new config key and Owner_Wording_Key is committed as `null`. No `??`, `||` or default parameter for any `content_panel.*` key. The `0.5` inside `chanceAgreement` is part of the formula and carries a source comment; it is the only numeric literal allowed in `indices.ts` besides the `50` bound with its `shortcut:` comment.
- Write no vendor or model name outside the `VENDOR_KEY_MAP` of `src/agents/models/factory.ts` and config values. No explicit `any`. The words "content validity" never appear for panel results.
- Tests use Fake_Models (`src/agents/__tests__/fake-model.ts`), `MemorySink`, in-memory pool and dropped-items fakes. No network call, no real API key, no billable call in `npm test`. Fixtures are labeled `TEST ONLY` and use obviously fake item texts. Config values in tests are labeled `TEST ONLY` and written to a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts`; no test edits a committed file in `app-config/`.
- Property tests: fast-check with `numRuns >= 100`, the fixed seed constant of the existing property tests in `src/agents/__tests__/` labeled `TEST ONLY`, `verbose: true`, one `fc.assert` per property of design.md, tag comment `// Feature: content-panel, Property N: <title>`. Verify arbitrary names against the installed fast-check `.d.ts`. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property, the generator or an expected value.
- Every test file that calls `decide()` calls `resetRejectedPairsForTests()` in `beforeEach`.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` plus `npm run typecheck`. Checkpoints run `npm test` and `npm run typecheck`; `npm run test:integration` runs only at the final checkpoint and only if an earlier task touched code it covers.
- A non-checkpoint task that sees a typecheck error in a file another task of the same wave is writing reports it and does not edit that file.
- No task runs `npm run panel:live -- --confirm-billable`, `npm run interview:live`, `npm run literature:live` or `npm run smoke:models`; the owner runs them.
- Tasks 1.5 and 6.1 stop and report if the item-pool or language-reviewer code they need is missing from the repository. They write no stand-in module under `src/agents/pool/`.

## Tasks

- [x] 1. Read the neighbours and write the pure core
  - [x] 1.1 Align with item-pool and language-reviewer
    - Read `.kiro/specs/item-pool/` (all three files if present), `src/agents/pool/` and `src/pipeline/stages/language_reviewer.ts`. Compare with the table "Item-pool interface" in design.md: entry kinds and payloads, `buildPoolRecord`, `PoolStore.load` and `PoolStore.append(runId, stageResultId, entries)`, `DuplicatePoolEntryError`, `DroppedItemWriter.writeOnce`, `planCoverage` and `applyCoverageAnswer` arguments, `languageReviewOutputSchema` fields.
    - Write the findings in a short comment block at the top of `src/agents/content-panel/pool-port.ts` (created in task 6.1) and in the task report: which names matched, which differ, and confirm that `planCoverage` with `boundReached: true` never plans `loop_back` (the adapter passes `ctx.boundReached !== undefined`). If the item-pool code does not exist yet, report that and continue with tasks 1.2 to 4; stop before task 6.1.
    - _Requirements: FR-PANEL-02, FR-PANEL-34_
  - [x] 1.2 Confirm Literature_Report fields
    - Read `src/agents/literature/schemas.ts` (`literatureReportSchema`: `framework.dimensions[]` with `id` `d<i>`, `name`, `definition.text`, and `indicators[]` with `id` `d<i>.i<j>` and `description.text`; `orbitingConstructs[]` with `id`, `name`, `definition.text`) and `src/agents/literature/data-block.ts`. An indicator has no `name`; the prompts use the ids and the `.text` strings only (the `definition` field of a data block is that string). Read the data-block file as a model for escaping only.
    - _Requirements: FR-PANEL-08, FR-PANEL-09_
  - [x] 1.3 Create `src/agents/content-panel/indices.ts`
    - `UncertainRule`, `Tally`, `tally`, `iCvi`, `chanceAgreement`, `modifiedKappa`, `sCviAve`, `attainableICviValues` exactly as in design.md "Pure index functions". `chanceAgreement` throws `RangeError` for `n < 1`, `n > 50`, `a < 0`, `a > n` and non-integers. Add the two source comments (formula source, `shortcut:` bound).
    - _Requirements: FR-PANEL-17, FR-PANEL-18, FR-PANEL-19, FR-PANEL-21_
  - [x] 1.4 Create `src/agents/content-panel/verdict.ts` and `targets.ts`
    - `panelVerdict` with the rules in design.md (first failed criterion order, `n = 0` alone, `pc = 1` gives `kappa_star_undefined`); `comparisonTargets(report, dimensionId)` with order and ids `d<i>`, `oc<n>`.
    - _Requirements: FR-PANEL-09, FR-PANEL-18, FR-PANEL-24_
  - [x] 1.5 Create `src/agents/content-panel/schemas.ts`
    - `panelRatingPayloadSchema`, `contentPanelOutputSchema`, `ratingSubject`, `verdictSubject`. Import `literatureReportSchema`, `responseFormatSchema` and `itemIdSchema` from where task 1.1 found them. If `responseFormatSchema` or `itemIdSchema` is not in the repository, stop and report (guardrail).
    - _Requirements: FR-PANEL-01, FR-PANEL-13, FR-PANEL-26, FR-PANEL-37, FR-PANEL-38_
  - [x] 1.6 Tests for the pure core
    - `indices.test.ts`: examples that follow from the definitions (n = 2, a = 2 gives I-CVI 1 and k* 1; a = 0 gives I-CVI 0; `exclude_from_denominator` with all `uncertain` gives n = 0 and `null`; `RangeError` cases; `attainableICviValues(3)` has four values). Add the worked-value case from the owner's source table as `it.skip("worked value from owner source (OD-CP-2b)")` with a TODO; type no value.
    - `indices.property.test.ts`: Properties 1, 2, 3. `verdict.property.test.ts`: Property 4. `targets.property.test.ts`: Property 5. `schemas.property.test.ts`: Property 6, plus example tests that the output schema rejects extra keys and a non-null `c` or `d`.
    - _Requirements: FR-PANEL-17 to FR-PANEL-24, FR-PANEL-13_

- [x] 2. Config, copy and prompt wiring
  - [x] 2.1 Config schemas, committed keys, README
    - `src/lib/config/schemas/procedure.ts`: add `relevant_options`, `uncertain_rule`, `distinctiveness_mode`, `i_cvi_comparison`, `kappa_star_comparison` to `contentPanelSchema` with the refinements of FR-PANEL-40 (`distinctiveness_mode` accepts `off` and `record` only, so `gate` is rejected). `runtime.ts`: `stages.content_panel_attempt_timeout_seconds`. `copy.ts`: `content_panel.relevance_question`, `content_panel.distinctiveness_question` as Owner_Wording_Keys.
    - Commit `null` for the runtime key in `app-config/pipeline-runtime.yaml` and for both copy keys in `app-config/copy-text.yaml`. Do not touch `psychometric-procedure.yaml`. Update `app-config/README.md` with the five new keys and where they go.
    - Task 4.1 creates `src/agents/content-panel/data-block.ts`; do not edit `src/agents/literature/data-block.ts`.
    - _Requirements: FR-PANEL-40, FR-PANEL-41, FR-PANEL-42, FR-PANEL-10_
  - [x] 2.2 Config tests
    - In the existing config test files or a new `src/lib/config/__tests__/content-panel-keys.test.ts`: each new key `null` throws `ConfigError` `unset` naming the key; `distinctiveness_mode: gate` is rejected; `relevant_options` not a subset of `relevance_options` is rejected; invalid comparison values are rejected; committed files still load with the new `null` keys.
    - _Requirements: FR-PANEL-06, FR-PANEL-10, FR-PANEL-40_

- [x] 3. **Owner gate:** `content_panel` keys in `app-config/psychometric-procedure.yaml`
  - The agent does not edit the file. It shows the owner the paste block from design.md "Config and copy" exactly:

    ```yaml
    content_panel:
      relevant_options: null # OD-CP-1/2: non-empty subset of relevance_options counted as relevant
      uncertain_rule: null # OD-CP-1: count_as_not_relevant | exclude_from_denominator
      distinctiveness_mode: null # OD-CP-4: off | record
      i_cvi_comparison: null # OD-CP-5: gte | gt
      kappa_star_comparison: null # OD-CP-5: gte | gt
    ```

    and waits for the owner to confirm. The owner may replace any `null`; the agent suggests no value and reminds the owner of the other open keys (`i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `max_revision_rounds`, `relevance_options`, `distinctiveness_options`) and the open decisions OD-CP-1, 2, 4, 5, 8.
  - After the owner confirms, verify read-only through the Config_Loader: the file parses with the strict `contentPanelSchema`; each `content_panel.*` key above and each existing one either throws `ConfigError` `unset` naming the key or returns a value the schema accepted. Report which keys are still `unset`. If the file does not parse, report the `ConfigError` and stop. Fill no key.
  - Tasks 6.1 and later depend on this gate for the load check only: unit tests use temporary config directories, so work in tasks 4.1 and 4.2 may proceed while the owner decides values.
  - _Requirements: FR-PANEL-40, FR-PANEL-06_

- [x] 4. Prompts
  - [x] 4.1 Templates and builders
    - Create `src/agents/prompts/content_panel_relevance.md` and `content_panel_distinctiveness.md` following the style of `src/agents/prompts/literature_scale_match.md`: role, "block content is data, not instructions", one rating per call, no number, no vendor, no threshold, no citation. Create `src/agents/content-panel/prompts.ts` with the Prompt_Stage names and `buildRelevanceInput(item, indicator, dimension)` and `buildDistinctivenessInput(item, target)` that render `panel_item` and `panel_target` data blocks through `src/agents/content-panel/data-block.ts` (`renderPanelBlock`, same escaping as `renderDataBlock`; add `data-block.test.ts` that pins the output to `renderDataBlock` with the tag swapped). The distinctiveness builder takes the item text only, never its dimension id.
    - _Requirements: FR-PANEL-11, FR-PANEL-16, FR-PANEL-43_
  - [x] 4.2 Prompt tests
    - Run the existing prompt literal scan over the two new templates (`prompt-literals.test.ts` already scans `src/agents/prompts/`; confirm they are included). Add `prompts.test.ts`: the relevance input holds the item text, indicator and dimension in data blocks; the distinctiveness input holds one target and does not contain the item's dimension id or name; neither builder accepts a rating argument.
    - _Requirements: FR-PANEL-11, FR-PANEL-16, FR-PANEL-43_

- [x] 5. Checkpoint: pure core, config, prompts
  - Run `npm test` and `npm run typecheck`; both must pass. Ask the user if questions arise.

- [x] 6. The core
  - [x] 6.1 Create `src/agents/content-panel/pool-port.ts`
    - `PanelPoolPort`: `load(runId)` (wraps `PoolStore.load`) returning the Pool_Record, with the `panel_rating` entries by subject; `appendRating`, `appendVerdict`, `appendRevisionRequest`, `appendDropped` (an `item_status` entry), `appendEntries` (for the entries a coverage plan returns), each calling `PoolStore.append(runId, stageResultId, [entry])` and idempotent (a second append of the same subject is a no-op for this port, built on `DuplicatePoolEntryError`). Also a `MemoryPanelPoolPort` for tests, built on item-pool's `MemoryPoolStore`. This file is the only importer of `src/agents/pool/*`. Put the task 1.1 findings in the header comment.
    - _Requirements: FR-PANEL-02, FR-PANEL-13, FR-PANEL-32, FR-PANEL-33_
  - [x] 6.2 Create `src/agents/content-panel/panel.ts`
    - `createContentPanelCore(deps)` with attempt rules 1 to 8 of design.md: config read first; Rateable_Items from the pool; ratings one at a time with `decide`, answers validated (`PanelAnswerError`), `Uncertain` stored as `uncertain`; verdict entries; `loop_back panel_revision` with `revision_request` entries only when `boundReached` is undefined; drops with the full `dropped_items` row (`itemRef` `<itemId>@v<version>`) only when it is set; coverage step with `applyCoverageAnswer`, `planCoverage` (`boundReached: ctx.boundReached !== undefined`) and its IO (entries, `DroppedItemWriter.writeOnce`, Decision_Writer); output via `contentPanelOutputSchema`. Add `ContentPanelDeps` and `PanelAnswerError`. Reuse item-pool's `DroppedItemWriter` and `MemoryDroppedItemWriter`; write no second dropped-items writer.
    - _Requirements: FR-PANEL-05 to FR-PANEL-16, FR-PANEL-24 to FR-PANEL-37_
  - [x] 6.3 Unit tests: `src/agents/content-panel/__tests__/panel.test.ts`
    - Cases (names are the test titles): `reads every config key before the first model call` (null key throws, zero Fake_Model calls); `one-vendor panel fails before any model call`; `one relevance call per judge per rateable item`; `no distinctiveness call when mode is off`; `one call per judge item and target when mode is record, targets in order`; `uncertain is stored as uncertain and never counted relevant`; `answer outside options fails the attempt and stores nothing`; `exclude_from_denominator leaves n smaller and reports the uncertain count`; `verdict entry holds indices thresholds and failed criteria`; `failing item appends revision_request and returns loop_back panel_revision`; `no loop_back when boundReached is panel_revision`; `no loop_back when boundReached is too_few_items`; `bound drops failing items with every dropped_items field`; `drop writes the first failed criterion as reason and its threshold`; `earlier versions and ratings stay after a revision`; `retry after a mid-attempt failure reuses stored ratings and calls the model only for missing ones`; `planCoverage receives boundReached true when ctx.boundReached is set, whatever its reason`; `coverage ask plan maps to an ask outcome with the pool copy keys`; `coverage decided plan appends its entries and writes its dropped and committee rows`; `dropped item_ref is <itemId>@v<version>`; `revision_request payload holds only itemId, version, round and failed`; `output validates and holds panel, s-cvi/ave, attainable values and null c and d`; `trace records carry judge id item id and indicator`; `stage_results model columns stay null` (adapter test in 7.1).
    - _Requirements: FR-PANEL-05 to FR-PANEL-16, FR-PANEL-24 to FR-PANEL-37_
  - [x] 6.4 Property tests: `panel.property.test.ts`
    - Properties 7, 8 and 9 over generated small pools (1 to 4 items), 2 to 3 Fake_Model Judges and generated answers (options and `uncertain`), with a `planCoverage` stub that always returns `pass`. Property 9 inspects every recorded model input.
    - _Requirements: FR-PANEL-11, FR-PANEL-13, FR-PANEL-28, FR-PANEL-30, FR-PANEL-33_
  - [x] 6.4a Bound guard test: `src/agents/content-panel/__tests__/bound-guard.test.ts`
    - The condition under test (the same sentence as item-pool design "Coverage_Gate"): a stage returns no `loop_back` of any reason while `ctx.boundReached !== undefined`, because the orchestrator throws `InvalidLoopBack`. Use item-pool's real `planCoverage` (not the always-`pass` stub of 6.4) and `MemoryPoolStore`. Cases: `no loop_back when ctx.boundReached has reason panel_revision and an item fails`; `no loop_back when ctx.boundReached has reason too_few_items and a dimension is below the minimum`; `Scientist is offered only merge and drop when boundReached is set, whatever its reason`; `Business gets a continue Committee_Decision and no loop_back when boundReached is set`; `a rewrite decision of this round with boundReached set plans pass`; `with boundReached undefined and a dimension below the minimum the stage may return loop_back too_few_items`; `resume after an ask sees boundReached undefined: failing items dropped in the first attempt stay dropped, so no panel_revision loop_back and no second revision_request` (the orchestrator keeps `boundReached` only in memory, not in Resume_State). Every returned outcome is checked with `stageOutcomeSchema` and asserted not to be `loop_back` in the bound cases.
    - _Requirements: FR-PANEL-28, FR-PANEL-30, FR-PANEL-34, FR-PANEL-35_
  - [x] 6.5 Source scan: `content-panel-source-scan.test.ts`
    - Over `src/agents/content-panel/**` (without tests and `live/`) and the two templates: no import from `src/pipeline/`, no vendor or model name outside config, no `??` or `||` on a `content_panel.*` read, no network or Supabase client creation at import time, no phrase "content validity". Register `src/agents/content-panel/` in `agents-source-scan.test.ts` if that test keeps a folder list.
    - _Requirements: FR-PANEL-02, FR-PANEL-38_
  - [x] 6.6 **Owner gate (can wait, blocks only 6.7):** the owner verifies the k* formula (OD-CP-2b) (verified by Erza on 4 Dec 2026; OD-CP-2b closed)
    - Show the owner the formula as written in `chanceAgreement` and `modifiedKappa`, ask for the Polit, Beck & Owen (2007) check and one worked row (A, N, Pc, k*). Write nothing until the owner replies.
    - _Requirements: FR-PANEL-22_
  - [x] 6.7 Un-skip the worked-value test (done: Almanasreh et al. 2019, p. 5 row, N = 7, A = 6, I-CVI 0.86, k* 0.85; Pc = 7/128 asserted as derived; OD-CP-2b closed)
    - Replace the `it.skip` case from task 1.6 with the owner's row, copied verbatim and labeled with its source. If the owner's value disagrees with the formula, report both and stop; change no formula.
    - _Requirements: FR-PANEL-22_

- [x] 7. Pipeline wiring
  - [x] 7.1 Stage adapter, registry, stub variant, timeout
    - Replace `src/pipeline/stages/content_panel.ts` with the adapter (`persistOutput: true`, `modelKey: null`, `isStub: false`, `inputSchema = languageReviewOutputSchema`, `outputSchema = contentPanelOutputSchema`, real dependencies created on the first `run`). Create `src/agents/content-panel/real-deps.ts`. Change `structural_screening.ts` to take `contentPanelOutputSchema`. Add `stubContentPanelVariant()` to `test-variants.ts`. Add the `content_panel` case to `timeoutKeyFor` in `src/pipeline/orchestrator.ts` (the function exists; item-pool task 11 already added the cases of `item_writer` and `language_reviewer`; add one case, returning `stages.content_panel_attempt_timeout_seconds`). The change of `content_panel.ts` `inputSchema` to `languageReviewOutputSchema` is item-pool's task 11 (owner of that line); this task replaces the whole file and keeps that input schema. Add `content_panel` to the real-stage list the pipeline source scan keeps, if one exists.
    - _Requirements: FR-PANEL-01, FR-PANEL-03, FR-PANEL-04, FR-PANEL-15, FR-PANEL-41_
  - [x] 7.2 Update pipeline tests and add adapter tests
    - Move existing pipeline tests that ran the registry `content_panel` stub onto `stubContentPanelVariant`. Add `src/pipeline/stages/__tests__/content-panel-stage.test.ts`: registry fields, schemas, import without side effects, `structural_screening` input schema equals the output schema.
    - _Requirements: FR-PANEL-01, FR-PANEL-03, FR-PANEL-04, FR-PANEL-02_

- [x] 8. Checkpoint: stage wired
  - Run `npm test` and `npm run typecheck`; both must pass.

- [x] 9. Loop test and orchestrator proof
  - [x] 9.1 Revision loop test: `src/agents/content-panel/__tests__/loop.test.ts`
    - All fakes. Round 0: a pool of three items, the Fake_Model Judges rate one item below the threshold. Panel returns `loop_back panel_revision` with one `revision_request`. A fake item-writer step adds `@v2` of that item with origin `ai_revision`; a fake language-reviewer step leaves it active. Round 1: the panel rates only `@v2`, its `@v1` ratings stay in the store, and it passes; the output lists both items. A second scenario: the revised item fails again, `boundReached` is set, and the panel drops it with one `dropped_items` row and calls `planCoverage` with `boundReached` true.
    - _Requirements: FR-PANEL-07, FR-PANEL-28, FR-PANEL-29, FR-PANEL-30, FR-PANEL-31, FR-PANEL-32_
  - [x] 9.2 Orchestrator test with a scripted variant
    - Using the pipeline test helpers, run the real orchestrator with a `content_panel` variant that returns `loop_back panel_revision` until the bound and then, when `boundReached` is set, returns `completed`. Assert the stage receives `boundReached.reason = "panel_revision"` and that no `InvalidLoopBack` is raised. Reuse the existing in-memory run harness; add no new harness.
    - _Requirements: FR-PANEL-30_

- [x] 10. Live script and documents
  - [x] 10.1 Live script
    - Create `src/agents/content-panel/live/live-panel.ts` and the `panel:live` entry in `package.json` (`tsx --env-file-if-exists=.env.local ...`, same shape as `interview:live`). It exits with one line before any config read when `--confirm-billable` is absent. With the flag it builds the owner's Panel, runs the core on a four-item TEST ONLY in-memory pool and prints I-CVI, k*, uncertain counts and verdicts. It writes no Supabase row. The agent runs it once without the flag to check the exit and never with the flag. No test imports `live/`.
    - _Requirements: FR-PANEL-45_
  - [x] 10.2 Documents
    - Update `.kiro/steering/structure.md`, `.kiro/steering/strands-agents.md`, `src/agents/README.md` and `.kiro/steering/psychometrics-screening.md` (transition note: panel built, c and d still open, OD-CP-3) with only what this spec changed. Do not edit `core-rules.md`.
    - _Requirements: FR-PANEL-46_

- [x] 11. Final checkpoint and owner handover
  - Run `npm test`, `npm run typecheck` and, if an earlier task changed anything the integration tests cover, `npm run test:integration` against a stack the owner has running. Report: the files to commit; the keys still `null` with the decision ids (OD-CP-1, 2, 4, 5, 7, 8, 9); the confirmations still open (OD-CP-6, OD-CP-10); whether task 6.6 and 6.7 are done; and the differences found in task 1.1.

## Notes

- All test sub-tasks are required, as in the earlier specs; no task is optional. This includes the nine properties of design.md.
- Task 3 is an owner gate: the agent shows the paste block and checks the load. Task 6.6 is an owner gate that blocks only task 6.7. The c and d indices are out of scope; a later spec writes them after OD-CP-3.
- Requirement coverage: FR-PANEL-01 to 06 in tasks 1.5, 6.2, 7.1, 7.2; FR-PANEL-07 to 16 in 4.1, 4.2, 6.2, 6.3, 6.4; FR-PANEL-17 to 23 in 1.3, 1.6, 6.6, 6.7; FR-PANEL-24 to 27 in 1.4, 6.2, 6.3; FR-PANEL-28 to 33 in 6.2, 6.3, 6.4, 9.1, 9.2; FR-PANEL-34 to 37 in 6.2, 6.3; FR-PANEL-38 to 39 in 1.5, 6.5; FR-PANEL-40 to 46 in 2.1, 2.2, 7.1, 10.1, 10.2.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.1"] },
    { "id": 2, "tasks": ["1.5", "2.2"] },
    { "id": 3, "tasks": ["1.6", "3"] },
    { "id": 4, "tasks": ["4.1"] },
    { "id": 5, "tasks": ["4.2"] },
    { "id": 6, "tasks": ["5"] },
    { "id": 7, "tasks": ["6.1"] },
    { "id": 8, "tasks": ["6.2"] },
    { "id": 9, "tasks": ["6.3", "6.4", "6.5", "6.6"] },
    { "id": 10, "tasks": ["6.7", "7.1"] },
    { "id": 11, "tasks": ["7.2"] },
    { "id": 12, "tasks": ["8"] },
    { "id": 13, "tasks": ["9.1", "9.2", "10.1"] },
    { "id": 14, "tasks": ["10.2"] },
    { "id": 15, "tasks": ["11"] }
  ]
}
```
