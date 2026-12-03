# Design Document: report-and-review

## Overview

Two features share this design.

1. **Reporter.** `reporter` becomes a real stage with no model. A core under `src/agents/reporter/` loads every stored row of the run (`loadReportSource`), runs two pure functions (`buildRunReport`, `buildDraftScale`) and one pure tier function (`computeTier`), then calls one new database function (`attach_run_scale`) that creates the Draft_Scale and sets `pipeline_runs.scale_id` atomically and idempotently. The Run_Report is stored in the stage output (`stage_results.metrics.output`).
2. **Report and review pages.** `/runs/[id]/report` reads that stored output (no recomputation), overlays the live `item_edits`, and renders it. `/dashboard/scales/[id]` branches: a `draft` scale shows the Review_Page, anything else keeps today's read-only view. Review writes go through five Server Actions with the Session_Client; RLS, column grants, the lifecycle trigger and the CHECK constraints are the only gate. No RPC is added for review.

```
simulation output ─┐
                   ▼
 stage_results (content_panel, structural_screening outputs)
 item_pool_entries, dropped_items, agent_decisions, interrupts,
 agent_calls, sim_cfa_rehearsals, pipeline_runs.config_snapshot
                   │  loadReportSource (service role, paged)
                   ▼
            Report_Source ──► buildRunReport ──► Run_Report ─┐
                   │                                          ├─► reporterOutputSchema ─► stage_results.metrics.output
                   └──────► computeTier ──► tier 0..3 ────────┤
                            buildDraftScale ──► draft JSON ───┘
                                   │
                                   ▼  attach_run_scale(run, draft, tier)   (one transaction)
                          scales (app_built, draft) + pipeline_runs.scale_id

Creator side (Session_Client, RLS):
  /runs/[id]/report  ◄── stage_results output + item_edits overlay ──► /runs/[id]/report/export (JSON)
  /dashboard/scales/[id]  draft ──► Review_Page ──► Server Actions ──► scales UPDATE (grants + triggers)
                          other ──► ScaleDetail (read-only, unchanged)
```

## Verified facts

The facts in requirements.md "Repository checks" hold. Three of them shape the design:

- `scales.items[].dimension` is a dimension **name** (database rule), so `buildDraftScale` maps ids to names.
- The scale page throws for a null `data_policy`; the draft branch must not read it as required.
- A table query returns at most the API row cap, so the loader pages.

## Assumed interfaces

Other specs are neither built nor fully written. Every name in this table is assumed; task 1.1 re-reads the real spec and code, writes the findings in the header comment of `src/agents/reporter/pool-port.ts` and `source.ts`, and adapts only those two files.

| Assumed name | From | Used for |
| --- | --- | --- |
| `simulationOutputSchema` fields `report`, `responseFormat`, `round`, `selectedItemIds`, `skipped`, `rehearsal` (object or `null`; `null` iff `skipped`; holds `rehearsalId`, `outcome`, `personaCount`, `converged`, `loadingsPositive`, `itemCount`, `rehearsalPassed`), `copyKeys`. There is no top-level `rehearsalPassed`: it is `rehearsal.rehearsalPassed` | structural-and-rehearsal design "Simulation" output | reporter input, rung 3 |
| `structuralOutputSchema` fields: `report`, `responseFormat`, `round`, `selectedItemIds`, `reserveItemIds`, `removed { uva, bootega }` (Item_Id arrays), `nmi { initial, final }` (each `number or null`), `nmiDrop`, `embedding { provider, model, dimensions }`, `copyKeys`. The removal scores are in the `dropped_items` rows (`metric_values`), not in this output | structural-and-rehearsal design "Structural output" | report section, rung 2 |
| `contentPanelOutputSchema` as quoted in the requirements | content-panel design "Rating subjects and payloads" | panel section, rung 1 |
| `PoolStore.load(runId): Promise<PoolRecord>`; `PoolRecord { items: Record<ItemId, ItemState>, itemIds, entries }`; `ItemState { itemId, versions, current, status }`; `effectiveDimensionOf(record, item)` | item-pool design "Pool_Record" | items, versions, merges |
| `ItemVersion { itemId, version, text, dimensionId, indicatorId, direction, feature, context, origin, round }` | item-pool FR-ITEM-8 | final items |
| language flags and their trigger quotes read from `record.entries` of kind `language_flag` | item-pool FR-LANG | `FlagRow[]` in the adapter |
| `DroppedItemWriter.listForRun(runId)` is **not** used; the loader reads `dropped_items` directly so one query path serves the integration test | item-pool | dropped section |
| `sim_cfa_rehearsals.results` `{ outcome, cfa, recovery, planted, personaCount, modelId, itemIdMap }`, `round`, `label_text` | FR-SIM-22 | rehearsal section |

All of these are read through two adapter files (`pool-port.ts`, `source.ts`) so a rename touches two files.

## Files

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/agents/reporter/schemas.ts` | new | `runReportSchema`, `reporterOutputSchema`, `draftScaleSchema` (`ReportSource` is a TypeScript interface in `source.ts`, not a schema) |
| `src/agents/reporter/tier.ts` | new | `deriveEvidence(source)`, `computeTier(evidence)` (pure) |
| `src/agents/reporter/build-report.ts` | new | `buildRunReport(source, generatedAt)` (pure) |
| `src/agents/reporter/build-scale.ts` | new | `buildDraftScale(report, source)` (pure) |
| `src/agents/reporter/pool-port.ts` | new | the only importer of `src/agents/pool/*`; `ReportPoolPort` |
| `src/agents/reporter/source.ts` | new | `ReportSource` interface, `loadReportSource(deps, runId, input)`, `readAllPages` |
| `src/agents/reporter/reporter.ts` | new | `createReporterCore(deps)`, `ReporterDeps` |
| `src/agents/reporter/real-deps.ts` | new | lazy real dependencies (Service_Role_Client, `SupabasePoolStore`, attacher) |
| `src/agents/reporter/__tests__/` | new | tests and `fixtures.ts` (TEST ONLY) |
| `src/pipeline/stages/reporter.ts` | replaced | stage adapter |
| `src/pipeline/stages/test-variants.ts` | changed | `stubReporterVariant()` |
| `supabase/migrations/20261204120000_attach_run_scale.sql` | new | SC-REP1; fixed timestamp, last of the planned new migrations (after `20261204100000` item-pool and `20261204110000` structural-and-rehearsal) |
| `supabase/tests/database/attach_run_scale.test.sql`, `review_edit_publish.test.sql` | new | pgTAP |
| `supabase/tests/database/schema_objects.test.sql`, `security_hardening.test.sql`, `pipeline_skeleton_grants.test.sql` | changed | function lists and `plan(N)` |
| `src/lib/report/read-model.ts` | new | `getReportView(runId)`, `getReportExport(runId)` (Session_Client) |
| `src/lib/report/labels.ts` | new | `reportLabels()` (server-only; copy and raw templates for the page) |
| `src/lib/report/format.ts` | new | `formatMetric(value, decimals)` (pure) |
| `src/app/runs/[id]/report/page.tsx`, `error.tsx` | new | page and segment error |
| `src/app/runs/[id]/report/export/route.ts` | new | JSON export |
| `src/components/molecules/ReportSection.tsx`, `ItemLabelChip.tsx`, `PrintButton.tsx` | new | section wrapper, chip, print button (client) |
| `src/components/organisms/report/*.tsx` | new | `ReportHeader`, `ReportFramework`, `ReportExistingScales`, `ReportItems`, `ReportDropped`, `ReportPanel`, `ReportStructural`, `ReportRehearsal`, `ReportLog`, `ReportModels`, `ReportEditHistory` |
| `src/app/globals.css` | changed | `@media print` rules |
| `src/lib/run-screen/project.ts`, `src/lib/run-screen/view.ts`, `src/components/molecules/TerminalPanel.tsx` | changed | report link replaces `succeeded_body` |
| `src/lib/review/items.ts` | new | `replaceItemText`, `removeItem`, `addItem`, `dimensionCounts`, `belowMinimum` (pure) |
| `src/lib/review/publish.ts` | new | `dataPolicyFor`, `hideResultsFor`, `checkPublishable` (pure) |
| `src/lib/review/edited.ts` | new | `classifyEdits(rows)` (pure), `readScaleEdits(client, scaleId)` (server-only) |
| `src/lib/review/state.ts` | new | `ReviewActionState`, `ReviewErrorCode` (type only, client-safe) |
| `src/app/actions/scale-review.ts` | new | `editItemText`, `deleteItem`, `renameScale`, `addReserveItem`, `publishScale` |
| `src/app/dashboard/scales/[id]/page.tsx` | changed | draft branch, labels on the read-only view |
| `src/components/organisms/ScaleDetail.tsx` | changed | optional `editedItemIds`, `addedItemIds`, `editedLabel`, `addedLabel` |
| `src/components/organisms/ReviewItems.tsx`, `PublishForm.tsx`, `ReviewHeader.tsx`, `ReserveItems.tsx` | new | review organisms |
| `src/components/molecules/ItemEditRow.tsx`, `RenameScaleForm.tsx`, `DimensionWarning.tsx` | new | review molecules |
| `src/lib/config/schemas/copy.ts`, `runtime.ts`; `app-config/copy-text.yaml`, `pipeline-runtime.yaml`, `app-config/README.md` | changed | new keys, committed `null` |

## Data models

### `runReportSchema` (`src/agents/reporter/schemas.ts`)

All objects are `z.strictObject`. Ids use the existing helpers (`itemIdSchema` from `src/agents/pool/schemas.ts`, `literatureReportSchema` pieces from `src/agents/literature/schemas.ts`). `nullableNumber = z.number().nullable()`.

```ts
const rungEvidence = z.strictObject({
  rung: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  stage: z.enum(["content_panel", "structural_screening", "simulation"]),
  evidence: z.boolean(),
  attemptId: z.uuid().nullable(),
  skipped: z.boolean().optional(),          // rung 3 only
  rehearsalPassed: z.boolean().optional(),  // rung 3 only
});

export const runReportSchema = z.strictObject({
  reportVersion: z.literal(1),
  runId: z.uuid(),
  generatedAt: z.iso.datetime(),
  creatorRole: z.enum(["scientist", "business"]),
  tier: z.number().int().min(0).max(3),
  evidence: z.array(rungEvidence).length(3),
  disclaimers: z.strictObject({
    screeningDraft: z.literal("screening_draft_disclaimer"),
    business: z.literal("business_disclaimer").nullable(),
  }),
  brief: z.strictObject({ constructName: z.string(), constructDefinition: z.string(), targetPopulation: z.string(),
    timeFrame: z.string(), classification: z.enum(["clinical", "non_clinical"]), interviewTurns: z.number().int() }),
  framework: z.strictObject({ revisedAfterTheory: z.literal(true).optional(), definition: statement, dimensions: z.array(frameworkDimension) }),
  works: z.array(citedWork),
  existingScales: z.strictObject({ found: z.array(existingScale), gate: z.strictObject({ asked: z.boolean(), choice: z.literal("build_new").nullable() }) }),
  theoryChoices: z.array(theoryChoice),
  items: z.array(reportItem),               // final items
  reserve: z.array(reserveItem),
  dropped: z.array(droppedRow),
  flags: z.array(flagRow),
  panel: panelSection.nullable(),
  structural: structuralSection.nullable(),
  rehearsal: z.strictObject({ skipped: z.boolean(), labelText: z.string().nullable(), outcome: z.enum(["success", "warning", "cfa_error"]).nullable(),
    personaCount: z.number().int().nullable(), converged: z.boolean().nullable(), results: z.json().nullable() }),
  decisions: z.array(decisionRow),
  questions: z.array(questionRow),
  models: z.array(modelUse),
  config: z.strictObject({ hashes: z.record(z.string(), z.string()), values: z.array(z.strictObject({ file: z.string(), key: z.string(), value: z.json() })) }),
});
```

The Literature_Report parts are copied as the code defines them (`src/agents/literature/schemas.ts`, `literatureReportSchema`), with every field that may be absent marked optional here too:

```ts
const existingScale = z.strictObject({
  id: z.string(), name: z.string(), constructMeasured: z.string(),
  note: z.string().min(1).optional(),            // committee's assessment; never part of `name`
  workKey: z.string(), doi: z.string().nullable(), doiStatus: z.enum(["verified", "unverified"]),
  crossrefTitle: z.string().nullable(), licenseStatus: z.literal("unknown"),
  catalogScaleId: z.uuid().nullable(), match: z.enum(["true", "false", "uncertain"]),
});
const theoryChoice = z.strictObject({
  id: z.string(), point: z.string(), alternatives: z.array(statement).min(2),
  briefField: z.string().nullable().optional(),               // a brief checklist key
  briefAlternativeIndex: z.number().int().min(0).nullable().optional(),
  resolution: z.discriminatedUnion("by", [
    z.strictObject({ by: z.literal("creator"), alternativeIndex: z.number().int().min(0), interruptId: z.uuid() }),
    z.strictObject({ by: z.literal("committee"), alternativeIndex: z.number().int().min(0), decisionId: z.uuid(),
      followedBrief: z.literal(true).optional(), rationale: z.string().min(1).optional() }),
  ]),
});
```

`framework` is already revised after theory when `revisedAfterTheory` is `true`; `buildRunReport` copies it unchanged and never re-applies a resolution. The Run_Report stores `existingScales.found[]` and `theoryChoices[]` in these shapes, so a parse of the Literature_Report part is one-to-one. `ReportExistingScales` renders `note` under `report.scale_note_label` when present. `ReportFramework` also renders the theory choices (heading `report.section_theory`): per choice, the alternatives, the resolution `by`, and, when `followedBrief` is `true`, `report.followed_brief_label` with `rationale`. `ReportFramework` renders `report.framework_revised_note` when `revisedAfterTheory` is `true`. Copy keys `report.scale_note_label`, `report.followed_brief_label` and `report.framework_revised_note` are Drafted_Chrome_Keys committed `null`.

Where `reportItem = { itemId, text, dimensionId, dimensionName, indicatorId, feature, context, origin, versionCount, labelAiWritten: z.literal(true) }`, `droppedRow = { itemRef, itemText, stage, reason, metricValues: z.json().nullable(), thresholdValue: nullableNumber, configHash: z.string().nullable(), createdAt }`, `panelSection = { judges: [{ judgeId, vendor, modelId }], uncertainRule, sCviAve: nullableNumber, sCviMeetsThreshold: z.boolean().nullable(), revisionRoundsUsed: int, items: [{ itemId, version, a, n, uncertain, iCvi, kappaStar, c: z.null(), d: z.null(), verdict, failed: [string], dropped }] }`. The remaining shapes follow the sections of FR-REP-24 to FR-REP-37 one to one; the task that writes the file lists each field in the test `schemas.test.ts` (a fixture that fills every field and parses).

`reporterOutputSchema = z.strictObject({ report: runReportSchema, scaleId: z.uuid(), validityTier: z.number().int().min(0).max(3) })`.

`reserve` is read from the structural output (reserve ids) joined with the Pool_Record texts. `rehearsal.results` holds the stored `sim_cfa_rehearsals.results` JSON unchanged (it already maps R ids back to Item_Ids, FR-SIM-22); the page projects the recovery and fit values from it with a small zod parse `rehearsalResultsSchema` that tolerates `null` leaves.

### `draftScaleSchema`

```ts
export const draftScaleSchema = z.strictObject({
  name: z.string().min(1),
  construct_name: z.string().min(1),
  items: z.array(z.strictObject({
    id: itemIdSchema, text: z.string().min(1), dimension: z.string().min(1),
    reverse_keyed: z.literal(false), origin: z.string().min(1), indicator_id: z.string().min(1),
  })).min(1),
  dimensions: z.array(z.strictObject({ name: z.string().min(1), definition: z.string().min(1), indicators: z.array(z.string().min(1)) })).min(1),
  response_format: responseFormatSchema,
  construct_framework: z.json(),
});
```

## Tier (`tier.ts`)

```ts
export interface Evidence { content: boolean; structural: boolean; rehearsal: boolean }
export function computeTier(e: Evidence): 0 | 1 | 2 | 3 {
  if (!e.content) return 0;
  if (!e.structural) return 1;
  if (!e.rehearsal) return 2;
  return 3;
}
export function deriveEvidence(source: ReportSource): { evidence: Evidence; rows: RungEvidenceRow[] }
```

`deriveEvidence` applies FR-REP-07: `latestSucceeded(stageRows, name)` picks the highest `loop_round`, then the highest `attempt`, among rows with `status = 'succeeded'`; the output is parsed with the stage's own schema; rung 1 needs `activeItemIds.length > 0`, rung 2 needs `selectedItemIds.length > 0`, rung 3 reads `input.skipped === false && input.rehearsal !== null && input.rehearsal.rehearsalPassed === true`.

## Draft_Scale (`build-scale.ts`)

```ts
export function buildDraftScale(report: RunReport, source: ReportSource): DraftScale
```

Steps: (1) dimension list = framework dimensions in order, minus ids whose `coverage_decision` choice is `drop`; (2) per selected item, `dimensionName = nameOf(effectiveDimensionOf(record, item))`; (3) order items by dimension index then numeric Item_Id; (4) `dimensions[i] = { name, definition: statement.text, indicators: indicators.map(i => i.description.text) }`; (5) parse with `draftScaleSchema`; (6) assert unique dimension names, else throw `NonRetryableStageFailure` `report_dimension_name_clash`. A merged dimension (`merge` decision) keeps its own entry in `dimensions` only if at least one item still points at it; otherwise the entry is left out so no dimension has zero items.

## Source loader (`source.ts`)

```ts
export interface ReportSource {
  runId: string;
  creatorRole: "scientist" | "business";
  input: SimulationOutput;                 // ctx.input, parsed
  contentPanel: { attemptId: string; output: ContentPanelOutput } | null;
  structural: { attemptId: string; output: StructuralOutput } | null;
  pool: PoolRecord;
  dropped: DroppedRow[];
  decisions: DecisionRow[];
  interrupts: InterruptRow[];
  modelUse: ModelUseRow[];                 // aggregated in code
  rehearsal: { round: number; labelText: string; results: unknown } | null;
  configSnapshot: { hashes: Record<string, string>; values: ConfigValueRow[] };
}
export async function readAllPages<T>(page: (from: number, to: number) => Promise<T[]>): Promise<T[]>;
```

Queries (Service_Role_Client, each filtered by `run_id`):

| Source | Table and columns | Notes |
| --- | --- | --- |
| stage outputs | `stage_results`: `id, stage_name, attempt, loop_round, status, output:metrics->output` where `stage_name in ('content_panel','structural_screening')` and `status = 'succeeded'` | latest chosen in code |
| dropped | `dropped_items`: all columns, `order by created_at, id` | paged |
| decisions | `agent_decisions`: all, `order by created_at, id` | paged |
| interrupts | `interrupts`: `stage, question, options, answer, purpose, created_at, answered_at`, ordered | paged |
| models | `agent_calls`: `stage, judge_id, prompt_stage, prompt_version, vendor, model_id, model_version, temperature`, `order by id` | paged; counted per distinct tuple in code (`shortcut: client-side aggregation, tens of thousands of rows at most; move to a SQL view if a run grows beyond that`) |
| rehearsal | `sim_cfa_rehearsals`: `round, label_text, results`, `order by round desc limit 1` | none when simulation skipped |
| config | `pipeline_runs`: `config_snapshot` | `hashes` = the last `entries` element, `values` = last per `(file, key)` |
| pool | `ReportPoolPort.load(runId)` | item-pool store |

`readAllPages` calls `page(from, to)` with a constant `PAGE_SIZE` (500, transport detail below the API row cap, not an owner value) until a page returns fewer rows. Test: 1203 fake rows come back whole and in order.

## Reporter core (`reporter.ts`)

```ts
export interface ReporterDeps {
  loadSource(runId: string, input: SimulationOutput): Promise<ReportSource>;
  attachScale(runId: string, draft: DraftScale, tier: number): Promise<string>;   // calls the RPC
  clock: () => Date;
}
export function createReporterCore(deps: ReporterDeps): { run(ctx: StageContext): Promise<StageOutcome> }
```

`run` in order: parse `ctx.input` with `simulationOutputSchema` (failure: `report_source_missing`); `loadSource`; fail `report_source_missing` when `contentPanel` or `structural` is null; fail `report_no_items` when `selectedItemIds` is empty; `deriveEvidence`, `computeTier`; `buildRunReport(source, clock().toISOString())`; `buildDraftScale`; `attachScale` once; build and parse `reporterOutputSchema`; return `{ kind: "completed", output }`. Nothing is written before `attachScale`; a thrown error before it leaves no row. After a crash between `attachScale` and the end of the attempt, the retry calls the RPC again and receives the same id.

The adapter `src/pipeline/stages/reporter.ts` builds the core lazily through `real-deps.ts` (pattern of `src/agents/interviewer/real-deps.ts`), so importing the registry opens no client.

## SC-REP1: `20261204120000_attach_run_scale.sql`

```sql
-- report-and-review task 4.1 (SC-REP1): create the Draft_Scale of a run and link it, once.
create function public.attach_run_scale(p_run_id uuid, p_scale jsonb, p_validity_tier integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.pipeline_runs;
  v_scale_id uuid;
begin
  if p_run_id is null or p_scale is null or p_validity_tier is null then
    raise exception 'attach_run_scale: every argument is required' using errcode = '22004';
  end if;
  if pg_catalog.jsonb_typeof(p_scale) <> 'object' then
    raise exception 'attach_run_scale: p_scale must be a JSON object' using errcode = '22023';
  end if;

  select * into v_run from public.pipeline_runs where id = p_run_id for update;
  if not found then
    raise exception 'attach_run_scale: run not found' using errcode = 'P0002';
  end if;
  if v_run.scale_id is not null then
    return v_run.scale_id;                                   -- idempotent retry
  end if;

  -- Rungs 4 and 5 come from human data only (PRD section 8). This ceiling is the
  -- structure of the ladder, not a psychometric threshold.
  if p_validity_tier < 0 or p_validity_tier > 3 then
    raise exception 'attach_run_scale: tier % is above the human gate', p_validity_tier
      using errcode = '23514';
  end if;

  insert into public.scales (
    source_type, status, name, construct_name, items, dimensions, response_format,
    construct_framework, creator_id, creator_role, validity_tier, pipeline_run_id
  ) values (
    'app_built', 'draft', p_scale ->> 'name', p_scale ->> 'construct_name',
    p_scale -> 'items', p_scale -> 'dimensions', p_scale -> 'response_format',
    p_scale -> 'construct_framework', v_run.creator_id, v_run.creator_role,
    p_validity_tier, p_run_id
  ) returning id into v_scale_id;

  update public.pipeline_runs set scale_id = v_scale_id where id = p_run_id;
  return v_scale_id;
end;
$$;

revoke all on function public.attach_run_scale(uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.attach_run_scale(uuid, jsonb, integer) to service_role;

create unique index scales_app_built_run_unique
  on public.scales (pipeline_run_id)
  where source_type = 'app_built' and pipeline_run_id is not null;
```

Why it works with the existing triggers: inside a SECURITY DEFINER function `current_user` is the function owner, so the `authenticated`-only guards of `validate_and_normalize_scale_insert` and `enforce_scale_lifecycle` do not fire; the integrity rules (unique item ids, dimension names, no reverse-keyed item, response format) still run. A rejected insert raises, the function aborts, and the `update` never happens.

### pgTAP: `attach_run_scale.test.sql`

Synthetic run and user inside a transaction (pattern of `worker_rpcs.test.sql`). Assertions: function is definer with `search_path` set; `service_role` can execute, `anon` and `authenticated` cannot; first call returns an id and one `app_built` `draft` scale exists with `validity_tier` equal to the argument, `data_policy` null, `pipeline_run_id` the run, `creator_id` and `creator_role` equal to the run's; `pipeline_runs.scale_id` equals the id; second call returns the same id and `count(*) = 1`; tier 4 raises `23514`; unknown run raises `P0002`; null argument raises `22004`; an item with `reverse_keyed` true raises and leaves `scale_id` null; an item whose `dimension` is not a dimension name raises; the unique index rejects a second app-built scale for the run (`23505`) and accepts an external scale with the same `pipeline_run_id`.

### pgTAP: `review_edit_publish.test.sql` (review contract)

Runs as `authenticated` with `request.jwt.claims` set. Assertions, one per line: a Creator updates one item's `text` on an own draft and `item_edits` gets one `text_changed` row with `previous_text` and `new_text`; removing an item gives `removed`; adding an item gives `added`; an update with a stale `updated_at` in the filter changes zero rows after another update (`set_updated_at`); a Creator cannot update `validity_tier` (`42501`) or `pipeline_run_id`; another Creator's scale updates zero rows; an item with `reverse_keyed` true is rejected on UPDATE; a Scientist publishes with `data_policy` `research`, status `published`, and a `catalog` share link exists; a Business Creator publishing with `research` is rejected by `scales_app_built_role_policy_match`; Business with `private` and `hide_results` true publishes and has no catalog link; a Scientist with `research` and `hide_results` true is rejected; publishing without `data_policy` is rejected by `scales_publish_completeness`; after publish `items` and `data_policy` updates are rejected; `published` to `draft` is rejected; a Creator can read own `item_edits` and not another's and cannot insert one.

## Report read model (`src/lib/report/read-model.ts`)

```ts
export type ReportView =
  | { kind: "not_found" }
  | { kind: "unavailable"; runStatus: RunStatus }
  | { kind: "ready"; report: RunReport; scaleId: string; validityTier: number; edits: ItemEditRow[]; scaleExists: boolean };

export async function getReportView(runId: string): Promise<ReportView>;
export async function getReportExport(runId: string): Promise<{ report: RunReport; humanEdits: ItemEditRow[] } | null>;
```

`getReportView` (Session_Client): UUID check; `pipeline_runs` select `id, status, scale_id` (RLS: no row means `not_found`); when `status` is not `succeeded`, `unavailable`; `stage_results` select `output:metrics->output` where `stage_name = 'reporter'`, `status = 'succeeded'`, ordered `loop_round desc, attempt desc`, `limit 1`; no row means `unavailable`; parse with `reporterOutputSchema` (failure throws an `Error` naming the run id); `item_edits` select `item_id, edit_type, previous_text, new_text, created_at` where `scale_id = <scaleId>` ordered by `created_at, id`. The scale id comes from the parsed output, not from the run row, so a deleted scale (`scale_id` set null) still shows the report with `scaleExists` false (a select on `scales` by id decides it).

`getReportExport` shares the same reads and returns `null` for every case except `ready`.

## Report page and components

`page.tsx` is a server component: `withConfigErrorSurfaced(async () => { labels = reportLabels(); view = await getReportView(id); ... })`. It reads `ui.report_decimals` with `get("runtime", "ui.report_decimals")` before the data read, as `runs/[id]/page.tsx` does for its keys.

| Component | Layer | Props (all plain data and resolved text) |
| --- | --- | --- |
| `ReportSection` | molecule | `{ id, heading, children }` renders `<section id aria-labelledby>` with an `h2` |
| `ItemLabelChip` | molecule | `{ text, kind: "ai" \| "edited" \| "added" }` text in a `span`; kind drives `data-kind`, never color alone |
| `PrintButton` | molecule, `"use client"` | `{ label }` |
| `ReportHeader` | organism | scale name, tier, `ValidityBadge` inputs (`label`, raw `template`), `ValidityLadderFull` inputs, disclaimers, links, Tier_Note, `exportHref`, labels |
| `ReportFramework`, `ReportExistingScales` | organism | framework and existing-scale data, `doiVerifiedLabel` etc. from the existing `literature.*` keys |
| `ReportItems` | organism | final items, reserve, edited and added id sets, chip labels |
| `ReportDropped` | organism | rows, `decimals` |
| `ReportPanel`, `ReportStructural`, `ReportRehearsal` | organism | section data, the statement or label text, decimals; rehearsal shows `labelText` with every fit value |
| `ReportLog`, `ReportModels`, `ReportEditHistory` | organism | rows |

Rules: all are server components except `PrintButton`; none imports `copy()` or config (the page passes text); numbers go through `MonoNumber` via `formatMetric(value, decimals)` which returns the digits and the component wraps them; a `null` value renders `report.not_computed`; machine codes (`reason`, `stage`, `verdict`, `origin`) are shown as they are stored in a mono `code` element and are not translated (D-RR5).

Column heading keys (one per column, all Drafted_Chrome_Keys): `report.table_item`, `_text`, `_dimension`, `_indicator`, `_feature`, `_context`, `_origin`, `_versions`, `_label`, `_stage`, `_reason`, `_metrics`, `_threshold`, `_config_hash`, `_i_cvi`, `_kappa_star`, `_n`, `_a`, `_uncertain`, `_verdict`, `_judge`, `_vendor`, `_model`, `_flag`, `_quote`, `_method`, `_score`, `_related`, `_prompt`, `_prompt_version`, `_temperature`, `_calls`, `_decision`, `_rationale`, `_question`, `_answer`, `_type`, `_previous`, `_new`, `_time`, `_loading`, `_planted`, `_estimated`, `_difference`, `_file`, `_hash`.

Print rules (`globals.css`): inside `@media print`, `[data-print="hide"]` is `display: none` (nav, buttons, export link), `section` has `break-inside: auto`, `tr` has `break-inside: avoid`, `[data-slot="validity-rung"][data-current]` gets a visible border and bold text that does not rely on color.

## Export route

`GET /runs/[id]/report/export`: `getReportExport(id)`; `null` returns `new Response(null, { status: 404 })`. Else `Response.json({ report, humanEdits }, { headers: { "Content-Disposition": 'attachment; filename="<runId>-report.json"', "Cache-Control": "no-store" } })`. The proxy already redirects a signed-out request for `/runs/**` to sign-in.

## Run page link

`TerminalDisplay` (`src/lib/run-screen/view.ts`) changes its succeeded variant from `{ kind: "succeeded"; body }` to `{ kind: "succeeded"; linkText; href }`. `projectTerminal` returns `href: /runs/${runId}/report` and `linkText: text("run_page.report_link")`. `TerminalPanel` renders a `Link`. The early-end variant is unchanged. Tests that assert `succeeded_body` change in the same task.

## Review

### Page branch

`src/app/dashboard/scales/[id]/page.tsx` keeps its UUID check and its select, adds `pipeline_run_id` and `updated_at` to the select, then:

```ts
if (row.status === "draft") return <ReviewPage ... />   // inline server branch
// else: unchanged ScaleDetail path, plus editedItemIds / addedItemIds from readScaleEdits
```

The draft branch reads: the scale; the run status (`pipeline_runs.status` by `pipeline_run_id`); the edits (`readScaleEdits`); `content_panel.min_items_per_dimension`; `review.max_item_chars`; `review.max_name_chars`; and, when OD-REV-4 is yes, the Reserve_Items from the stored report (`getReportView` data). The check `row.data_policy === null` that throws stays on the non-draft path only.

### Review actions (`src/app/actions/scale-review.ts`)

```ts
"use server";
export type ReviewErrorCode =
  | "save_error" | "save_conflict" | "edit_empty" | "edit_too_long" | "edit_unknown_item"
  | "rename_empty" | "rename_too_long"
  | "publish_empty" | "publish_dimension_empty" | "publish_run_not_succeeded" | "publish_not_confirmed"
  | "reserve_unknown" | "reserve_duplicate" | "reserve_dimension_missing";
export type ReviewActionState = { status: "idle" } | { status: "ok" } | { status: "error"; code: ReviewErrorCode };

export async function editItemText(prev: ReviewActionState, formData: FormData): Promise<ReviewActionState>;
export async function deleteItem(prev, formData): Promise<ReviewActionState>;
export async function renameScale(prev, formData): Promise<ReviewActionState>;
export async function addReserveItem(prev, formData): Promise<ReviewActionState>;
export async function publishScale(prev, formData): Promise<ReviewActionState>;
```

Form fields: `scale_id`, `updated_at` (the raw Concurrency_Token), plus `item_id` and `text` (edit), `item_id` (delete, reserve), `name` (rename), `confirm` and `hide_results` (publish).

Shared flow (`withDraftScale`): (1) validate `scale_id` against the UUID pattern and the token as a non-empty string; (2) Session_Client `select id, status, items, dimensions, creator_role, pipeline_run_id, updated_at from scales where id = $1` (RLS decides ownership); no row or status not `draft` returns `save_error`; (3) parse `items` and `dimensions` with a loose zod schema (`id`, `text`, `dimension`, `reverse_keyed` required, other keys kept); (4) compute the new array with the pure helper; (5) `update(patch).eq("id", id).eq("status", "draft").eq("updated_at", token).select("id")`; an error maps to `save_error`; zero rows map to `save_conflict`; (6) `revalidatePath("/dashboard/scales/<id>")` and return `ok`. The `patch` object is built by one function with a closed key list (`name`, `items`, and for publish `data_policy`, `hide_results`, `status`) and a test asserts no other key appears.

Stale-token handling reads the token string exactly as PostgREST returned it and sends it back unchanged; it is never converted to a `Date`.

`editItemText`: trims; `Array.from(text).length` counted against `review.max_item_chars`; `replaceItemText`. `publishScale`: reads the run (`pipeline_runs.status` where `id = pipeline_run_id`), calls `checkPublishable`, builds `{ data_policy: dataPolicyFor(role), hide_results: hideResultsFor(role, formData.get("hide_results")), status: "published" }`.

`addReserveItem`: reads the stored report through `getReportView` data (Session_Client), finds the Reserve_Item by id, builds `{ id, text, dimension: <name>, reverse_keyed: false, origin: "ai_reserve", indicator_id }`, refuses duplicates and a dimension name that is not in `dimensions`, then `addItem`.

### Pure helpers

```ts
// src/lib/review/items.ts
export interface ScaleItem { id: string; text: string; dimension: string; reverse_keyed: boolean; [key: string]: unknown }
export function replaceItemText(items: readonly ScaleItem[], id: string, text: string): ScaleItem[]; // RangeError when id missing
export function removeItem(items: readonly ScaleItem[], id: string): ScaleItem[];                    // RangeError when id missing
export function addItem(items: readonly ScaleItem[], item: ScaleItem): ScaleItem[];                  // after the last item of the same dimension, else at the end; RangeError on duplicate id
export function dimensionCounts(items: readonly ScaleItem[], dimensions: readonly string[]): Record<string, number>; // Object.fromEntries
export function belowMinimum(counts: Readonly<Record<string, number>>, minimum: number): { dimension: string; count: number }[];

// src/lib/review/publish.ts
export function dataPolicyFor(role: "scientist" | "business"): "research" | "private";
export function hideResultsFor(role: "scientist" | "business", choice: FormDataEntryValue | null): boolean; // business: choice === "hidden"; scientist: false
export function checkPublishable(s: { items: readonly ScaleItem[]; dimensions: readonly string[] }): "publish_empty" | "publish_dimension_empty" | null;

// src/lib/review/edited.ts
export interface ItemEditRow { item_id: string; edit_type: "added" | "removed" | "text_changed" | "modified"; previous_text: string | null; new_text: string | null; created_at: string }
export function classifyEdits(rows: readonly ItemEditRow[]): { edited: string[]; added: string[] };
```

`classifyEdits` folds rows in `created_at` order: `edited` = ids with a `text_changed` or `modified` row; `added` = ids whose last `added` or `removed` row is `added`. `dataPolicyFor` mirrors the database CHECK `scales_app_built_role_policy_match`; the database stays the authority and the pgTAP file asserts the same pairs.

### Review components

| Component | Layer | Notes |
| --- | --- | --- |
| `ReviewHeader` | organism (server) | name, `ValidityBadge`, report link, disclaimers, Tier_Note, `RenameScaleForm` slot |
| `ReviewItems` | organism, `"use client"` | per dimension a `DimensionWarning` when `belowMinimum`, per item an `ItemEditRow`; takes `editAction`, `deleteAction`, `errorTexts: Record<ReviewErrorCode, string>`, labels, `maxItemChars`, `updatedAt` |
| `ItemEditRow` | molecule, `"use client"` | text, chips, edit form (`useActionState`), delete with a confirm step (`review.delete_confirm`) |
| `RenameScaleForm` | molecule, `"use client"` | one field, one button |
| `DimensionWarning` | molecule | raw `review.dimension_minimum_warning` template through `TemplateText`, `MonoNumber` for count and minimum |
| `PublishForm` | organism, `"use client"` | policy sentence, `review.policy_confirm` with a checkbox, hide-results radio for Business only, publish button; disabled until the checkbox is ticked (server re-checks) |
| `ReserveItems` | organism, `"use client"` (task 12) | read-only list and an add form per item |

Client components import no copy helper, no config and nothing under `src/agents/` (the import-graph test of ui-shell covers the new files). Every text arrives by props, errors through the `errorTexts` map keyed by `ReviewErrorCode`.

## Config and copy keys

Committed `null` unless the owner already wrote the text. The agent writes no Drafted_Chrome_Key text; draft proposals go to the owner at gate task 6.1.

| File | Keys |
| --- | --- |
| `copy-text.yaml` | `report.*` (FR-REP-55 table and the column keys above), `run_page.report_link`, `review.*` (FR-REV-27 table), `pipeline_run.failed_report_no_items` |
| `copy-text.yaml`, removed | `run_page.succeeded_body` (task 9.5, OD-REP-7) |
| `pipeline-runtime.yaml` | `ui.report_decimals`, `review.max_item_chars`, `review.max_name_chars` |
| `psychometric-procedure.yaml` | none new. `content_panel.min_items_per_dimension` (exists, 3) is read by the review page. |
| `model-config.yaml` | none. `stages.reporter` stays unused. |

The `config-guard` hook blocks agent edits of `psychometric-procedure.yaml`; this spec needs none.

## Correctness properties

Property tests use fast-check (`numRuns >= 100`, the fixed seed constant of earlier specs, labeled TEST ONLY) over pure functions only.

1. **Tier bounds and order.** `computeTier` returns 0..3; it is monotone in each evidence flag; a true flag above a false flag never raises the result.
2. **Report totality.** For every generated Report_Source, `buildRunReport` output parses with `runReportSchema` and survives `JSON.parse(JSON.stringify(x))` with equal content.
3. **Dropped exactness.** Every source `dropped` row appears exactly once in `report.dropped`, in order.
4. **Draft scale content.** `buildDraftScale` items are exactly the selected items, all `reverse_keyed` false, ids unique, every `dimension` a name in `dimensions`, order by dimension then numeric id; and a TypeScript mirror of the database integrity rules accepts the result.
5. **Determinism.** `buildRunReport(source, t)` called twice returns deeply equal values.
6. **Paging.** `readAllPages` returns all rows in order for any row count and page size.
7. **replaceItemText.** Changes only the target's `text`; length, order, ids and every other key stay equal.
8. **removeItem.** Removes exactly one item and keeps the order of the rest.
9. **addItem.** Adds exactly one item; the other items keep their order; the new item sits after the last item of its dimension.
10. **dimensionCounts.** The values sum to the number of items whose dimension is listed; `belowMinimum` returns exactly the dimensions with `count < minimum`.
11. **classifyEdits.** `edited` and `added` hold only ids that occur in the input rows; an id whose last add or remove row is `removed` is not in `added`.
12. **dataPolicyFor and hideResultsFor.** For both roles the pair (role, policy) is one the database CHECK accepts; Scientist never gets `hide_results` true.
13. **checkPublishable.** Returns null exactly when there is at least one item and every listed dimension has at least one item.

Properties 1, 5, 6, 7 to 13 are cheap and run in `npm test`. Property 2 to 4 generators build a Report_Source from small arbitraries; verify the fast-check arbitrary names against the installed `.d.ts` first (steering `testing.md`).

## Error handling

| Case | Behavior |
| --- | --- |
| Prior stage output missing or unparsable | `NonRetryableStageFailure` `report_source_missing`, copy `pipeline_run.failed_generic`. |
| No selected items | `NonRetryableStageFailure` `report_no_items`, copy `pipeline_run.failed_report_no_items`. |
| Dimension name clash | `NonRetryableStageFailure` `report_dimension_name_clash`. |
| Attach RPC database error | The attempt fails and retries under the orchestrator's normal rule; the RPC is idempotent, so a retry is safe. |
| Report page: other user, bad id | `run_page.not_found`, same markup. |
| Report page: stored output does not parse | `Error` naming the run id; the segment `error.tsx` shows it. |
| Review action: any DB refusal | Code `save_error`; the raw message is logged server-side only. |
| Review action: stale token | Code `save_conflict`; the page re-renders with the current data. |
| Null copy or config key on a page | `ConfigError` naming the key, through `withConfigErrorSurfaced` (existing behavior). |

## Testing strategy

- Unit: `tier.test.ts`, `build-report.test.ts`, `build-scale.test.ts`, `schemas.test.ts`, `source.test.ts` (paging, latest-attempt pick, evidence), `reporter.test.ts` (fake source and attacher: order of calls, idempotent retry, each failure code, no model dependency), `format.test.ts`, `items.test.ts`, `publish.test.ts`, `edited.test.ts`.
- Source scans: `reporter-purity.test.ts` (FR-REP-02, FR-REP-09, FR-REP-43), `wording.test.ts` (FR-REP-41, FR-REV-25).
- Server Actions: `src/app/actions/__tests__/scale-review.test.ts` with a fake Session_Client (a small in-memory `from().select()/update()` double): every error code, the closed patch key list, the token in the filter, no write of protected columns.
- Components: render tests with TEST ONLY props for every organism and molecule (each table, the disclaimers, chips, the print button, `aria-current`, no `dangerouslySetInnerHTML`), the page branch tests with the config test helpers, the run-page link test, and the import-graph test (client modules import no copy helper).
- Route: `export/route.test.ts` (404 for null, headers and body for ready).
- Database: the two pgTAP files and the three updated files, run with `npx supabase test db`.
- Integration (`npm run test:integration`, final checkpoint only): a local-stack test that seeds one run with stage rows, pool entries, dropped rows and a rehearsal row, runs the real core with the real loader and RPC, and asserts the scale row, `scale_id`, the stored output and an idempotent second run.
- Test config values are labeled TEST ONLY and written to a temporary config directory; no test edits a committed file of `app-config/`.

## Documents

`structure.md` (reporter row built; `src/lib/report/`, `src/lib/review/` rows), `psychometrics-screening.md` (reporter built; the tier rule; rungs 4 and 5 only from human data), `supabase-database.md` (SC-REP1 function and index), `ui-components.md` (report and review components; the draft branch supersedes ui-shell Requirement 10.5 for drafts), `app-config/README.md` (new keys), `src/agents/README.md` (reporter folder). Each is updated in the task that changes what it describes.

## Design choices

### Accepted by the owner

None yet. The owner confirms the rows marked "confirm only" in the requirements table before the task that builds them.

### Other design choices (reversible in the task phase)

- **D-RR1 No model in the reporter.** Everything the report shows is already stored. A model would add invention risk and cost (OD-REP-1).
- **D-RR2 Anchored sections on one route, not client tabs.** `desain-ui.md` 3.5 sketches tabs at the run URL. A separate server-rendered route prints whole, needs no client state and keeps the run page small. Switching to tabs later changes only `page.tsx` and the nav.
- **D-RR3 Export at `/runs/[id]/report/export`.** Avoids a dotted route folder (see Repository checks).
- **D-RR4 Frozen report plus live overlay.** The stored report never changes after the run; human edits are read live from `item_edits` and shown beside it. The export carries both under separate keys.
- **D-RR5 Machine codes shown unchanged.** Stage names, reasons, verdicts and origins appear as stored, in a mono element. Translating them would add about forty owner texts for little gain.
- **D-RR6 Server Actions, no RPC for review.** Column grants, triggers and CHECKs already enforce the rules; a second code path would duplicate them. Risk accepted: a read-modify-write on `items`, covered by the Concurrency_Token.
- **D-RR7 Concurrency_Token required.** One extra filter; prevents a stale tab from overwriting a newer edit.
- **D-RR8 Actions live in `src/app/actions/`.** That is where `share-links.ts` lives and where its tests sit.
- **D-RR9 Unique index per run for app-built scales.** Makes idempotence a database fact, not only a code path.
- **D-RR10 Policy derived on the server.** The form carries no `data_policy`; the role decides it, as the CHECK does.
- **D-RR11 Draft page does not use `ScaleDetail`.** The existing component requires a policy and shows read-only data; the draft view has different controls. `ScaleDetail` only gains optional label props for the published view.

## Owner items before a live run

See requirements.md "Before a live run". The reporter and the review pages run without any model key; they need the copy keys of the report and review namespaces, the three runtime keys, and the keys the earlier stages need.
