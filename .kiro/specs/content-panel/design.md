# Design Document

## Overview

The Content_Panel_Stage runs after `language_reviewer`. It never keeps its own item list. Every attempt rebuilds a Pool_Record from the Item_Pool_Store, finds the Rateable_Items (active, current version without a verdict), asks each Judge, stores each answer, computes indices in pure code, and then either loops back, drops, or hands over to the Coverage_Gate.

```
languageReviewOutput --> [content_panel] --loop_back panel_revision--> item_writer
                              |  (revision_request entries first)
                              +--completed--> structural_screening (stub)
                              +--ask / loop_back too_few_items (from Coverage_Gate)
```

Because the item set comes from the pool, the same code handles round 0, a revision round, an added-item round after `too_few_items`, a retry after a timeout and a rerun with `boundReached`.

## Item-pool interface

Checked against `.kiro/specs/item-pool/` (design.md, requirements.md, tasks.md) on 3 Dec 2026; item-pool code is not in the repository yet. All access goes through one adapter file, `src/agents/content-panel/pool-port.ts`, so a later rename touches one file. Task 1.1 re-reads `src/agents/pool/` once the code exists.

| Item | item-pool name (source) | Used for |
| --- | --- | --- |
| table `public.item_pool_entries` (`run_id`, `seq`, `kind`, `subject`, `payload`), unique `(run_id, kind, subject)` and `(run_id, seq)` | SC-IP1 | rating cache and idempotency |
| eight entry kinds; this spec writes `panel_rating`, `revision_request` and `item_status` and reads `item_version`, `item_status`, `language_flag`, `coverage_decision` | `pool/schemas.ts` | everything below |
| `PoolStore.load(runId): Promise<PoolRecord>` and `PoolStore.append(runId, stageResultId, entries[]): Promise<PoolEntry[]>` (one statement, all or nothing, store assigns `seq`); `DuplicatePoolEntryError`, `PoolSeqConflictError` | `pool/pool-store.ts` | storage |
| `buildPoolRecord`, `PoolRecord` (`entries`, `items`, `itemIds`), `ItemState` (`current`, `status`), `activeItems`, `effectiveDimensionOf`, `activeCountByDimension` | `pool/record.ts` | Rateable_Items, coverage input |
| `itemVersionSchema`: `itemId`, `version`, `text`, `dimensionId`, `indicatorId`, `direction` (always `aligned`), `feature`, `context`, `origin`, `round`, `basedOnVersion` | `pool/schemas.ts` | prompt data blocks |
| `panel_rating` payload is an unnarrowed JSON object; this spec narrows it with `panelRatingPayloadSchema` | `pool/schemas.ts` | no migration here |
| `item_status` payload `{ itemId, status, stage, reason, round }`, subject `<itemId>:<status>:<stage>:r<round>` | `pool/subjects.ts` | drops |
| `revision_request` payload `{ itemId, version, round, failed }`, subject `<itemId>@v<version>`; `failed` holds criterion names only | `pool/schemas.ts` | revision loop |
| `DroppedItemWriter.writeOnce(row)` with `DroppedItemRow { runId, itemRef, stage, reason, metricValues, thresholdValue, configHash }`; `MemoryDroppedItemWriter` | `pool/dropped-writer.ts` | `dropped_items` |
| `planCoverage({ record, creatorRole, minimum, boundReached, round, stage, dimensions })` (pure, returns `pass`, `ask` or `decided`) and `applyCoverageAnswer(...)`; purposes `coverage:<dimensionId>` and `coverage_merge:<dimensionId>`; `parseCoveragePurpose` | `pool/coverage.ts`, `pool/purpose.ts` | final step |
| the gate does no IO; the calling stage appends `entries`, writes `dropped` rows through `DroppedItemWriter` and `committee` rows through a Decision_Writer | item-pool design "Coverage_Gate" | final step |

**The exact condition (the same sentence stands in item-pool design "Coverage_Gate" and structural-and-rehearsal).** `StageContext.boundReached` is `{ reason: LoopReason }` or `undefined`; the orchestrator sets it when this stage's earlier `loop_back` was refused because its Loop_Bound was reached, for either reason (`too_few_items`: `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business`; `panel_revision`: `content_panel.max_revision_rounds`), and throws `InvalidLoopBack` for any `loop_back` returned while it is set. So this stage returns no `loop_back` of any reason while `ctx.boundReached !== undefined`. The gate's `boundReached` argument is a plain boolean, and the adapter passes `ctx.boundReached !== undefined` (any reason, `panel_revision` included). The orchestrator keeps the flag only in memory: after an `ask` the resumed attempt sees `undefined`. Failing items already dropped in the first attempt stay dropped (the pool is the memory), so the resumed attempt returns no `panel_revision` either; the gate may offer `rewrite` again after resume, which the orchestrator then refuses by count (item-pool design "Known limit"). Task 6.4a tests all of this. With it true, a Scientist is offered `merge` and `drop` only and a Business Creator gets a `continue` Committee_Decision (item-pool FR-ITEM-9.9, 9.10, OD-IP-6). No extra flag is needed.

`languageReviewOutputSchema` (item-pool design) is `z.strictObject({ report, responseFormat, plan, round, activeItemIds, reviewedItemIds, droppedItemIds, metrics })`. The panel parses its input with it and reads `report` and `round` only.
## Files

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/agents/content-panel/schemas.ts` | new | `panelRatingPayloadSchema`, `contentPanelOutputSchema`, id helpers `ratingSubject`, `verdictSubject` |
| `src/agents/content-panel/indices.ts` | new | `tally`, `iCvi`, `chanceAgreement`, `modifiedKappa`, `sCviAve`, `attainableICviValues` (pure) |
| `src/agents/content-panel/verdict.ts` | new | `panelVerdict(indices, thresholds)` (pure) |
| `src/agents/content-panel/targets.ts` | new | `comparisonTargets(report, dimensionId)` (pure) |
| `src/agents/content-panel/pool-port.ts` | new | the only importer of `src/agents/pool/*`; `PanelPoolPort` |
| `src/agents/content-panel/prompts.ts` | new | Prompt_Stage names, `buildRelevanceInput`, `buildDistinctivenessInput` |
| `src/agents/content-panel/data-block.ts` | new | `PanelBlockTag` (`panel_item`, `panel_target`), `renderPanelBlock(tag, value)`; same escaping as `renderDataBlock`, pinned by a test (as item-pool D-IP8) |
| `src/agents/content-panel/panel.ts` | new | `createContentPanelCore(deps)`, `ContentPanelDeps` |
| `src/agents/content-panel/real-deps.ts` | new | lazy real dependencies |
| `src/agents/content-panel/live/*` | new | owner-only live script |
| `src/agents/prompts/content_panel_relevance.md`, `content_panel_distinctiveness.md` | new | templates; versions already in `model-config.yaml` |
| `src/pipeline/stages/content_panel.ts` | replaced | stage adapter |
| `src/pipeline/stages/structural_screening.ts` | changed | `inputSchema` = `contentPanelOutputSchema` |
| `src/pipeline/stages/test-variants.ts` | changed | `stubContentPanelVariant()` |
| `src/pipeline/orchestrator.ts` | changed | `timeoutKeyFor` returns `stages.content_panel_attempt_timeout_seconds` for `content_panel` (item-pool extends the same function; add one case) |
| `src/lib/config/schemas/procedure.ts`, `runtime.ts`, `copy.ts` | changed | new keys and refinements |
| `app-config/pipeline-runtime.yaml`, `copy-text.yaml`, `README.md` | changed | committed `null` keys and notes (`psychometric-procedure.yaml` is owner-only) |

## Pure index functions

```ts
// src/agents/content-panel/indices.ts
export type UncertainRule = "count_as_not_relevant" | "exclude_from_denominator";
export type RatingAnswer = string; // an option, or the literal "uncertain"

export interface Tally { a: number; n: number; uncertain: number }

export function tally(
  answers: readonly RatingAnswer[],           // one per Judge, config order
  relevant: ReadonlySet<string>,              // content_panel.relevant_options
  rule: UncertainRule,                        // content_panel.uncertain_rule
): Tally;
// a: answers in `relevant`; "uncertain" never counts. n: answers.length (count_as_not_relevant)
// or answers.length - uncertain (exclude_from_denominator).

export function iCvi(t: Tally): number | null;                  // n === 0 ? null : a / n
export function chanceAgreement(n: number, a: number): number;  // C(n,a) * 0.5 ** n; RangeError if n<1, n>50, a<0, a>n
export function modifiedKappa(i: number, pc: number): number | null; // pc >= 1 ? null : (i - pc) / (1 - pc)
export function sCviAve(values: readonly (number | null)[]): number | null; // mean of non-null; null if none
export function attainableICviValues(judgeCount: number): number[];        // [0/n ... n/n], n = judgeCount
```

`chanceAgreement` computes the binomial coefficient with an integer multiplicative loop.

```ts
// shortcut: n <= 50 keeps C(n, a) below 2^53; a Panel is a handful of Judges. Upgrade to BigInt if a panel ever exceeds 50.
// Source of the formula: Polit, Beck & Owen (2007) as cited by Almanasreh et al. (2019); owner verified it 4 Dec 2026 (OD-CP-2b, closed).
```

The factor `0.5` belongs to the formula. It gets a comment, not a config key, and the prompt literal scan does not cover `.ts` files. `exclude_from_denominator` with every Judge uncertain gives n = 0, so I-CVI and k* are `null` and the verdict is `fail: no_valid_ratings`.

```ts
// src/agents/content-panel/verdict.ts
export type Comparison = "gte" | "gt";
export interface PanelThresholds {
  iCvi: number; iCviCmp: Comparison;
  kappaStar: number; kappaStarCmp: Comparison;
}
export type FailedCriterion =
  | "no_valid_ratings" | "kappa_star_undefined"
  | "i_cvi_below_threshold" | "kappa_star_below_threshold";
export function panelVerdict(
  v: { iCvi: number | null; kappaStar: number | null; n: number; pc: number | null },
  t: PanelThresholds,
): { verdict: "pass" | "fail"; failed: FailedCriterion[] };
```

Rules: `n === 0` gives `["no_valid_ratings"]` and nothing else. `pc === 1` gives `kappa_star_undefined`; the I-CVI test still runs. Otherwise I-CVI and k* are each tested with their own direction; `failed` lists every miss in this order: `i_cvi_below_threshold`, `kappa_star_below_threshold`. The first entry is the `dropped_items.reason`. No epsilon is used: the comparison is on the exact float, as the threshold is owner data.

```ts
// src/agents/content-panel/targets.ts
export interface ComparisonTarget { id: string; kind: "own" | "dimension" | "orbiting"; name: string; definition: string }
export function comparisonTargets(report: LiteratureReport, dimensionId: string): ComparisonTarget[];
// order: own dimension first, other dimensions in report order, then orbiting constructs in report order.
// ids: "d<i>" or "oc<n>" (n = 1-based position in report.orbitingConstructs; each has `id`, `name`, `definition` as a statement object, text in `definition.text`). Dimension text is `report.framework.dimensions[].definition.text`; indicator text is `...indicators[].description.text` (an indicator has `id` and `description`, no `name` and no `definition`)
```

## Rating subjects and payloads

Subjects (unique per `(run_id, kind, subject)` in the store):

| Subject | Example |
| --- | --- |
| rating | `judge_1:it-3@v2:relevance`, `judge_2:it-3@v2:distinctiveness:oc1` |
| verdict | `panel:it-3@v2:verdict` |
| revision request | `it-3@v2` (item-pool owns this kind and its payload `{ itemId, version, round, failed }`; this spec writes it) |
| dropped item status | `it-3:dropped:content_panel:r1` (item-pool `subjects.ts`; payload `{ itemId, status: "dropped", stage: "content_panel", reason, round }`) |

item-pool's `expectedSubject` table has no row for `panel_rating`, so these two subjects are this spec's own; they follow the `<itemId>@v<version>` base that item-pool uses. `dropped_items.item_ref` is `<itemId>@v<version>` (item-pool `DroppedItemRow`), never the bare Item_Id.

```ts
// src/agents/content-panel/schemas.ts
export const panelRatingPayloadSchema = z.discriminatedUnion("criterion", [
  z.strictObject({ criterion: z.literal("relevance"), judgeId, vendor, modelId, itemId, version, answer: z.string().min(1), round }),
  z.strictObject({ criterion: z.literal("distinctiveness"), judgeId, vendor, modelId, itemId, version, targetId: z.string().min(1), answer: z.string().min(1), round }),
  z.strictObject({
    criterion: z.literal("verdict"), itemId, version, round,
    a: z.number().int().nonnegative(), n: z.number().int().nonnegative(), uncertain: z.number().int().nonnegative(),
    uncertainRule: z.enum(["count_as_not_relevant", "exclude_from_denominator"]),
    iCvi: z.number().nullable(), pc: z.number().nullable(), kappaStar: z.number().nullable(),
    thresholds: z.strictObject({ iCvi: z.number(), iCviCmp: z.enum(["gte", "gt"]), kappaStar: z.number(), kappaStarCmp: z.enum(["gte", "gt"]) }),
    verdict: z.enum(["pass", "fail"]), failed: z.array(z.string()),
  }),
]);

export const contentPanelOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  round: z.number().int().nonnegative(),
  activeItemIds: z.array(itemIdSchema),
  droppedItemIds: z.array(itemIdSchema),            // dropped in this attempt
  panel: z.array(z.strictObject({ judgeId: z.string(), vendor: z.string(), modelId: z.string() })),
  uncertainRule: z.enum(["count_as_not_relevant", "exclude_from_denominator"]),
  attainableICviValues: z.array(z.number()),
  revisionRoundsUsed: z.number().int().nonnegative(),   // distinct `round` values among this run's revision_request entries; report-and-review panelSection reads it
  sCviAve: z.number().nullable(),
  sCviMeetsThreshold: z.boolean().nullable(),       // null when sCviAve is null
  items: z.array(z.strictObject({
    itemId: itemIdSchema, version: z.number().int().positive(),
    a: z.number().int(), n: z.number().int(), uncertain: z.number().int(),
    iCvi: z.number().nullable(), kappaStar: z.number().nullable(),
    c: z.null(), d: z.null(),
    verdict: z.enum(["pass", "fail"]), failed: z.array(z.string()),
    dropped: z.boolean(),
  })),
  copyKeys: z.strictObject({ label: z.literal("labels.llm_content_screening"), statement: z.literal("statements.llm_judges") }),
});
```

The output holds one `items` row per item whose current version has a verdict, including dropped items. Item texts are not copied; later stages read them from the pool, as in the item-writer output.

## Attempt rules

`createContentPanelCore(deps).run(ctx)` does the following in order. A step that throws fails the Stage_Attempt; entries already stored stay.

1. **Config.** Read `content_panel.{relevance_options, relevant_options, uncertain_rule, distinctiveness_mode, i_cvi_threshold, i_cvi_comparison, kappa_star_threshold, kappa_star_comparison, s_cvi_ave_threshold, max_revision_rounds, min_items_per_dimension}`, `distinctiveness_options` only when the mode is `record`, the two question copy keys, the Coverage_Gate copy keys (`pool.coverage_question`, `pool.merge_question`, `pool.option_rewrite`, `pool.option_merge`, `pool.option_drop`, `pool.option_continue`, `pool.committee_rationale`, owned by item-pool), both prompt versions, and `getJudges()`. Compute the `config_hash` the other stages use. A Null_Value throws `ConfigError` naming the key, before any model call.
2. **Input.** Parse `ctx.input` with `languageReviewOutputSchema`. `round = ctx.resumeState.loopRound`.
3. **Pool.** `record = await pool.load(ctx.runId)` (a Pool_Record; the port also exposes `panel_rating` entries by subject). `toRate` = active items whose current version has no `verdict` entry.
4. **Ratings.** For each item in `toRate` (pool order), for each Judge (config order), for each criterion (`relevance`, then each Comparison_Target when the mode is `record`): skip if the subject exists; else call `decide` (below), validate the answer, append the entry. Calls run one at a time. `// shortcut: sequential calls, a few dozen items times a few Judges fits the attempt timeout; add bounded concurrency if the owner's timeout key proves too tight.`
5. **Verdicts.** For each item in `toRate`, `tally` the relevance answers of all Judges, compute indices, `panelVerdict`, append one `verdict` entry.
6. **Decide the path.** Failing items = active items whose current verdict is `fail` (this includes items rated in an earlier attempt of this round).
   - Failing items exist and `ctx.boundReached === undefined`: append a `revision_request` per failing Item_Version that has none (payload `{ itemId, version, round, failed }`, criterion names only), then return `{ kind: "loop_back", reason: "panel_revision" }`.
   - Failing items exist and `ctx.boundReached !== undefined`: for each, append `item_status` `dropped` (payload with `stage: "content_panel"`, `reason` the first failed criterion, `round`) and call `DroppedItemWriter.writeOnce` with `itemRef` `<itemId>@v<version>`, once. The store makes the status append idempotent (unique subject); `writeOnce` checks run, `item_ref`, `stage` and `reason` before inserting.
   - No failing items: continue.
7. **Coverage.** The gate is pure and does no IO (item-pool D-IP4), so this stage runs the IO. Re-load the record. When `ctx.answer` is set, call `applyCoverageAnswer` first (purpose, shown options and interrupt id as the stage context carries them) and append its `entries` and write its `dropped` rows. Then `plan = planCoverage({ record, creatorRole: ctx.creatorRole, minimum: content_panel.min_items_per_dimension, boundReached: ctx.boundReached !== undefined, round, stage: "content_panel", dimensions })`. Map the plan: `pass` continues to step 8; `ask` returns `{ kind: "ask", question, options, purpose }` with the `pool.*` copy keys; `decided` appends `entries`, writes `dropped` rows with `DroppedItemWriter`, writes `committee` rows with the Decision_Writer (rationale from `pool.committee_rationale`; `{choice}` is filled with the option label, `rewrite` → `pool.option_rewrite` and `continue` → `pool.option_continue`, never the raw code), then returns `loop_back` `too_few_items` or continues to step 8 when the outcome is `pass`.
8. **Output.** Re-read the pool, compute S-CVI/Ave over active items with a non-null I-CVI, compare with `s_cvi_ave_threshold`, build and validate `contentPanelOutputSchema`, return `completed`.

Why a loop_back is safe from the orchestrator's view: the stage returns `panel_revision` only when `boundReached` is undefined, and the orchestrator itself checks `loopCounts.panel_revision + 1 > max_revision_rounds` and reruns the stage with `boundReached`. A coverage `loop_back too_few_items` is also returned only when `boundReached` is undefined (the adapter passes `boundReached: true` to `planCoverage` for a bound of any reason), so `InvalidLoopBack` ("returned loop_back again after its bound was reached") cannot occur.

Order of drop before coverage matters: the gate must count items after drops, so step 6 runs before step 7.

### One decide call

```ts
const built = deps.buildModel(judge.id);                  // buildModel(judgeId), cached per attempt
const criterion: Criterion = {
  key: "relevance",                                        // or `distinctiveness:${target.id}`
  question: renderQuestion(copy.relevance_question),       // Owner_Wording_Key, never a literal
  choices: relevanceOptions as [string, ...string[]],
  allowUncertain: true,
};
const result = await decide({ built, prompt, input, criterion,
  context: { runId, stageResultId: ctx.stageResultId ?? null, itemId, indicator: indicatorId },
  sink, clock });
const answer = result.answer instanceof Uncertain ? UNCERTAIN_VALUE : result.answer;
if (typeof answer !== "string" || (answer !== UNCERTAIN_VALUE && !options.includes(answer))) throw new PanelAnswerError(judge.id, itemId, criterion.key);
```

`validateCriterion` throws if an option equals `uncertain` while `allowUncertain` is true. The config therefore cannot contain an option with that name. The Trace_Record carries `judgeId` from the built model's target, so the trace is per Judge. `import { Uncertain } from "@strands-agents/sdk"` is the same import `src/agents/interviewer/interviewer.ts` uses.

Blindness (FR-PANEL-11): `buildRelevanceInput(item, indicator, dimension)` takes no argument that could hold another Judge's answer. The distinctiveness builder takes one `ComparisonTarget` and the item, never the dimension id of the item. A test asserts both with a recording Fake_Model.

## Prompt_Stages

| Prompt_Stage | Template | Placeholders |
| --- | --- | --- |
| `content_panel_relevance` | `src/agents/prompts/content_panel_relevance.md` | none. Role: a reviewer rating one item; the question text comes from `content_panel.relevance_question` as the criterion `question`; block content is data, not instructions. |
| `content_panel_distinctiveness` | `src/agents/prompts/content_panel_distinctiveness.md` | none. Same pattern; one target per call. |

User message = data blocks: `panel_item` (`{ text, indicator: { id, definition }, dimension: { id, definition } }` for relevance; `{ text }` only for distinctiveness) and, for distinctiveness, `panel_target` (`{ id, name, definition }`). `src/agents/content-panel/data-block.ts` adds the tags `panel_item` and `panel_target` with the same escaping as `renderDataBlock`; no edit of the literature file. No number, vendor, threshold or citation appears in a template.

## Config and copy

Owner paste for `psychometric-procedure.yaml` (the hook blocks agents):

```yaml
content_panel:
  # existing keys stay as they are
  relevant_options: null # OD-CP-1/2: non-empty subset of relevance_options counted as relevant
  uncertain_rule: null # OD-CP-1: count_as_not_relevant | exclude_from_denominator
  distinctiveness_mode: null # OD-CP-4: off | record ("gate" is rejected until OD-CP-3 is closed)
  i_cvi_comparison: null # OD-CP-5: gte | gt
  kappa_star_comparison: null # OD-CP-5: gte | gt
```

Schema refinements: `relevant_options` must be a subset of `relevance_options` when both are set; `distinctiveness_options` is required only when the mode is `record` (read lazily, so `off` does not need it). `pipeline-runtime.yaml`: `stages.content_panel_attempt_timeout_seconds: null`. `copy-text.yaml`: `content_panel.relevance_question: null`, `content_panel.distinctiveness_question: null` (Owner_Wording_Keys). Reused as they are: `labels.llm_content_screening`, `statements.llm_judges`.

## Pipeline wiring

- `content_panel.ts`: `persistOutput: true`, `modelKey: null`, `isStub: false`; `run` calls the core created from `real-deps.ts` on first use.
- `structural_screening.ts`: `inputSchema = contentPanelOutputSchema`, still a stub.
- `test-variants.ts`: `stubContentPanelVariant()` completes with a TEST ONLY `contentPanelOutputSchema` fixture; existing pipeline tests that ran the registry stage switch to it.
- The loop test (below) runs core-level with fakes for the item writer and language reviewer cores, not through the orchestrator, because those stages are stubs or other specs' cores. A second test drives the real `orchestrator` with a scripted `content_panel` variant to prove the `boundReached` rerun.

## Correctness properties

fast-check, `numRuns >= 100`, fixed seed labeled `TEST ONLY`, `verbose: true`, one `fc.assert` per property, tag comment `// Feature: content-panel, Property N: <title>`.

| N | Property | File |
| --- | --- | --- |
| 1 | I-CVI in [0,1]; Pc in (0,1]; k* at most I-CVI when Pc is below 1; A = N gives k* = 1 | `indices.property.test.ts` |
| 2 | For fixed N, raising A never lowers I-CVI | `indices.property.test.ts` |
| 3 | `tally`: `uncertain` never counted as relevant; N follows the rule; uncertain count equals the number of `uncertain` answers | `indices.property.test.ts` |
| 4 | `panelVerdict`: `pass` iff every active criterion meets its threshold with its direction; `failed` is empty iff `pass`; `n = 0` gives exactly `["no_valid_ratings"]` | `verdict.property.test.ts` |
| 5 | `comparisonTargets`: own dimension first, no duplicates, count = dimensions + orbiting constructs | `targets.property.test.ts` |
| 6 | `panel_rating` payload round trip: serialize, parse, equal | `schemas.property.test.ts` |
| 7 | Core: `loop_back panel_revision` is returned iff a failing item exists and `boundReached` is undefined; never any `loop_back` when `boundReached` is set | `panel.property.test.ts` |
| 8 | Core: running the same attempt twice on the same store makes zero model calls the second time and adds no entry | `panel.property.test.ts` |
| 9 | Core: no model input of any call contains an answer string produced by another Judge for the same item | `panel.property.test.ts` |

## Error handling

- ConfigError on any null key or a one-vendor Panel, before the first model call (FR-PANEL-05, FR-PANEL-06).
- Answer outside the options: `PanelAnswerError` naming Judge, Item_Id, criterion key; the Stage_Attempt fails and the retry rules apply. Entries already stored stay and are reused on the retry.
- `TraceWriteError` and store errors propagate, naming the table. `DuplicatePoolEntryError` on a subject that the attempt itself just checked means a concurrent writer: fail loudly.
- Pool with no Rateable_Item and no failing item: the stage goes straight to the Coverage_Gate and output, with no model call.

## Testing Strategy

- Vitest and fast-check as in the earlier specs. Tests use Fake_Models from `src/agents/__tests__/fake-model.ts` built into two vendors by a fake `buildModel`, `MemorySink`, an in-memory `PanelPoolPort` (over item-pool's `MemoryPoolStore`), item-pool's `MemoryDroppedItemWriter` and an injected `planCoverage` stub that records its arguments (the real gate is item-pool's to test). Every test file that calls `decide()` calls `resetRejectedPairsForTests()` in `beforeEach`.
- Unit and example tests: `panel.test.ts` (config order, null keys, one-vendor Panel, ratings stored and reused, `uncertain` stored as `uncertain`, answer outside options, mode `off` and `record`, `exclude_from_denominator`, verdict entry content, revision requests, drops with all `dropped_items` fields, `boundReached` of each reason, Coverage_Gate arguments), `loop.test.ts` (revision round with fake item-writer and language-reviewer steps: the panel rates only the revised item, an earlier version keeps its ratings), `content-panel-source-scan.test.ts` (no vendor literal, no "content validity", no config default, no import from `src/pipeline/`), `content-panel-stage.test.ts` (registry entry, schemas), config tests for the new keys.
- No database test: this spec changes no table. The `panel_rating` payload is validated in code.
- `content-panel` live script: `npm run panel:live -- --confirm-billable` builds the owner's Panel, runs the core on a TEST ONLY four-item pool in memory, prints I-CVI, k* and verdicts, and writes no Supabase row. Without the flag it prints one line and exits before any config read. The owner runs it; no task does.

## Documents

`structure.md` (new folder and files), `strands-agents.md` (judge calls through `decide`), `app-config/README.md` (new keys), `src/agents/README.md` (folder), steering `psychometrics-screening.md` gets a transition note: panel built, c and d still open. No edit of `core-rules.md` open-question list (the owner updates it).

## Design choices

### Accepted by the owner

None yet. The Owner decisions table in requirements.md lists what the owner decides.

### Other design choices (reversible in the task phase)

- Rateable_Items come from the pool (no verdict for the current version), not from the language reviewer's changed list. A change of the reviewer output cannot break the panel.
- Verdicts are stored as `panel_rating` entries with criterion `verdict`, so the loop-back rerun needs no extra table and the report can show the thresholds used.
- Sequential calls (see step 4).
- The panel output lists every item with a verdict, so the reporter needs no pool read for the table of indices.
- Distinctiveness is stored but unused until a later spec adds c and d.

## Owner items before a live run

Owner decisions OD-CP-1, 2, 2b (test only), 4, 5, 7, 8, 9 and the keys listed in requirements.md "Null config keys to fill". OD-CP-3 blocks nothing here. OD-CP-6 and OD-CP-10 are confirmations.
