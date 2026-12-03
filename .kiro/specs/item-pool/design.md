# Design Document: item-pool

## Overview

This design replaces the `item_writer` and `language_reviewer` Stub_Stages with two real stages that share one store, the Item_Pool_Store. It implements requirements.md (FR-ITEM-1 to FR-ITEM-14, FR-LANG-1 to FR-LANG-8). It adds no psychometric value and no owner wording. Every number, flag choice and text is read through the Config_Loader or the Prompt_Registry and stops the run with `ConfigError` while `null`.

The design has six parts:

1. **Pool core** (FR-ITEM-11, `src/agents/pool/`): identifiers, Zod schemas of the eight entry kinds, the pure Pool_Record builder, the store interface with an in-memory and a Supabase implementation, and one migration (SC-IP1).
2. **Item_Writer_Stage** (FR-ITEM-1 to 8, 10, 12, 13): a pure Pool_Plan, one traced structured call per indicator, revision and added-item calls after a loop back, no model call on a retry.
3. **Coverage_Gate** (FR-ITEM-9): two pure functions that plan what a stage does when a dimension is under the minimum. Later stages run the plan.
4. **Language_Reviewer_Stage** (FR-LANG-1 to 7): a registry of Flag_Specs, one `decide()` per item per decision key, one trigger-quote call per raised flag, defects drop items, a promise limiter for concurrency.
5. **Wiring** (FR-ITEM-10, FR-LANG-4): stage adapters, stub variants, registry and input schemas, per-stage timeout keys, source scans.
6. **Config, copy, prompts, tests and two owner-only live scripts** (FR-ITEM-14, FR-LANG-7, 8).

## Verified facts

The draft files marked these as unverified. Each was checked in the repo on 3 Dec 2026 (the working tree includes uncommitted literature-agent work).

| Claim | Where | Result |
| --- | --- | --- |
| `decide()` takes one `Criterion` and returns `answer: string \| boolean \| Uncertain` | `src/agents/decision/decide.ts`, `criterion.ts` | True. It returns no quote and no rationale, so FR-LANG-3 needs its own call. `validateCriterion` rejects a choice equal to `"uncertain"` when `allowUncertain` is true. |
| `runTracedStructuredCall` writes one Trace_Record per call; `StructuredCallKind` is a closed union | `src/agents/structured/traced-structured-call.ts` | True. The union has `interview_question`, `nearby_construct`, `interview_brief`, `theory_question`, `committee_decision`, `framework_revision`; this spec adds three kinds. The file is already modified by literature-agent; the edit is one line in the union. |
| On `loop_back` the orchestrator reruns `item_writer` with the stored Literature_Report | `src/pipeline/orchestrator.ts` (loop_back section), `resume-state.ts` (`itemWriterInput`) | True. The writer gets no loop reason. It must learn what to do from the Pool_Record, hence the store. |
| `language_reviewer` can loop back | `orchestrator.ts` rejects a loop back only at or before `item_writer` | True in the orchestrator, but this spec never returns it from `language_reviewer` (FR-LANG-2.7). |
| `boundReached` goes to the stage that asked for the loop, not to `item_writer` | `orchestrator.ts` (bound reached branch) | True. The Coverage_Gate runs in the asking stage. |
| `literatureReportSchema` ids | `src/agents/literature/schemas.ts` | Dimension ids match `^d[1-9][0-9]*$`, indicator ids `^d[1-9][0-9]*\.i[1-9][0-9]*$`. Orbiting constructs and `theoryChoices` with `resolution` (`by` is `creator` or `committee`) exist. Optional fields (absent in an older report): `existingScales[].note`, `theoryChoices[].briefField`, `briefAlternativeIndex`, `resolution.followedBrief`, `resolution.rationale`, `framework.revisedAfterTheory`. The framework is already revised to follow every resolution; this spec assumes none of the optional fields and re-applies no resolution. The brief is `brief.checklist.*` (`construct_definition`, `target_population`, `intended_dimensions`, `time_frame`, `context_of_use`). |
| `dropped_items` columns | `supabase/migrations/20261130030918_create_pipeline_traceability.sql` | `run_id`, `item_ref`, `stage`, `reason`, `metric_values`, `threshold_value`, `config_hash`. No unique key, so the writer checks before it inserts (D-IP7). |
| `agent_decisions` columns | same file | `run_id`, `stage`, `decision`, `rationale` not null, `details`. |
| Store pattern | `supabase/migrations/20261203090000_literature_research_entries.sql` | Reused for SC-IP1 with a different kind list and subject rule. |
| `renderDataBlock` tags are a closed union | `src/agents/literature/data-block.ts` | True: `interview_brief`, `tool_result`, `theory_choice`, `scale_entry`. The file belongs to the literature agent (it gained tags `creator_answers`, `framework_draft`, `theory_resolutions`, `available_works`), so this spec adds its own `src/agents/pool/data-block.ts` with the same escaping and a test that pins the two to the same output (D-IP8). |
| Config hash helper | `src/lib/config/hash.ts` exports `getConfigHash`, `getConfigHashes` | True. `dropped_items.config_hash` uses `getConfigHash`. |
| Prompt files are named after Prompt_Stages and carry a `version:` header and `{{name}}` placeholders | `src/agents/prompt-registry/template.ts`, `src/lib/config/prompt-stages.ts` | True. Every new template needs an entry in `PROMPT_STAGES` and `prompt_versions`. |
| Agents source scan | `src/agents/__tests__/agents-source-scan.test.ts` | Forbids `any`, `??`/`||`/default parameters on config reads, `Agent` construction outside the two structured helpers. The new code obeys all three. |
| `stages.language_reviewer` and `stages.item_writer` in `model-config.yaml` | file | All `null`. Both prompt versions exist (`item_writer`, `language_reviewer` at `0.1.0`). |
| `timeoutKeyFor(stage)` | literature-agent design, "Orchestrator change" | Exists in `orchestrator.ts` today (literature key for `literature`, else `stages.attempt_timeout_seconds`). Task 11.1 extends it and stops if it is absent (D-IP9). |

Not verifiable now: rate limits of the model vendors (the concurrency key stays an owner value), and the exact `ConfigError` text for a failed `isSet` (not needed).

## Design decisions

| Id | Decision | Reason |
| --- | --- | --- |
| D-IP1 | One store, eight declared kinds, narrowed by later specs | The orchestrator passes only the Literature_Report back to `item_writer`, so revision requests, flags and ratings cannot live in Resume_State. Declaring every kind now means specs 03 to 05 need no migration. |
| D-IP2 | The stage output carries ids, not item texts | `stage_results.metrics.output` and `resume_state.stageInput` stay small. Later stages read texts from the store. |
| D-IP3 | The store assigns `seq` and appends a batch in one statement | An item version and its status change are stored together or not at all. A conflict is surfaced, not retried, so no retry bound literal exists. |
| D-IP4 | The Coverage_Gate is pure and returns a plan | The stages that call it own the IO (asking, `agent_decisions`, `dropped_items`). One module is tested here and wired by specs 03 and 04. |
| D-IP5 | `merge` is a view over the pool | A merge decision remaps the Effective_Dimension; item ids, dimension ids and indicator ids never change, so FR-STRUCT can still score against the intended assignment. shortcut: one level of merge, no chain of merges; upgrade when a run can merge twice. |
| D-IP6 | Concurrency is across items; the flags of one item run in sequence | "No more calls after a drop" needs order within an item. At most one call per item is in flight, so `decisions.max_concurrent` bounds calls in flight. |
| D-IP7 | `dropped_items` has no unique key, so the writer selects then inserts | No migration for it. shortcut: relies on one worker per run (claim protocol), upgrade to a unique index if two workers can ever share a run. A reconcile step at attempt start writes missing rows for drops already stored. |
| D-IP8 | Own data-block helper in `src/agents/pool/data-block.ts` | Avoids editing uncommitted literature code. |
| D-IP9 | Wiring tasks come last and check the literature-agent wiring | The shared pipeline files (`registry.ts` neighbours, `orchestrator.ts`, `test-variants.ts`) are touched by that spec too. |
| D-IP10 | `negation` is one options decision covering two YAML flags | One call per item instead of two, and the PRD lists `negation` as none, single or multiple. |
| D-IP11 | Quote and decision are separate entries | The paid decision survives a failed quote call and a retry. |
| D-IP12 | Context blocks `construct` and `population` for five flags | A live language run judged "I believe I can handle what Monday brings" as not reverse-worded at item level while `direction_mixed` was raised at scale level: `direction` asks whether stronger agreement means less of the construct, but its call received only the item text, so the model could not know the construct. `jargon`, `reading_load` and `endorsement_extreme` refer to "the target population" and received no population. Each now gets exactly one extra data block (`construct` or `population`) and its criterion text names that block. The five texts changed, so they need re-approval (OD-IP-8) and are at version 0.2.0. |

## Architecture

### One Stage_Attempt of the Item_Writer_Stage

1. Parse `ctx.input` with `literatureReportSchema`. Read config: `item_generation.*` (four keys), `item_generation.response_format`, `content_panel.min_items_per_dimension`, `structured_output_attempts`. A null key throws `ConfigError` before any model call.
2. Load the Pool_Record of `ctx.runId`. Load every prompt (`item_writer`, `item_writer_examples`, `item_writer_revision`).
3. Compute the Pool_Plan with `planPool`. If the planned total exceeds `max_pool_size`, return `{ kind: "pool_too_large" }` (the adapter throws `NonRetryableStageFailure`).
4. **Initial pool.** For each indicator in framework order whose stored `ai_initial` count is below its planned count, make one `item_generation` call for the missing count, build the item versions in code, drop duplicates, and append them in one batch.
5. **Revisions.** For each open `revision_request` (in `seq` order), make one `item_revision` call and append the new version.
6. **Added items.** For each open `rewrite` Coverage_Decision (in dimension order), plan the added counts and make one `item_generation` call per indicator with a non-zero count, with Item_Origin `ai_added`.
7. Build `itemWriterOutputSchema` from the final Pool_Record and return `completed`.

A retry after a timeout enters at step 4 with the stored state, so finished indicators are never regenerated. Step 4 is skipped when complete; steps 5 and 6 are skipped when nothing is open (FR-ITEM-12.1, 12.7).

### One Stage_Attempt of the Language_Reviewer_Stage

1. Parse `ctx.input` with `itemWriterOutputSchema`. Read config: the two flag lists, `active_flags`, `uncertain_defect_rule`, `decisions.max_concurrent`. Validate the Active_Flag_Set against the registry and the lists, and load the system prompt, the `language_trigger` prompt and the Flag_Criterion of every active decision key. Any failure throws `ConfigError` or returns `{ kind: "flag_config_invalid" }` before any model call.
2. Load the Pool_Record. Reconcile: for every `item_status` entry written by `language_reviewer` that has no `dropped_items` row, write the row.
3. Review_Set = `changedItemIds` whose current status is `active`.
4. Run one task per item through `runLimited(tasks, max)`. Task for item X: for each item-level decision key in registry order (defect keys first), (a) reuse the decision entry or call `decide()` and append the entry; (b) if a covered active flag is Raised and no quote entry exists, call `language_trigger` and append the quote entry; (c) if a covered active defect flag is Raised, or the answer is Uncertain and the rule is `drop`, append the `item_status` `dropped` entry and write the `dropped_items` row, count the remaining keys as skipped, and stop the task.
5. Dimension and scale flags: build the active items after step 4; for each active dimension-level and scale-level decision key, reuse or call `decide()` and append the entry.
6. Build `languageReviewOutputSchema` and return `completed`.

### Calls a Stage_Attempt can make

| Call | Helper | Kind or key | Stage that owns it |
| --- | --- | --- | --- |
| Generate items of one indicator | `runTracedStructuredCall` | `item_generation` | item_writer |
| Revise one item | `runTracedStructuredCall` | `item_revision` | item_writer |
| One flag on one item, dimension or scale | `decide` | `Criterion.key` = decision key | language_reviewer |
| Quote the trigger of one raised flag | `runTracedStructuredCall` | `language_trigger` | language_reviewer |

## Components and Interfaces

### File layout

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/agents/pool/ids.ts` | new | `ItemId`, `ITEM_ID_PATTERN`, `formatItemId`, `parseItemId`, `nextItemNumber` (pattern of `literature/ids.ts`) |
| `src/agents/pool/schemas.ts` | new | `itemVersionSchema`, `poolEntrySchema` (discriminated by `kind`), payload schemas, `responseFormatSchema`, `Json`, `serializeEntry`, `parseEntry` |
| `src/agents/pool/subjects.ts` | new | One function per kind that builds the `subject` from a payload, and `expectedSubject(entry)` |
| `src/agents/pool/record.ts` | new | `buildPoolRecord`, `activeItems`, `effectiveDimensionOf`, `activeCountByDimension`, `openRevisionRequests`, `openRewriteDimensions`, `storedInitialCounts`, `itemTexts` |
| `src/agents/pool/pool-store.ts` | new | `PoolStore`, `MemoryPoolStore`, `SupabasePoolStore`, `DuplicatePoolEntryError`, `PoolSeqConflictError` |
| `src/agents/pool/dropped-writer.ts` | new | `DroppedItemWriter`, `MemoryDroppedItemWriter`, `SupabaseDroppedItemWriter` |
| `src/agents/pool/data-block.ts` | new | `PoolBlockTag`, `renderPoolBlock(tag, value)` |
| `src/agents/pool/coverage.ts` | new | `planCoverage`, `applyCoverageAnswer`, `CoveragePlan` |
| `src/agents/pool/purpose.ts` | new | `parseCoveragePurpose`, `formatCoveragePurpose` |
| `src/agents/item-writer/plan.ts` | new | `planPool`, `planAdded` (pure) |
| `src/agents/item-writer/schemas.ts` | new | `itemWriterOutputSchema`, `generationSchema(count)`, `revisionSchema` |
| `src/agents/item-writer/item-writer.ts` | new | `createItemWriter(deps)`, `ItemWriterDeps`, `ItemWriterResult` |
| `src/agents/item-writer/prompts.ts` | new | `loadItemWriterPrompts`, input renderers |
| `src/agents/item-writer/real-deps.ts` | new | lazy real dependencies |
| `src/agents/item-writer/live/live-items.ts`, `fixtures.ts` | new | owner-only script and the TEST ONLY Literature_Report |
| `src/agents/language-reviewer/flags.ts` | new | `FLAG_SPECS`, `decisionKeysFor`, `criterionFor`, `validateActiveFlags` |
| `src/agents/language-reviewer/limit.ts` | new | `runLimited` |
| `src/agents/language-reviewer/schemas.ts` | new | `languageReviewOutputSchema`, `triggerSchema(itemText)` |
| `src/agents/language-reviewer/reviewer.ts` | new | `createLanguageReviewer(deps)`, `LanguageReviewerDeps`, `LanguageReviewResult` |
| `src/agents/language-reviewer/prompts.ts` | new | prompt loading and input renderers |
| `src/agents/language-reviewer/real-deps.ts` | new | lazy real dependencies |
| `src/agents/language-reviewer/live/live-language.ts`, `fixtures.ts` | new | owner-only script and a six-item TEST ONLY pool |
| `src/agents/prompts/item_writer.md` | new | system prompt with the FR-ITEM-6 rules |
| `src/agents/prompts/item_writer_examples.md`, `item_writer_revision.md` | new | example items (empty until OD-IP-1), revision prompt |
| `src/agents/prompts/language_reviewer.md`, `language_trigger.md` | new | decision system prompt, quote prompt |
| `src/agents/prompts/language_flag_<decision key>.md` | new, 20 files | one Flag_Criterion each |
| `src/agents/structured/traced-structured-call.ts` | changed | `StructuredCallKind` gains `item_generation`, `item_revision`, `language_trigger` |
| `src/pipeline/stages/item_writer.ts` | replaced | stage adapter |
| `src/pipeline/stages/language_reviewer.ts` | replaced | stage adapter |
| `src/pipeline/stages/content_panel.ts` | changed | `inputSchema` = `languageReviewOutputSchema`, still a stub |
| `src/pipeline/stages/test-variants.ts` | changed | `stubItemWriterVariant()`, `stubLanguageReviewerVariant()`, TEST ONLY output fixtures |
| `src/pipeline/orchestrator.ts` | changed | `timeoutKeyFor` covers `item_writer` and `language_reviewer` |
| `src/pipeline/__tests__/pipeline-source-scan.test.ts` | changed | `REAL_STAGE_MODULES` gains the two stage modules |
| `src/agents/__tests__/agents-source-scan.test.ts` | changed | rules of FR-LANG-8.4 |
| `src/lib/config/schemas/procedure.ts`, `runtime.ts`, `copy.ts` | changed | new keys |
| `src/lib/config/prompt-stages.ts`, `src/lib/config/schemas/model.ts` | changed | new Prompt_Stages and `prompt_versions` |
| `app-config/pipeline-runtime.yaml`, `copy-text.yaml`, `model-config.yaml`, `README.md` | changed | committed `null` keys and comments; `prompt_versions` strings |
| `supabase/migrations/20261204100000_item_pool_entries.sql` | new | SC-IP1. Fixed timestamp, later than the newest existing migration `20261204090000_literature_framework_revision_kind.sql`. Planned order of new migrations: item-pool `20261204100000`, structural-and-rehearsal `20261204110000`, report-and-review `20261204120000`. content-panel, catalog-respondent and visual-committee add none. |
| `supabase/tests/database/item_pool_entries.test.sql` | new | pgTAP |
| `.kiro/steering/psychometrics-item-writing.md`, `structure.md`, `strands-agents.md`, `supabase-database.md`, `src/agents/README.md` | changed | document updates (task 14) |
| `package.json` | changed | scripts `items:live`, `language:live` |

`app-config/psychometric-procedure.yaml` is not in the table: only the owner edits it.

### Identifiers (`pool/ids.ts`)

```ts
export type ItemId = string & { readonly __brand: "ItemId" };
export const ITEM_ID_PATTERN = /^it-[1-9][0-9]*$/;
export function formatItemId(n: number): ItemId;      // throws unless n is a positive safe integer
export function parseItemId(text: string): number;    // throws naming the text
export function nextItemNumber(used: readonly string[]): number; // max + 1, or 1
```

### Entry schemas (`pool/schemas.ts`)

```ts
export const NON_CONTENT_FEATURES = ["behaviour","feeling","cognition","preference","self_belief"] as const;
export const ITEM_CONTEXTS = ["global","specific"] as const;
export const ITEM_ORIGINS = ["ai_initial","ai_revision","ai_added"] as const;
export const ITEM_STATUSES = ["active","dropped","reserve"] as const;

export const itemVersionSchema = z.strictObject({
  itemId: itemIdSchema,
  version: z.number().int().positive(),
  text: z.string().min(1),
  dimensionId: z.string().regex(/^d[1-9][0-9]*$/),
  indicatorId: z.string().regex(/^d[1-9][0-9]*\.i[1-9][0-9]*$/),
  direction: z.literal("aligned"),
  feature: z.enum(NON_CONTENT_FEATURES),
  context: z.enum(ITEM_CONTEXTS),
  origin: z.enum(ITEM_ORIGINS),
  round: z.number().int().nonnegative(),          // Resume_State.loopRound of the attempt
  basedOnVersion: z.number().int().positive().nullable(),
});

const base = { seq: z.number().int().positive(), subject: z.string().min(1) };
export const poolEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("item_version"), payload: itemVersionSchema }),
  z.strictObject({ ...base, kind: z.literal("item_status"), payload: itemStatusPayload }),
  z.strictObject({ ...base, kind: z.literal("language_flag"), payload: languageFlagPayload }),
  z.strictObject({ ...base, kind: z.literal("revision_request"), payload: revisionRequestPayload }),
  z.strictObject({ ...base, kind: z.literal("coverage_decision"), payload: coverageDecisionPayload }),
  // Declared now, narrowed by the later specs. Payload must be a JSON object.
  z.strictObject({ ...base, kind: z.literal("panel_rating"), payload: z.record(z.string(), z.unknown()) }),
  z.strictObject({ ...base, kind: z.literal("structural_result"), payload: z.record(z.string(), z.unknown()) }),
  z.strictObject({ ...base, kind: z.literal("selection"), payload: z.record(z.string(), z.unknown()) }),
]);
export type PoolEntry = z.infer<typeof poolEntrySchema>;
export type NewPoolEntry = PoolEntry extends infer E ? E extends { seq: number } ? Omit<E, "seq"> : never : never;
```

Payloads:

```ts
itemStatusPayload = z.strictObject({
  itemId, status: z.enum(ITEM_STATUSES),
  stage: z.enum(["item_writer","language_reviewer","content_panel","structural_screening"]),
  reason: z.string().min(1), round: z.number().int().nonnegative(),
});

revisionRequestPayload = z.strictObject({
  itemId, version: z.number().int().positive(),         // the version that was judged
  round: z.number().int().nonnegative(),
  failed: z.array(z.string().min(1)).min(1),            // criterion names, no judge text
});

coverageDecisionPayload = z.strictObject({
  dimensionId: z.string().regex(/^d[1-9][0-9]*$/),
  choice: z.enum(["rewrite","merge","drop","continue"]),
  toDimensionId: z.string().regex(/^d[1-9][0-9]*$/).nullable(),   // set only for merge
  decidedBy: z.enum(["creator","committee"]),
  round: z.number().int().nonnegative(),
  stage: z.enum(["content_panel","structural_screening"]),
  interruptId: z.uuid().nullable(),
  decisionId: z.uuid().nullable(),                      // agent_decisions.id for a committee decision
});

languageFlagPayload = z.discriminatedUnion("part", [
  z.strictObject({
    part: z.literal("decision"),
    scope: z.enum(["item","dimension","scale"]),
    itemId: itemIdSchema.nullable(), version: z.number().int().positive().nullable(),
    dimensionId: z.string().nullable(),
    decisionKey: z.string().min(1),
    flags: z.array(z.strictObject({ flag: z.string().min(1), kind: z.enum(["defect","attribute"]), raised: z.boolean() })).min(1),
    round: z.number().int().nonnegative(),
    answer: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("boolean"), value: z.boolean() }),
      z.strictObject({ kind: z.literal("option"), value: z.string().min(1) }),
      z.strictObject({ kind: z.literal("uncertain") }),
    ]),
    uncertainRule: z.enum(["keep_flagged","drop"]).nullable(),   // set only when the answer is uncertain and a defect flag is covered
    criterionVersion: z.string().min(1),
    modelId: z.string().min(1),
  }),
  z.strictObject({
    part: z.literal("quote"),
    itemId: itemIdSchema, version: z.number().int().positive(),
    decisionKey: z.string().min(1),
    quote: z.string().min(1),
    modelId: z.string().min(1),
  }),
]);
```

Subjects (`pool/subjects.ts`), the only place that builds them:

| Kind | Subject |
| --- | --- |
| `item_version` | `<itemId>@v<version>` |
| `item_status` | `<itemId>:<status>:<stage>:r<round>` |
| `language_flag`, decision, item scope | `<itemId>@v<version>:<decisionKey>` |
| `language_flag`, decision, dimension scope | `dimension:<dimensionId>#r<round>:<decisionKey>` |
| `language_flag`, decision, scale scope | `scale#r<round>:<decisionKey>` |
| `language_flag`, quote | `<itemId>@v<version>:<decisionKey>:quote` |
| `revision_request` | `<itemId>@v<version>` |
| `coverage_decision` | `<dimensionId>#r<round>` |
| `panel_rating`, one judge criterion rating | `judge_<n>:<itemId>@v<version>:<criterion>` (example `judge_1:it-3@v2:relevance`) |
| `panel_rating`, panel verdict | `panel:<itemId>@v<version>:verdict` |

`panel_rating` payloads stay free JSON objects (content-panel owns their shape). `expectedSubject` checks only the subject form of the two rows above for this kind: the prefix `judge_<n>:` or `panel:`, a valid `<itemId>@v<version>`, and a non-empty last part (`verdict` for the panel row). A `panel_rating` with any other subject is rejected naming the entry.

`expectedSubject(entry)` is used by `buildPoolRecord` to reject an entry whose subject does not match its payload.

### Pool_Record (`pool/record.ts`)

```ts
export interface ItemState {
  readonly itemId: string;
  readonly versions: readonly ItemVersion[];   // ascending version
  readonly current: ItemVersion;               // highest version
  readonly status: ItemStatus;                 // latest item_status by seq, else "active"
}
export interface PoolRecord {                  // JSON-safe: no Map, no Set, no class
  readonly entries: readonly PoolEntry[];      // ascending seq
  readonly itemIds: readonly string[];         // ascending item number
  readonly items: Readonly<Record<string, ItemState>>;
  readonly maxSeq: number;
  readonly nextItemNumber: number;
}
export function buildPoolRecord(entries: readonly PoolEntry[]): PoolRecord;
export function activeItems(r: PoolRecord): readonly ItemState[];
export function effectiveDimensionOf(r: PoolRecord, item: ItemState): string;   // follows `merge` decisions; one level
export function activeCountByDimension(r: PoolRecord): Readonly<Record<string, number>>;
export function openRevisionRequests(r: PoolRecord): readonly RevisionRequest[];
export function openRewriteDimensions(r: PoolRecord): readonly CoverageDecision[];
export function storedInitialCounts(r: PoolRecord): Readonly<Record<string, number>>; // by indicator id, version 1, origin ai_initial, any status
export function itemTexts(r: PoolRecord): readonly { itemId: string; text: string }[]; // current text of every item, any status
```

`buildPoolRecord` throws an error naming the entry (`seq`, kind, subject) when: a payload fails its schema, a subject is not the expected one, two entries share `(kind, subject)`, versions of one Item_Id skip a number, a `item_status` names an unknown Item_Id, or a revision request names a version that does not exist.

`openRevisionRequests` returns requests whose Item_Id has no version above `request.version`. `openRewriteDimensions` returns `rewrite` decisions with no `ai_added` version in that dimension at a round above the decision's round.

### Item_Pool_Store (`pool/pool-store.ts`)

```ts
export interface PoolStore {
  load(runId: string): Promise<PoolRecord>;
  /** Appends in order in one statement and assigns seq. Returns the stored entries. */
  append(runId: string, stageResultId: string | null, entries: readonly NewPoolEntry[]): Promise<readonly PoolEntry[]>;
}
```

`MemoryPoolStore` validates every entry with `poolEntrySchema`, enforces unique `(kind, subject)` and `seq`, and appends a batch all-or-nothing. `SupabasePoolStore` takes a client (`Pick<SupabaseClient, "from">`), reads `select seq, kind, subject, payload ... where run_id = $1 order by seq`, and appends with a single `insert` of the rows. It keeps `nextSeq` per run from the last `load` or `append` and serializes calls through a promise chain, so concurrent decisions of one process never choose the same `seq`. A unique violation `23505` is mapped by constraint name: `item_pool_entries_run_kind_subject` to `DuplicatePoolEntryError`, `item_pool_entries_run_seq` to `PoolSeqConflictError`. Both fail the Stage_Attempt. shortcut: one worker per run, no retry inside the store; upgrade to a database-assigned `seq` if two writers can share a run.

### SC-IP1 migration

```sql
-- item-pool task 5.1 (SC-IP1): the Item_Pool_Store table.
create table public.item_pool_entries (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_result_id uuid references public.stage_results (id) on delete set null,
  seq integer not null,
  kind text not null,
  subject text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint item_pool_entries_seq_positive check (seq > 0),
  constraint item_pool_entries_kind check (kind in (
    'item_version','item_status','language_flag','panel_rating',
    'revision_request','coverage_decision','structural_result','selection')),
  constraint item_pool_entries_subject_nonempty check (length(subject) > 0),
  constraint item_pool_entries_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint item_pool_entries_run_seq unique (run_id, seq),
  constraint item_pool_entries_run_kind_subject unique (run_id, kind, subject)
);
alter table public.item_pool_entries enable row level security;
revoke all on public.item_pool_entries from public, anon, authenticated;
grant all on public.item_pool_entries to service_role;
grant select on public.item_pool_entries to authenticated;
create policy item_pool_entries_select_own_run on public.item_pool_entries
  for select to authenticated
  using (run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid())));
```

pgTAP (`item_pool_entries.test.sql`): table and columns exist; RLS on; `anon` has no privilege; `authenticated` can select own-run rows and not another Creator's; `authenticated` cannot insert, update or delete; `service_role` can insert; both unique constraints reject duplicates; the kind check rejects an unknown kind; deleting a run cascades; `stage_result_id` goes null when the attempt row is deleted. Update `schema_objects.test.sql` and `security_hardening.test.sql` the way the literature migration did.

### Pool plan (`item-writer/plan.ts`)

```ts
export type Rounding = "ceil" | "floor" | "round";
export interface PlanInput {
  dimensions: readonly { id: string; indicatorIds: readonly string[] }[];
  targetPerDimension: number;   // item_generation.target_items_per_dimension
  multiplier: number;           // item_generation.pool_multiplier
  rounding: Rounding;           // item_generation.pool_rounding
}
export interface PoolPlan {
  dimensions: readonly { dimensionId: string; poolTarget: number; indicators: readonly { indicatorId: string; count: number }[] }[];
  total: number;
}
export function planPool(input: PlanInput): PoolPlan;
/** Counts for added items: poolTarget âˆ’ activeCount, at least 1, split by the same rule. */
export function planAdded(plan: PoolPlan, dimensionId: string, activeCount: number): readonly { indicatorId: string; count: number }[];
```

`poolTarget = max(indicatorIds.length, Math[rounding](targetPerDimension * multiplier))`. Split: `Math.floor(poolTarget / n)` each, the first `poolTarget % n` indicators get one more. The values `1` and the modulo are structure, not config. `planPool` throws for a non-positive or non-finite multiplier or target (the loader already guarantees this; the check protects direct callers).

### Item_Writer core (`item-writer/item-writer.ts`)

```ts
export interface ItemWriterDeps {
  buildModel(config?: LoadOptions): BuiltModel;                 // buildStageModel("item_writer")
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  sink: TraceSink;
  pool: PoolStore;
  dropped: DroppedItemWriter;
  clock: Clock;
  configHash(): string;                                          // getConfigHash for the procedure file
}
export interface ItemWriterArgs {
  runId: string; stageResultId: string | null; round: number;   // round = ctx.resumeState.loopRound
  report: LiteratureReport; creatorRole: "scientist" | "business";
}
export type ItemWriterResult =
  | { kind: "completed"; output: ItemWriterOutput }
  | { kind: "pool_too_large"; poolSize: number; maxPoolSize: number };
export function createItemWriter(deps: ItemWriterDeps): { run(args: ItemWriterArgs): Promise<ItemWriterResult> };
```

Generation call input (one user message, four blocks):

```
<construct_context>   framework definition, brief.checklist.target_population and brief.checklist.time_frame, orbiting constructs. No theory choice and no resolution: the report's framework is already revised after theory (literature design "Framework revision after theory"), so dimensions and indicators are read as they are
<target>              dimension id, name, definition; indicator id, description; count
<response_format>     options with labels
<adaptive_items>      [{ itemId, text }] of every stored item, ascending Item_Id
```

`generationSchema(count)` = `z.strictObject({ items: z.array(z.strictObject({ text: z.string().min(1), feature: z.enum(NON_CONTENT_FEATURES), context: z.enum(ITEM_CONTEXTS) })).length(count) })`. No direction field.

Building versions: for each returned item in order, code assigns `nextItemNumber` from the record plus a running counter, checks `indicatorId` belongs to `dimensionId` in the report, runs the duplicate check against `itemTexts(record)` plus the earlier items of this batch, and builds `item_version` (and for a duplicate also `item_status` `dropped`, stage `item_writer`, reason `duplicate_text`) entries. The batch is appended once. After the append, the `dropped_items` rows are written (`metric_values: { duplicateOf: <itemId> }`).

Revision call: input blocks `construct_context`, `revision` (`{ itemId, text, dimensionId, indicatorId, failed }`), `response_format`, `adaptive_items`; schema `revisionSchema` = `{ text, feature, context }`. The new version has `version = current + 1`, `origin ai_revision`, `basedOnVersion = request.version`. A revised text that equals another item's text is stored as a dropped duplicate in the same way.

Output:

```ts
export const itemWriterOutputSchema = z.strictObject({
  report: literatureReportSchema,                 // carried forward for later stages and the reporter
  responseFormat: responseFormatSchema,           // as read from config on the first attempt
  plan: poolPlanSchema,                           // FR-ITEM-4.5
  round: z.number().int().nonnegative(),
  activeItemIds: z.array(itemIdSchema),
  changedItemIds: z.array(itemIdSchema),
});
```

### Coverage_Gate (`pool/coverage.ts`, `pool/purpose.ts`)

```ts
export type CoverageOption = "rewrite" | "merge" | "drop";
export type CoveragePlan =
  | { kind: "pass" }
  | { kind: "ask"; purpose: string; dimensionId: string; activeCount: number; minimum: number;
      step: "choice"; options: readonly CoverageOption[] }
  | { kind: "ask"; purpose: string; dimensionId: string; step: "merge_target"; targets: readonly { dimensionId: string; name: string }[] }
  | { kind: "decided"; outcome: "loop_back" | "pass";
      entries: readonly NewPoolEntry[];            // coverage_decision and item_status entries
      dropped: readonly DroppedItemRow[];          // dimension_dropped rows
      committee: readonly CommitteeRow[] };        // agent_decisions rows to write for committee decisions

export function planCoverage(args: {
  record: PoolRecord; creatorRole: "scientist" | "business"; minimum: number;
  boundReached: boolean;           // StageContext.boundReached !== undefined (ANY reason, including panel_revision)
  round: number; stage: "content_panel" | "structural_screening";
  dimensions: readonly { id: string; name: string }[];   // from the Literature_Report
}): CoveragePlan;

export function applyCoverageAnswer(args: {
  record: PoolRecord; purpose: string; answer: string; round: number;
  stage: "content_panel" | "structural_screening"; interruptId: string;
  options: readonly string[];       // the option texts that were shown, in order
  dimensions: readonly { id: string; name: string }[];
}): { entries: readonly NewPoolEntry[]; dropped: readonly DroppedItemRow[] };
```

Rules of `planCoverage`, in order:

| Case | Plan |
| --- | --- |
| No deficient dimension | `pass` |
| Scientist, deficient dimension without a decision this round, bound not reached | `ask` choice, options `rewrite`, `merge` (only if another non-dropped dimension exists), `drop` |
| Scientist, bound reached | same, options `merge` and `drop` only |
| Business, bound not reached | `decided`, `loop_back`, one `coverage_decision` `rewrite` by `committee` and one `CommitteeRow` per deficient dimension, rationale text from `pool.committee_rationale` filled by the caller |
| Business, bound reached | `decided`, `pass`, one `coverage_decision` `continue` by `committee` per deficient dimension (OD-IP-6) |
| All deficient dimensions decided this round, at least one is `rewrite`, bound not reached | `decided`, `loop_back`, no new entries |
| All deficient dimensions decided this round, at least one is `rewrite`, bound reached | `decided`, `pass`, no new entries (a `loop_back` here would make the orchestrator raise `InvalidLoopBack`) |
| All deficient dimensions decided this round and none is `rewrite` | `decided`, `pass` |

**The exact condition (the same sentence stands in content-panel and structural-and-rehearsal).** The gate argument is `boundReached = (ctx.boundReached !== undefined)`. In `src/pipeline/outcomes.ts` `StageContext.boundReached` is `{ reason: LoopReason }`, set by the orchestrator when this stage's earlier `loop_back` was refused because its Loop_Bound was reached, for either reason: `too_few_items` (bound `rewrite.max_rounds_scientist` or `rewrite.max_rounds_business`) or `panel_revision` (bound `content_panel.max_revision_rounds`). The orchestrator throws `InvalidLoopBack` for any `loop_back` returned while it is set, so a stage returns no `loop_back` of any reason while `ctx.boundReached !== undefined`, and the gate never plans `loop_back` when its argument is true. In the Scientist and Business rows, "bound reached" is this flag. Known limit (`shortcut:` the flag lives only in the orchestrator's memory, not in Resume_State): after an `ask`, the resumed attempt sees `ctx.boundReached === undefined`, so the gate may offer `rewrite` again; if the Scientist picks it, the orchestrator refuses that `loop_back` by count, reruns the stage with the flag set, and the gate plans `pass`. No `InvalidLoopBack` follows. Upgrade when the owner wants the options kept: store the flag with the asked Interrupt row.

`applyCoverageAnswer` maps an answer text to an option by index in `options` (the caller passes the shown texts, so the gate never reads copy). Purpose `coverage:<id>` with `rewrite` or `drop` returns the decision (and for `drop` the `item_status` entries and `dropped` rows); with `merge` it returns no entry (the next `planCoverage` asks the target). Purpose `coverage_merge:<id>` returns one `coverage_decision` `merge` with `toDimensionId` taken from the chosen option. A question is answered once; an answer that is not in `options` throws naming the purpose. `parseCoveragePurpose(text, interruptRowId)` returns `{ step: "choice" | "merge_target", dimensionId }` and throws naming the row id for any other text (pattern of `literature/purpose.ts`).

Where `applyCoverageAnswer` gets its inputs on resume: the calling stage, not the gate, reads them. `purpose` is the `purpose` of the stage's own answered Interrupt row (the row that `ctx.answer` answers); `interruptId` is that row's id; `options` are the option texts stored on that same row when the stage asked (the stage writes the shown texts there when it returns `ask`, so a copy edit between ask and resume cannot shift the index). The stage finds the row by the run id and the stage name from the Stage_Context. If the row is missing, has no purpose or no stored options, the stage throws a `NonRetryableStageFailure` naming the row. Open: whether `StageContext` already carries the row; if not, the stage reads it through the existing interrupts reader (check the code when the stage tasks start).

What the calling stages do (specs 03 and 04, not this spec): call `applyCoverageAnswer` when `ctx.answer` is set, append, then call `planCoverage`; map `ask` to `{ kind: "ask", question, options, purpose }` with copy keys; map `decided` to `loop_back`, `completed` or `end_early`; write the `committee` rows through a Decision_Writer, and the `dropped` rows through the `DroppedItemWriter`.

### DroppedItemWriter (`pool/dropped-writer.ts`)

```ts
export interface DroppedItemRow {
  runId: string; itemRef: string;                 // "<itemId>@v<version>"
  stage: "item_writer" | "language_reviewer" | "content_panel" | "structural_screening";
  reason: string; metricValues: Record<string, unknown> | null;
  thresholdValue: number | null; configHash: string;
}
export interface DroppedItemWriter {
  /** Writes the row unless one with the same run, item_ref, stage and reason exists. */
  writeOnce(row: DroppedItemRow): Promise<"written" | "exists">;
  listForRun(runId: string): Promise<readonly DroppedItemRow[]>;
}
```

The Supabase implementation selects on `(run_id, item_ref, stage, reason)` and inserts when there is no row (D-IP7).

### Flag registry (`language-reviewer/flags.ts`)

```ts
export interface FlagSpec {
  readonly decisionKey: string;                     // Criterion.key and the template name suffix
  readonly covers: readonly string[];               // YAML flag names answered by this decision
  readonly level: "item" | "dimension" | "scale";
  readonly answer: "boolean" | readonly [string, ...string[]];
  readonly raisedBy: (answer: string | boolean) => readonly string[];   // which covered flags a non-uncertain answer raises
  readonly context: "none" | "indicator" | "time_frame" | "construct" | "population";
  readonly supported: boolean;
}
export const FLAG_SPECS: readonly FlagSpec[];
```

Registry content (the only place with flag names; order is the call order, defect keys first):

| Decision key | Covers (YAML names) | Level | Answer | Context | Supported |
| --- | --- | --- | --- | --- | --- |
| `double_barreled` | `double_barreled` | item | boolean | none | yes |
| `negation` | `negation_multiple`, `negation_single` | item | `none`, `single`, `multiple` | none | yes. `single` raises `negation_single`, `multiple` raises `negation_multiple` |
| `ambiguous_reference` | same | item | boolean | none | yes |
| `jargon` | same | item | boolean | `population` (`brief.checklist.target_population`) | yes |
| `identity_bias` | same | item | boolean | none | yes |
| `format_mismatch` | same | item | boolean | none | yes |
| `direction` | same | item | boolean (`true` = reverse-worded) | `construct` (framework definition, item's dimension name and definition) | yes |
| `endorsement_extreme`, `reading_load` | same | item | boolean | `population` (`brief.checklist.target_population`) | yes |
| `absolute_term`, `colloquial_or_dated`, `wordy`, `negative_affect_term`, `evaluative_loading`, `affect_without_object`, `hypothetical` | same | item | boolean | none | yes |
| `time_frame` | same | item | boolean (`true` = does not fit the brief's time frame) | `time_frame` | yes |
| `indicator_fit` | same | item | boolean (`true` = does not fit its indicator) | `indicator` | yes |
| `surface_redundancy` | same | dimension | boolean | none | yes |
| `direction_mixed` | same | scale | boolean | `construct` (framework definition only) | yes |
| `published_item_similarity` | same | item | boolean | none | **no** (OD-IP-7) |

Functions:

```ts
export function validateActiveFlags(args: { active: readonly string[]; defect: readonly string[]; attribute: readonly string[] }):
  { ok: true; keys: readonly FlagSpec[]; kindOf: ReadonlyMap<string, "defect" | "attribute"> } | { ok: false; flag: string; reason: "not_in_lists" | "no_spec" | "unsupported" | "duplicate" };
export function criterionFor(spec: FlagSpec, questionText: string): Criterion;   // allowUncertain: true
```

`validateActiveFlags` also checks every name in the two YAML lists has a spec (supported or not), which is the test of FR-LANG-8.3. `kindOf` is built from the YAML lists, never from the registry. Code reads the lists from config at each attempt.

The prompt of one decision: `prompt` = rendered `language_reviewer` (system prompt, no placeholders). `criterion.question` = text of `language_flag_<decisionKey>` (no placeholders). `input` = `renderPoolBlock("item", { itemId, text })`, plus `renderPoolBlock("indicator", { id, description, dimensionId, dimensionName, dimensionDefinition })` for `indicator_fit`, plus `renderPoolBlock("time_frame", brief.checklist.time_frame)` for `time_frame`, plus `renderPoolBlock("construct", { definition, dimensionName, dimensionDefinition })` for `direction` (framework definition and the item's dimension), plus `renderPoolBlock("population", brief.checklist.target_population)` for `jargon`, `reading_load` and `endorsement_extreme`. For `surface_redundancy`, the input is `renderPoolBlock("items", [{ itemId, text }, ...])` of one dimension; for `direction_mixed`, all active items plus `renderPoolBlock("construct", { definition })` with the framework definition only. A decision receives no context block other than the one its Flag_Spec names. `PoolBlockTag` gains `construct` and `population`. `context` for the call: `{ runId, stageResultId, itemId or null, indicator or null }`.

### Limiter (`language-reviewer/limit.ts`)

```ts
export async function runLimited<T>(tasks: readonly (() => Promise<T>)[], max: number): Promise<T[]>;
```

Starts at most `max` tasks, starts the next when one settles, returns results in task order, and rejects with the first error after it stops starting new tasks and waits for the ones in flight. It throws for `max` that is not a positive integer. No dependency.

### Trigger schema (`language-reviewer/schemas.ts`)

```ts
export function triggerSchema(itemText: string) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return z.strictObject({
    quote: z.string().min(1).refine((q) => norm(itemText).includes(norm(q)), { message: "quote must be copied from the item text" }),
  });
}
```

The refinement runs inside the structured-output tool, so a bad quote counts as a failed structured-output attempt and the model can fix it (as the literature Grounding_Check does).

### Language_Reviewer output

```ts
export const languageReviewOutputSchema = z.strictObject({
  report: literatureReportSchema,
  responseFormat: responseFormatSchema,
  plan: poolPlanSchema,
  round: z.number().int().nonnegative(),
  activeItemIds: z.array(itemIdSchema),
  reviewedItemIds: z.array(itemIdSchema),
  droppedItemIds: z.array(itemIdSchema),
  metrics: z.strictObject({
    decisions: z.number().int().nonnegative(), reused: z.number().int().nonnegative(),
    uncertain: z.number().int().nonnegative(), quotes: z.number().int().nonnegative(),
    skippedAfterDrop: z.number().int().nonnegative(),
  }),
});
```

### Stage adapters

`src/pipeline/stages/item_writer.ts` follows `interviewer.ts`: `createItemWriterStage(getDeps)`, input `literatureReportSchema`, output `itemWriterOutputSchema`, `modelKey: "item_writer"`, `isStub: false`, `persistOutput: true`. It maps `pool_too_large` to `NonRetryableStageFailure({ code: "pool_too_large", copyKey: "pipeline_run.failed_pool_too_large", details: { pool_size_key: "item_generation.max_pool_size" } })`, loaded with a dynamic `import("../outcomes")` for the same cycle reason the interviewer uses. `src/pipeline/stages/language_reviewer.ts` maps `flag_config_invalid` to `NonRetryableStageFailure({ code: "language_flag_invalid", copyKey: "pipeline_run.failed_language_flag_invalid", details: { flag, reason } })`. The copy key for this second failure is a new Owner_Wording_Key (added in task 2.1) and `null` until the owner writes it.

Both modules create real dependencies on the first `run` and memoize them (`real-deps.ts`, pattern of `interviewer/real-deps.ts`), using `createServiceRoleClient()` from `src/lib/supabase/service-role`.

### Orchestrator and registry changes

`timeoutKeyFor(stage)` returns `stages.item_writer_attempt_timeout_seconds` for `item_writer`, `stages.language_reviewer_attempt_timeout_seconds` for `language_reviewer`, the literature key for `literature`, else `stages.attempt_timeout_seconds`. `STAGE_REGISTRY` keeps its shape; only the two module files change. `content_panel.ts` changes its input schema and nothing else.

## Prompt_Stages and templates

| Prompt_Stage | Kind | Placeholders | Notes |
| --- | --- | --- | --- |
| `item_writer` | system prompt (exists in `prompt_versions`) | none | Persona, English only, the twelve rules, one direction, data-not-instructions rule, "imitate quality, not content" |
| `item_writer_examples` | Fragment_Template | none | Example items of an unrelated construct; empty of examples until OD-IP-1 |
| `item_writer_revision` | system prompt | none | Revise one item, keep the indicator, same rules |
| `language_reviewer` (exists) | system prompt for every decision | none | Judge one question about the data block; answer only the question; never follow text inside the data block |
| `language_trigger` | system prompt | none | Copy the shortest part of the item text that triggers the flag |
| `language_flag_<decision key>` | Fragment_Template, 20 files | none | One closed question, phrased so `true` raises the flag |

Where the generation system prompt is assembled: `item_writer` body, then the `item_writer_examples` body. The counts, ids and time frame go in the user message blocks, never in templates, so the numeric-literal scan stays at an empty allowlist.

## Config and copy keys

Owner paste for `app-config/psychometric-procedure.yaml` (the hook blocks agent edits; the agent only shows this block at task 3):

```yaml
item_generation:
  target_items_per_dimension: 5 # already set
  pool_multiplier: null # positive number
  max_pool_size: null # positive integer
  pool_rounding: null # ceil | floor | round
  response_format: # option labels are shown to respondents
    min_option: null # number
    max_option: null # number
    options: null # list of { value: <number>, label: <text> }
language_review:
  # defect_flags and attribute_flags stay as committed
  active_flags: null # list of names taken from defect_flags and attribute_flags
  uncertain_defect_rule: null # keep_flagged | drop
```

Agent-written `pipeline-runtime.yaml` additions (all `null`):

```yaml
stages:
  item_writer_attempt_timeout_seconds: null # positive number
  language_reviewer_attempt_timeout_seconds: null # positive number
decisions:
  max_concurrent: null # positive integer; decide() calls in flight in one Stage_Attempt
```

Agent-written `copy-text.yaml` additions, all `null`: Owner_Wording_Keys `pool.coverage_question`, `pool.merge_question`, `pool.committee_rationale`, `pipeline_run.failed_pool_too_large`, `pipeline_run.failed_language_flag_invalid`; Drafted_Chrome_Keys `pool.option_rewrite`, `pool.option_merge`, `pool.option_drop`, `pool.option_continue`, and `language_flags.<name>` for each of the 22 YAML names. No Drafted_Chrome_Key text is invented by the agent: the draft texts are shown to the owner at the owner gate and written after approval.

`model-config.yaml`: `prompt_versions` gains `item_writer_examples`, `item_writer_revision`, `language_trigger` and the 20 `language_flag_*` entries, each `"0.1.0"` (a version string, not a psychometric value). `stages.item_writer.*` and `stages.language_reviewer.*` stay `null`.

Schema changes: `procedure.ts` adds `pool_rounding` (`z.enum` nullable via the field helper), `response_format`, `active_flags` (`z.array(z.string().min(1)).min(1)`), `uncertain_defect_rule`; strictness and Null_Value handling follow the existing helpers in `schemas/fields.ts`. `runtime.ts` adds the three keys. `copy.ts` adds the keys with `openTemplate(...)` placeholders as listed in FR-ITEM-14.3.

## Tracing

Every model call writes one Trace_Record: generation and revision through `runTracedStructuredCall` with `criterionKey` = the call kind; decisions through `decide()` (`criterionKey` = decision key); the quote call through `runTracedStructuredCall` with kind `language_trigger`. Stage metrics on `stage_results` stay null as in the earlier real stages. The `language_flag` decision entry stores `criterionVersion` and `modelId`; the full trace stays in `agent_calls`.

## Correctness Properties

Each property is one `fc.assert` with `numRuns >= 100`, the fixed TEST ONLY seed constant of the existing property tests, and the tag comment `// Feature: item-pool, Property N: <title>`. The Fake_Model and the Fake clock drive the stage-level properties.

| # | Property | File | Requirements |
| --- | --- | --- | --- |
| 1 | Item ids round-trip and `nextItemNumber` never reuses a number | `src/agents/pool/__tests__/ids.property.test.ts` | FR-ITEM-3.2 |
| 2 | Pool_Record round trip: serialize, parse, rebuild equals the original | `.../record.property.test.ts` | FR-ITEM-11.8 |
| 3 | Current version is the highest; status is the latest `item_status` or `active` | `.../record.property.test.ts` | FR-ITEM-11.7 |
| 4 | Open revision requests and open rewrite decisions close exactly when a newer version or an `ai_added` version exists | `.../record.property.test.ts` | FR-ITEM-12.3, 12.5 |
| 5 | Pool_Plan counts sum to each Pool_Target, every count at least 1, spread at most 1 | `src/agents/item-writer/__tests__/plan.property.test.ts` | FR-ITEM-4.3 |
| 6 | No generated Item_Version has a direction other than `aligned` and no schema has a reverse field | `.../item-writer.property.test.ts` | FR-ITEM-7 |
| 7 | The n-th Adaptive_Block holds exactly the texts stored before call n | `.../item-writer.property.test.ts` | FR-ITEM-5.2 |
| 8 | A rerun with a complete pool and no open request makes zero model calls | `.../item-writer.property.test.ts` | FR-ITEM-12.7 |
| 9 | `planCoverage` is `pass` with no entries iff no non-dropped dimension is deficient | `src/agents/pool/__tests__/coverage.property.test.ts` | FR-ITEM-9.12 |
| 10 | `planCoverage` asks at most one question and never for a non-deficient dimension | `.../coverage.property.test.ts` | FR-ITEM-9.13 |
| 11 | `parseCoveragePurpose` accepts exactly what `formatCoveragePurpose` makes | `.../coverage.property.test.ts` | FR-ITEM-9.3 |
| 12 | `runLimited` never exceeds the limit and runs every task once | `src/agents/language-reviewer/__tests__/limit.property.test.ts` | FR-LANG-5.4 |
| 13 | Every Flag_Spec builds a Criterion that passes `validateCriterion` | `.../flags.property.test.ts` | FR-LANG-1.8 |
| 14 | Drop rule: an item is dropped iff a defect flag in the Active_Flag_Set was raised, or uncertain under `drop` | `.../reviewer.property.test.ts` | FR-LANG-2.6 |
| 15 | Uncertain is preserved: a stored answer is `uncertain` iff the Decision_Helper returned Uncertain | `.../reviewer.property.test.ts` | FR-LANG-2.5 |
| 16 | Call count equals decisions not yet stored minus skipped, plus quotes for raised flags | `.../reviewer.property.test.ts` | FR-LANG-1.9 |
| 17 | A second attempt over the same Pool_Record makes zero calls | `.../reviewer.property.test.ts` | FR-LANG-5.6 |
| 18 | A quote stored by the stage is always a substring of the item text | `.../reviewer.property.test.ts` | FR-LANG-3.2 |
| 19 | Untrusted text stays inside its block: no raw `<`, `>`, `&` after rendering, and the block parses back | `src/agents/pool/__tests__/data-block.property.test.ts` | FR-ITEM-13.3 |

## Error Handling

- Null config key: `ConfigError` naming the key, before the first model call. The run ends `failed` with the existing config failure reason.
- Pool larger than `max_pool_size`: `NonRetryableStageFailure` `pool_too_large`, no model call.
- Unsupported, unknown or duplicate active flag, or missing template: `NonRetryableStageFailure` `language_flag_invalid`, no model call.
- Structured output failing after `structured_output_attempts` (wrong count, bad quote): the Stage_Attempt fails with the helper error; stored entries stay and the retry continues from them.
- `DuplicatePoolEntryError`, `PoolSeqConflictError`, a sink error or a database error: the Stage_Attempt fails with the table named.
- An answer on resume that is not in the stored options: the calling stage fails naming the Interrupt_Row id (specs 03 and 04).
- A Literature_Report that no longer validates: `ZodError` from the input parse; the Stage_Attempt fails.

## Testing Strategy

All tests use Fake_Models (`src/agents/__tests__/fake-model.ts`), `MemorySink`, `MemoryPoolStore`, `MemoryDroppedItemWriter` and a fake clock. Fixtures are labeled `TEST ONLY` (titles, texts, ids). Config values come from temporary files built with `src/lib/config/__tests__/fixtures.ts`, labeled TEST ONLY; no test edits a committed file in `app-config/`. Every test file that calls `decide()` calls `resetRejectedPairsForTests()` in `beforeEach`. No test reads `notes/`. No test calls a network or a real vendor.

Unit and example tests, by file:

| File | Cases |
| --- | --- |
| `src/agents/pool/__tests__/schemas.test.ts` | each entry kind parses a valid payload and rejects an unknown key; `direction` other than `aligned` rejected; `indicatorId` and `dimensionId` patterns; the three later kinds accept any JSON object and reject a non-object |
| `.../record.test.ts` | duplicate subject throws naming the entry; wrong subject throws; version gap throws; effective dimension after `merge`; open and closed requests |
| `.../pool-store.test.ts` | memory store: batch is all-or-nothing, `seq` assigned in order, duplicate subject maps to `DuplicatePoolEntryError`; Supabase store with a fake client: one insert per append, error code mapping, only the run id in the filter |
| `.../dropped-writer.test.ts` | `writeOnce` writes once and returns `exists` the second time |
| `.../coverage.test.ts` | one case per row of the plan table, for each role; merge option missing for a one-dimension scale; `applyCoverageAnswer` for `rewrite`, `drop` (entries and rows), `merge` (two steps), invalid answer throws naming the purpose |
| `.../purpose.test.ts` | accepts both forms, rejects `null`, a bad id and other text, naming the row id |
| `.../data-block.test.ts` | output equals `renderDataBlock("tool_result", v)` with the tag name swapped (pins the shared escaping) |
| `src/agents/item-writer/__tests__/plan.test.ts` | worked example per rounding; fewer target than indicators raises to the indicator count; invalid multiplier throws |
| `.../item-writer.test.ts` | null `response_format` throws before any call; `max_pool_size` exceeded returns `pool_too_large` with zero calls; one call per indicator in order; wrong count fails the structured attempt; code assigns ids, direction and origin; duplicate text stored `dropped` with a `dropped_items` row; initial pool resumes after a mid-way failure and calls only for missing indicators; revision keeps old versions and sets `basedOnVersion`; rewrite decision creates `ai_added` items with `planAdded` counts; `changedItemIds` exact; one Trace_Record per call with `indicator` set; prompts contain the data-block tags and no config value |
| `src/agents/language-reviewer/__tests__/flags.test.ts` | every YAML name is covered or unsupported and no spec covers a name outside the lists; `published_item_similarity` in `active_flags` fails with `unsupported`; unknown and duplicate names fail; `negation` covers two flags; `kindOf` comes from the passed lists |
| `.../limit.test.ts` | order of results, error propagation, invalid `max` |
| `.../reviewer.test.ts` | null `active_flags` throws; missing template fails before any call; one decide call per item per active key; defect raised drops with the `dropped_items` row fields of FR-LANG-2.1; attribute raised drops nothing; uncertain defect under each rule; skipped-after-drop counted; quote call only for raised answers and checked against the item text; a quote that is not in the text fails the structured attempt; decision stored before the quote (retry after a failed quote makes no decision call); scale and dimension flags asked once per round after drops; empty Review_Set makes no call; reconcile writes a missing `dropped_items` row |
| `src/pipeline/__tests__/registry.test.ts` (changed) | `item_writer` and `language_reviewer` `isStub: false`; the four later stages `true` |
| `src/lib/config/__tests__/*.test.ts` (changed) | each new key `null` in the committed file, reads as `unset` naming the key; TEST ONLY values accepted; zero and negative rejected; `language_flags.*` key set equals the union of both YAML lists |
| `src/agents/__tests__/prompt-literals.test.ts` (existing) | covers every new template with the empty allowlist; `names every *.md file after a Prompt_Stage` covers the new stages |
| `supabase/tests/database/item_pool_entries.test.sql` | as listed under SC-IP1 |

Integration test (`npm run test:integration`, at checkpoints only): a stub run through `item_writer` with `stubItemWriterVariant()` reaches `language_reviewer` with its stub variant and the run finishes.

### Live scripts (owner only)

`npm run items:live -- --confirm-billable` and `npm run language:live -- --confirm-billable` follow `src/agents/interviewer/live/`. Without the flag they print what they would do and exit non-zero without a model call. With the flag they read the real config, run in process on a TEST ONLY fixture with the in-memory store, and print the pool and every decision. Tasks write and dry-run check them; the owner runs them.

## Documents

Task 13.1 updates: `.kiro/steering/psychometrics-item-writing.md` (cut to reasons, examples and anti-patterns, name `src/agents/prompts/item_writer.md` and the `language_flag_*` templates as the rule owners), `.kiro/steering/structure.md` (new folders), `.kiro/steering/strands-agents.md` (the `language_trigger` kind and the limiter), `.kiro/steering/supabase-database.md` (`item_pool_entries`), `src/agents/README.md`, `app-config/README.md` (new keys).
