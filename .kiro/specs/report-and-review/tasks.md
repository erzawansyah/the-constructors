# Implementation Plan: report-and-review

## Overview

TypeScript (Node 22, Next.js 16 App Router, React 19, Zod 4, vitest, fast-check, Testing Library), one SQL migration and three pgTAP files. It follows design.md as written and implements requirements.md. Neither document changes in any task. No model is called anywhere in this spec.

Order:

1. Read the neighbours, then the owner confirms the "confirm only" decisions.
2. Pure core, in parallel: tier, schemas, draft-scale mapping, review helpers.
3. Migration SC-REP1 and the database tests; config and copy schemas.
4. Owner gates for wording and numbers (they block the live demo, not the build).
5. Reporter stage: source loader, core, adapter, wiring.
6. Report read model, export route, report components and page.
7. Review actions, review components, page branch.
8. Reserve swap (only if the owner says yes), documents, final checkpoint.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit.
- Never edit `.kiro/specs/report-and-review/requirements.md` or `design.md`, any other spec folder, anything in `notes/`, or `.env*`.
- Never edit `app-config/psychometric-procedure.yaml` (the `config-guard` hook blocks it; this spec needs no key there).
- Invent no number, threshold, bound or wording. Every new config key and Owner_Wording_Key is committed as `null`. Drafted_Chrome_Key texts are proposed to the owner in task 6.1 and written only after approval. No `??`, `||` or default parameter for `ui.report_decimals`, `review.max_item_chars` or `review.max_name_chars`. The only numeric literals allowed in new code are structural: the ladder bound 0 to 3 (tier) with its comment, the `500` page size of `readAllPages` with its `shortcut:` comment, and array indexes.
- The reporter and every file under `src/agents/reporter/` make no model call and import nothing from `src/agents/models/`, `src/agents/prompt-registry/`, `src/agents/structured/` or a vendor SDK.
- Write no word of validity or diagnosis in a string literal of the new code (FR-REP-41). No `dangerouslySetInnerHTML`. No explicit `any`.
- Client components import no copy helper, no config loader, nothing under `src/agents/`, no service-role client. Every text arrives by props.
- Only `src/agents/reporter/pool-port.ts` imports `src/agents/pool/*`. If the item-pool code does not exist yet (task 1.1), the tasks that need it (7.1 onward) stop and report; they write no stand-in module under `src/agents/pool/`.
- Tests use TEST ONLY fixtures, the config helpers of `src/lib/config/__tests__/fixtures.ts` and no network. No test edits a committed file of `app-config/`. Fixtures that look like owner values are labeled `TEST ONLY`.
- Property tests: fast-check, `numRuns >= 100`, the fixed seed constant of the existing property tests labeled `TEST ONLY`, `verbose: true`, one `fc.assert` per property of design.md, tag comment `// Feature: report-and-review, Property N: <title>`. Verify arbitrary names against the installed fast-check `.d.ts`. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property or the generator.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` plus `npm run typecheck`. Checkpoints run `npm test`, `npm run typecheck` and, when a migration or pgTAP file changed, `npx supabase test db`. `npm run test:integration` runs only at the final checkpoint.
- A task that sees a typecheck error in a file another task of the same wave is writing reports it and does not edit that file.
- No task runs a billable script. No task calls a model.

## Wave graph

Tasks in one wave write disjoint files and may run in parallel. A wave starts when every task it depends on has finished.

| Wave | Tasks | Needs | Files owned (one owner each) |
| --- | --- | --- | --- |
| W0 | 1.1 | none | none (read only) |
| W1 | 2.1, 2.2, 2.4, 2.5, 4.1, 5.1 | none | `reporter/tier.ts`; `reporter/schemas.ts`; `lib/review/items.ts`; `lib/review/publish.ts`, `edited.ts`, `state.ts`; the migration; `config/schemas/copy.ts`, `runtime.ts`, the three YAML files that gain keys, `app-config/README.md` |
| W1b | 1.2 (owner gate) | W0 | none |
| W2 | 2.3, 3.1, 3.2, 4.2, 4.3, 4.4 | W1 | `build-scale.ts`; `build-report.ts`; `__tests__/fixtures.ts`; the three pgTAP edits (4.4 owns the three existing files) |
| W3 | 7.1, 7.2, 8.1, 8.2, 10.1 | W2, 1.1, 1.2 | `pool-port.ts`, `source.ts`; `reporter.ts`; `lib/report/*`; `export/route.ts`; `app/actions/scale-review.ts`, `lib/review/edited.ts` read function |
| W3b | 6.1, 6.2 (owner gates) | 5.1 | none |
| W4 | 7.3, 9.1, 9.2, 9.3, 9.4, 11.1, 11.2 | W3 | `stages/reporter.ts`, `test-variants.ts`; report molecules; report organisms (three disjoint groups); review molecules and organisms (two disjoint groups) |
| W5 | 9.5, 11.3 | W4 | `app/runs/[id]/report/*`, `globals.css`, `run-screen/project.ts`, `view.ts`, `TerminalPanel.tsx`, and (after 5.1) the removal of `run_page.succeeded_body` in `copy.ts` and `copy-text.yaml`; `dashboard/scales/[id]/page.tsx`, `ScaleDetail.tsx` |
| W6 | 12.1, 12.2 (only if OD-REV-4 is yes) | W5 | `actions/scale-review.ts` (extension), `ReserveItems.tsx`, page slot |
| W7 | 13.1, 13.2 | all | documents; final checkpoint |

Shared files and their single owner per wave: `src/lib/config/schemas/copy.ts` and `app-config/copy-text.yaml` are written by 5.1 in W1 and again by 9.5 in W5 (one removal, after 5.1); `src/app/actions/scale-review.ts` by 10.1 in W3 and 12.1 in W6; `src/pipeline/stages/reporter.ts` only by 7.3.

Owner gates are explicit tasks: **1.2** (confirm-only decisions), **6.1** (wording), **6.2** (numbers). 12 is skipped when OD-REV-4 is no.

## Tasks

- [x] 1. Read the neighbours and confirm the open decisions
  - [x] 1.1 Align with item-pool, content-panel and structural-and-rehearsal
    - Read `.kiro/specs/item-pool/` (all three files), `.kiro/specs/content-panel/`, `.kiro/specs/structural-and-rehearsal/` (all files that exist), `src/agents/pool/`, `src/agents/content-panel/`, `src/agents/structural/`, `src/agents/simulation/`, `src/pipeline/stages/simulation.ts` and `structural_screening.ts`. Compare with the table "Assumed interfaces" in design.md: `simulationOutputSchema` and `structuralOutputSchema` field names, `PoolStore.load`, `PoolRecord`, `effectiveDimensionOf`, the `language_flag` entry payload, the `coverage_decision` payload (choice `drop`, `merge`), and `sim_cfa_rehearsals.results`.
    - Write the findings in the report and keep them for the header comments of `pool-port.ts` and `source.ts`: which names matched, which differ, and the exact adaptation. If the pool code does not exist, say so; tasks 2.x to 6.x and 8.x to 11.x continue; tasks 7.1 onward stop.
    - Also read `src/lib/config/__tests__/fixtures.ts` and `src/pipeline/__tests__/integration/local-stack.ts` and note the helper names the later tests use.
    - _Requirements: FR-REP-03, FR-REP-05, FR-REP-25 to FR-REP-37_
  - [x] 1.2 **Owner gate: confirm the "confirm only" decisions**
    - Show the owner the table rows OD-REP-1, OD-REP-2, OD-REP-3, OD-REP-5, OD-REP-6, OD-REV-1, OD-REV-2, OD-REV-3, OD-REV-4, OD-REV-6 and OD-REV-9 with the recommendation of each. Record each answer in the task report. OD-REV-4 decides whether task 12 runs. OD-REP-2 decides the rule of `deriveEvidence` (task 2.1 builds the recommended rule; a different answer changes only that function).
    - Do not start tasks 7.x, 10.x, 11.x before the owner answers OD-REP-2 and OD-REV-3.
    - _Requirements: FR-REP-07, FR-REP-08, FR-REV-05, FR-REV-14, FR-REV-15, FR-REV-23, FR-REV-24_

- [x] 2. Pure core
  - [x] 2.1 Create `src/agents/reporter/tier.ts`
    - `Evidence`, `computeTier`, `deriveEvidence(source)` and the helper `latestSucceeded(rows, stageName)` exactly as in design.md "Tier". The ceiling comment says "rungs 4 and 5 come from human data only (PRD section 8); structural, not an owner value". Import types from `source.ts` as `import type` only (the file is written in 7.1; until then declare the minimal `StageRow` and `ReportSourceLike` types in this file and let 7.1 replace them).
    - Tests `tier.test.ts`: examples for each tier 0 to 3, a true rung above a false rung does not count, `latestSucceeded` picks the highest `loop_round` then `attempt`, a failed newer attempt is ignored, rung 3 false when `skipped` is true. Property 1 (bounds, monotone).
    - _Requirements: FR-REP-07, FR-REP-08, FR-REP-09, FR-REP-10_
  - [x] 2.2 Create `src/agents/reporter/schemas.ts`
    - `runReportSchema` and every sub-schema of FR-REP-24 to FR-REP-37, `reporterOutputSchema`, `draftScaleSchema`, `rehearsalResultsSchema` (tolerates `null` leaves; the schema of the same name in `src/agents/simulation/schemas.ts` is reused when it exists, not written twice). `existingScale` and `theoryChoice` follow design.md exactly, with `note`, `briefField`, `briefAlternativeIndex`, `resolution.followedBrief`, `resolution.rationale` and `framework.revisedAfterTheory` optional; add a test that parses a TEST ONLY `literatureReportSchema` fixture with and without them. Import `literatureReportSchema` pieces, `responseFormatSchema` and `itemIdSchema` from where task 1.1 found them. If `responseFormatSchema` or `itemIdSchema` is missing from the repository, stop and report.
    - Tests `schemas.test.ts`: a TEST ONLY fixture that fills every field parses; each strict object rejects an extra key; `tier` 4 is rejected; `reverse_keyed: true` is rejected by `draftScaleSchema`; `c` and `d` must be `null`; the parsed fixture survives a JSON round trip (FR-REP-38).
    - _Requirements: FR-REP-06, FR-REP-16, FR-REP-24 to FR-REP-38_
  - [x] 2.3 Create `src/agents/reporter/build-scale.ts`
    - `buildDraftScale(report, source)` as in design.md "Draft_Scale": dimension names not ids, dropped dimensions excluded, merged dimensions folded, unique names, order, `reverse_keyed: false`, parse with `draftScaleSchema`, `NonRetryableStageFailure` `report_dimension_name_clash`.
    - Tests `build-scale.test.ts`: example with a `drop` and a `merge` decision; name clash throws; Properties 4. Write the TypeScript mirror of the database integrity rules (unique ids, dimension is a name, no reverse-keyed item) as a test helper in the test file.
    - _Requirements: FR-REP-11 to FR-REP-16_
  - [x] 2.4 Create `src/lib/review/items.ts`
    - `ScaleItem`, `replaceItemText`, `removeItem`, `addItem`, `dimensionCounts` (built with `Object.fromEntries`), `belowMinimum`. Pure; no import of config or Supabase.
    - Tests `items.test.ts`: examples including an item id `"__proto__"` and a dimension named `"__proto__"`; Properties 7, 8, 9, 10.
    - _Requirements: FR-REV-06, FR-REV-08, FR-REV-13, FR-REV-14, FR-REV-16_
  - [x] 2.5 Create `src/lib/review/publish.ts`, `edited.ts` (pure part) and `state.ts`
    - `dataPolicyFor`, `hideResultsFor`, `checkPublishable`; `ItemEditRow`, `classifyEdits`; the types `ReviewErrorCode` and `ReviewActionState` (type-only file, client-safe).
    - Tests `publish.test.ts` and `edited.test.ts`: both roles, a dimension with no item, an empty scale, a removed-then-added item; Properties 11, 12, 13.
    - _Requirements: FR-REV-03, FR-REV-18, FR-REV-19, FR-REV-20_

- [x] 3. Report builder
  - [x] 3.1 Create `src/agents/reporter/build-report.ts`
    - `buildRunReport(source, generatedAt)` filling every section of FR-REP-24 to FR-REP-37: items joined from the Pool_Record, dropped rows with the item text of the dropped version, flags, panel from the content-panel output, structural from the structural output, rehearsal from the stored row (a `null` stays `null`), models aggregated per distinct tuple, config hashes and last values. No clock read inside; `generatedAt` is an argument.
    - Tests `build-report.test.ts`: a full TEST ONLY source gives the expected sections and counts; rehearsal skipped; structural `nmi.initial` null; a dropped row appears once; Properties 2, 3, 5.
    - _Requirements: FR-REP-24 to FR-REP-38, FR-REP-10_
  - [x] 3.2 Create `src/agents/reporter/__tests__/fixtures.ts`
    - TEST ONLY `ReportSource` fixtures (full run, skipped rehearsal, empty selection), a `TEST_ONLY_RUN_REPORT` built from the full one and a fake attacher. Obviously fake texts. No value that looks like an owner threshold; metric numbers come from the fixture and are labeled.
    - _Requirements: FR-REP-58_

- [x] 4. Database
  - [x] 4.1 Migration SC-REP1
    - Create `supabase/migrations/20261204120000_attach_run_scale.sql` exactly as in design.md (fixed timestamp; keep the name). Function, revoke, grant and the partial unique index. Apply it to the local stack with `npx supabase db reset` only if the repository's README says that is the normal path; otherwise leave application to the pgTAP run.
    - _Requirements: FR-REP-17, FR-REP-18, FR-REP-19, FR-REP-20, FR-REP-21_
  - [x] 4.2 pgTAP `attach_run_scale.test.sql`
    - Assertions listed in design.md "pgTAP: attach_run_scale.test.sql". Synthetic fixtures inside a transaction that rolls back.
    - _Requirements: FR-REP-22_
  - [x] 4.3 pgTAP `review_edit_publish.test.sql`
    - Assertions listed in design.md "pgTAP: review contract". It adds no migration; if an assertion fails, the database does not enforce what the Review_Actions rely on: stop and report, change no migration.
    - _Requirements: FR-REV-06, FR-REV-10, FR-REV-12, FR-REV-19, FR-REV-21, FR-REV-28_
  - [x] 4.4 Update the three existing database tests
    - Add `attach_run_scale(uuid, jsonb, integer)` to the function lists in `schema_objects.test.sql`, `security_hardening.test.sql` (definer, fixed `search_path`, only `service_role` executes) and `pipeline_skeleton_grants.test.sql`, and update each `plan(N)`. Follow the way `upsert_external_scale` is listed.
    - _Requirements: FR-REP-22_
  - [x] 4.5 Checkpoint (pgTAP counted passed by Erza (44 files, 926 tests) on her last run, no SQL changed since)
    - `npx supabase test db`, `npm test`, `npm run typecheck`. Report the printed pgTAP counts.

- [x] 5. Config and copy schemas
  - [x] 5.1 Schemas, committed `null` keys, README
    - `src/lib/config/schemas/copy.ts`: add the `report.*` keys (FR-REP-55 table and the column keys of design.md), `run_page.report_link`, the `review.*` keys (FR-REV-27 table), `pipeline_run.failed_report_no_items`. `review.dimension_minimum_warning` declares the placeholders `{dimension}`, `{count}`, `{minimum}`. `runtime.ts`: `ui.report_decimals`, `review.max_item_chars`, `review.max_name_chars` (positive integers).
    - Commit every new key as `null` in `app-config/copy-text.yaml` and `app-config/pipeline-runtime.yaml` with a comment naming the class (Owner_Wording_Key or Drafted_Chrome_Key). Do not remove `run_page.succeeded_body` yet (task 9.5). Update `app-config/README.md`.
    - Update the config and copy tests that enumerate keys; the `copy-text.test.ts` scanners must still pass (null values are skipped).
    - _Requirements: FR-REP-55, FR-REP-56, FR-REV-27_
  - [x] 5.2 Checkpoint
    - `npm test`, `npm run typecheck`.

- [x] 6. Owner gates
  - [x] 6.1 **Owner gate: wording**
    - Show the owner, in one list: the Drafted_Chrome_Key keys with a short proposed text for each (the agent drafts, the owner edits); the Owner_Wording_Keys with what each text must do (`report.no_existing_scales`, `report.no_dropped_items`, `report.rehearsal_skipped`, `report.no_edits`, `report.empty_search_note`, `pipeline_run.failed_report_no_items`, `review.policy_confirm`, `review.dimension_minimum_warning` with its three placeholders, `review.tier_note`); and OD-REP-7 (replace `run_page.succeeded_body`). Write approved texts into `app-config/copy-text.yaml` only after the owner approves each. A text that holds a blocked term (OD-REP-6) stops here and goes back to the owner.
    - Blocks: the live demo and any page test that reads a committed key. Component and action tests use TEST ONLY props and the temporary config helpers, so build tasks do not wait.
    - _Requirements: FR-REP-55, FR-REP-56, FR-REV-27, FR-REV-17_
  - [x] 6.2 **Owner gate: numbers**
    - Ask the owner for `ui.report_decimals`, `review.max_item_chars` and `review.max_name_chars` (OD-REP-8, OD-REV-8). Paste them into `app-config/pipeline-runtime.yaml` after the owner states them. Suggest no number.
    - _Requirements: FR-REP-48, FR-REV-07, FR-REV-09_

- [x] 7. The Reporter_Stage
  - [x] 7.1 Create `pool-port.ts` and `source.ts`
    - `pool-port.ts`: the header comment from task 1.1, `ReportPoolPort { load(runId): Promise<PoolRecord> }`, the mapping from Pool_Record to `FlagRow[]` and to the item metadata the report needs, and the `drop` and `merge` decision lookups for `buildDraftScale`. It is the only importer of `src/agents/pool/*`.
    - `source.ts`: `ReportSource`, `readAllPages` (constant `PAGE_SIZE` 500 with a `shortcut:` comment), `loadReportSource(deps, runId, input)` with the queries of design.md "Source loader". Replace the placeholder types of task 2.1 by the real ones.
    - Tests `source.test.ts` with a fake Supabase double: 1203 rows come back whole and in order (Property 6); the latest succeeded attempt is chosen; a missing structural output gives `structural: null`; aggregation per tuple counts calls; only the given `run_id` is queried (assert the filter on every `from()`); no query touches `human_responses`.
    - _Requirements: FR-REP-03, FR-REP-04, FR-REP-36, FR-REP-37, FR-REP-43_
  - [x] 7.2 Create `src/agents/reporter/reporter.ts`
    - `createReporterCore(deps)` and the step order of design.md "Reporter core". Failure codes `report_source_missing`, `report_no_items`.
    - Tests `reporter.test.ts` (fake source, fake attacher, fixed clock): call order (load, evidence, report, scale, attach once, output); output parses with `reporterOutputSchema`; a second `run` with the same attacher id returns the same `scaleId`; each failure writes nothing (the attacher is not called); tier equals `computeTier` of the evidence; `deps` has exactly `loadSource`, `attachScale`, `clock`.
    - Test `reporter-purity.test.ts`: scan `src/agents/reporter/` for forbidden imports, `fetch(`, `human_responses`, `response_count`, and any write of `validity_tier` outside the attacher argument.
    - _Requirements: FR-REP-02, FR-REP-05, FR-REP-06, FR-REP-09, FR-REP-23, FR-REP-43_
  - [x] 7.3 Adapter, real deps, registry, stub variant
    - `src/agents/reporter/real-deps.ts` (lazy Service_Role_Client, `SupabasePoolStore`, attacher that calls `rpc("attach_run_scale", ...)` and throws on error). Replace `src/pipeline/stages/reporter.ts` with the adapter of design.md (`modelKey: null`, `isStub: false`, `persistOutput: true`, `inputSchema` `simulationOutputSchema` (structural-and-rehearsal task 18.1 owns the change of the stub's input schema and has made it; keep it), `outputSchema` `reporterOutputSchema`). Add `stubReporterVariant()` to `test-variants.ts`. Update the pipeline tests that ran the reporter stub (`src/pipeline/__tests__/`, including the registry shape test and `stub-run.integration.test.ts`) to use the variant.
    - Test: the registry holds the real reporter (`isStub` false, `modelKey` null); importing the registry creates no Supabase client and reads no env variable.
    - _Requirements: FR-REP-01, FR-REP-57_
  - [x] 7.4 Integration test
    - `src/pipeline/__tests__/integration/report-run.integration.test.ts` on the local stack (pattern of `local-stack.ts`): seed a user, a run, stage rows with outputs, pool entries, dropped rows, a rehearsal row; run the real core; assert the `scales` row (`app_built`, `draft`, tier, `data_policy` null, items and dimension names), `pipeline_runs.scale_id`, one row after a second run, and the stored output parses. Not run until the final checkpoint.
    - _Requirements: FR-REP-04, FR-REP-18, FR-REP-58_
  - [x] 7.5 Checkpoint
    - `npm test`, `npm run typecheck`.

- [x] 8. Report read model and export
  - [x] 8.1 Create `src/lib/report/read-model.ts`, `labels.ts`, `format.ts`
    - `getReportView`, `getReportExport` as in design.md; `reportLabels()` returns every resolved text and raw template the page needs (server-only, uses `copy()` and `get("copy", ...)`); `formatMetric(value, decimals)` returns the digit string, `null` handled by the caller.
    - Tests `read-model.test.ts` with a fake Session_Client: bad id, unknown run, not succeeded, no reporter output, ready, unparsable output throws naming the run id, deleted scale gives `scaleExists` false; `format.test.ts`: decimals, negative, zero, large.
    - _Requirements: FR-REP-44, FR-REP-45, FR-REP-46, FR-REP-48, FR-REP-49_
  - [x] 8.2 Create `src/app/runs/[id]/report/export/route.ts`
    - As in design.md "Export route". Test `export/route.test.ts`: 404 with an empty body for `null`; headers and body for ready; the body holds `report` and `humanEdits` and no copy text.
    - _Requirements: FR-REP-51_

- [x] 9. Report page
  - [x] 9.1 Molecules
    - `ReportSection`, `ItemLabelChip`, `PrintButton` (client). Tests: heading wiring (`aria-labelledby`), chip text and `data-kind`, button calls `window.print`.
    - _Requirements: FR-REP-49, FR-REP-52, FR-REP-54_
  - [x] 9.2 Organisms: header, framework, existing scales, items
    - `ReportHeader` (disclaimers, `ValidityBadge`, `ValidityLadderFull`, links, Tier_Note, export link and print button marked `data-print="hide"`), `ReportFramework` (framework, theory choices with `followedBrief` marker and `rationale`, `report.framework_revised_note` when `revisedAfterTheory`), `ReportExistingScales` (with the optional `note` under `report.scale_note_label`), `ReportItems` (final items with the AI chip and the edited or added chip, reserve list). Add component tests with a Literature_Report part that has none of the optional fields, and one that has all of them (`note`, `briefField`, `briefAlternativeIndex`, `followedBrief`, `rationale`, `revisedAfterTheory`). Tests with TEST ONLY props: both disclaimers present for Business, only the first for Scientist; ladder `aria-current` on the reached rung and none for tier 0; every number inside `data-slot="mono-number"`; item text with `<b>x</b>` renders as text.
    - _Requirements: FR-REP-25 to FR-REP-29, FR-REP-39, FR-REP-47, FR-REP-48, FR-REP-49, FR-REP-50, FR-REP-54_
  - [x] 9.3 Organisms: dropped, panel, structural
    - `ReportDropped` (one row per dropped item, all six fields), `ReportPanel` (judges, per-item indices, `not_computed` for `c` and `d`, `statements.llm_judges` and the label), `ReportStructural` (removals, NMI pair with `null` shown as not computed, `nmiDrop` flag, the statement and the label). Tests: a `null` shows the not-computed text and never 0; the statement text is rendered next to the section.
    - _Requirements: FR-REP-30 to FR-REP-33, FR-REP-40, FR-REP-48_
  - [x] 9.4 Organisms: rehearsal, log, models, edit history
    - `ReportRehearsal` (label text with every fit value; skipped text; recovery table with `null` kept), `ReportLog` (decisions and questions), `ReportModels` (and config hashes), `ReportEditHistory` (rows or `report.no_edits`). Tests: no fit value renders outside the rehearsal section; skipped state; empty edits.
    - _Requirements: FR-REP-34 to FR-REP-37, FR-REP-40, FR-REP-49, FR-REP-10_
  - [x] 9.5 Page, error boundary, print CSS, run page link, wording scan
    - `src/app/runs/[id]/report/page.tsx` and `error.tsx` (client, passes to `PageErrorView`); `@media print` rules in `src/app/globals.css`; `TerminalDisplay` succeeded variant, `project.ts`, `TerminalPanel.tsx` with the report link; remove `run_page.succeeded_body` from `copy.ts` and `copy-text.yaml` and fix every reference and test (run `grep` for the key first). Early-end panel unchanged.
    - Tests: the page for each `ReportView` kind (not found markup identical for bad id and other user, unavailable with link, ready); section order; one `h1`; the run-page terminal shows the link and an early end does not; `wording.test.ts` source scan of the report files (FR-REP-41, FR-REP-42); the import-graph test still passes.
    - _Requirements: FR-REP-41, FR-REP-42, FR-REP-44 to FR-REP-47, FR-REP-52, FR-REP-53, FR-REP-54_
  - [x] 9.6 Checkpoint
    - `npm test`, `npm run typecheck`.

- [x] 10. Review actions
  - [x] 10.1 Create `src/app/actions/scale-review.ts` and `readScaleEdits`
    - `editItemText`, `deleteItem`, `renameScale`, `publishScale` with the shared flow of design.md "Review actions" (UUID check, draft read, loose zod parse of items, pure helper, closed patch key list, update with `.eq("status","draft")` and `.eq("updated_at", token)`, error mapping, `revalidatePath`). `readScaleEdits(client, scaleId)` in `src/lib/review/edited.ts`.
    - Tests `scale-review.test.ts` with a fake Session_Client: every `ReviewErrorCode` of those four actions; unknown id; stale token returns `save_conflict` and writes nothing; the patch object holds only allowed keys (assert on the recorded update argument, for each action); `publishScale` derives the policy from the stored role and ignores a `data_policy` field in the form; Business `hide_results` follows the form, Scientist is always false; a database error message never appears in the returned state; text stored trimmed; code-point counting (an emoji counts once).
    - _Requirements: FR-REV-06 to FR-REV-12, FR-REV-19, FR-REV-20, FR-REV-26_

- [x] 11. Review UI
  - [x] 11.1 Molecules `ItemEditRow`, `DimensionWarning`, `RenameScaleForm` and organism `ReviewItems`
    - Client components with props only (labels, `errorTexts: Record<ReviewErrorCode, string>`, `maxItemChars`, `updatedAt`, actions). Delete asks a confirmation step first. Tests (Testing Library with a fake action): edit shows the form, save calls the action with the token and the text, an error code shows its mapped text, cancel restores the row, delete needs the confirm click, the warning shows count and minimum through `MonoNumber`, an item text with markup renders as text.
    - _Requirements: FR-REV-03, FR-REV-06, FR-REV-08, FR-REV-09, FR-REV-14, FR-REV-26_
  - [x] 11.2 Organisms `ReviewHeader` and `PublishForm`
    - `ReviewHeader` (server): name, badge, report link, disclaimers, Tier_Note. `PublishForm` (client): policy sentence, `review.policy_confirm` and checkbox, Business-only hide-results radio, publish button disabled until the checkbox is ticked. Tests: Scientist form has no hide-results control; Business has both options; the form carries no `data_policy` field; the button is disabled until the box is ticked; refusal texts by code.
    - _Requirements: FR-REV-02, FR-REV-17, FR-REV-18, FR-REV-22, FR-REV-24_
  - [x] 11.3 Page branch and labels on the read-only view
    - `src/app/dashboard/scales/[id]/page.tsx`: select `pipeline_run_id` and `updated_at`; draft branch as in design.md; the `data_policy` null check stays on the non-draft path; `ScaleDetail` gains the optional `editedItemIds`, `addedItemIds`, `editedLabel`, `addedLabel` and the published view passes them from `readScaleEdits`. Update `src/app/dashboard/__tests__/` and `ScaleDetail` tests.
    - Tests: a draft with `data_policy` null renders the Review_Page and does not throw; a published scale renders `ScaleDetail` and `ShareLinkManager` as before; another user's scale shows `dashboard.not_found`; the edited label shows on both views; the minimum warning shows for a dimension under `content_panel.min_items_per_dimension` (TEST ONLY config).
    - _Requirements: FR-REV-01, FR-REV-02, FR-REV-03, FR-REV-04, FR-REV-05, FR-REV-14, FR-REV-21_
  - [x] 11.4 Checkpoint
    - `npm test`, `npm run typecheck`.

- [ ] 12. Reserve swap (run only if the owner answered yes to OD-REV-4 in task 1.2; otherwise mark skipped) (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
  - [ ] 12.1 `addReserveItem` action (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - Extend `scale-review.ts`: read the Reserve_Item from the stored report on the server; `reserve_unknown`, `reserve_duplicate`, `reserve_dimension_missing`; `origin` `ai_reserve`, `reverse_keyed` false; text never taken from the client. Tests: the client-sent `text` field is ignored; each refusal; the update is one `addItem`.
    - _Requirements: FR-REV-16_
  - [ ] 12.2 `ReserveItems` organism and page slot (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - Read-only list with an add form per item; error texts by code. Test: renders only reserve items; a successful add calls the action with the id only.
    - _Requirements: FR-REV-15_

- [x] 13. Documents and final checkpoint
  - [x] 13.1 Documents
    - Update `.kiro/steering/structure.md`, `psychometrics-screening.md`, `supabase-database.md`, `ui-components.md` (including the note that the draft branch supersedes ui-shell Requirement 10.5 for drafts), `app-config/README.md` and `src/agents/README.md` as listed in design.md "Documents". Keep each change to the lines that describe what this spec changed.
    - _Requirements: FR-REP-59, FR-REV-29_
  - [x] 13.2 Final checkpoint
    - `npm test`, `npm run typecheck`, `npx supabase test db`, `npm run test:integration` (the only point where the integration tests run). Report: printed pgTAP and vitest counts, the list of files to commit, the keys still `null` and which owner gate each waits on (6.1, 6.2), and the two stated limits (no rewrite request, tier not lowered by an edit).
    - _Requirements: all_

## Requirement coverage

| Requirement ids | Tasks |
| --- | --- |
| FR-REP-01 to FR-REP-06 | 2.2, 7.1, 7.2, 7.3 |
| FR-REP-07 to FR-REP-10 | 1.2, 2.1, 3.1, 9.4 |
| FR-REP-11 to FR-REP-16 | 2.2, 2.3 |
| FR-REP-17 to FR-REP-23 | 4.1 to 4.4, 7.2, 7.4 |
| FR-REP-24 to FR-REP-38 | 2.2, 3.1, 7.1, 9.2 to 9.4 |
| FR-REP-39 to FR-REP-43 | 7.2, 9.2 to 9.5 |
| FR-REP-44 to FR-REP-54 | 8.1, 8.2, 9.1 to 9.5 |
| FR-REP-55, FR-REP-56 | 5.1, 6.1 |
| FR-REP-57 to FR-REP-59 | 3.2, 7.3, 7.4, 13.1 |
| FR-REV-01 to FR-REV-05 | 1.2, 11.2, 11.3 |
| FR-REV-06 to FR-REV-14 | 2.4, 4.3, 10.1, 11.1 |
| FR-REV-15, FR-REV-16 | 12.1, 12.2 |
| FR-REV-17 to FR-REV-22 | 2.5, 10.1, 11.2 |
| FR-REV-23 to FR-REV-26 | 1.2, 10.1, 11.1, 11.2 |
| FR-REV-27 to FR-REV-29 | 5.1, 6.1, 6.2, 13.1 |
## Notes
- Task 12 (12.1 and 12.2, reserve swap) was skipped by the owner on 4 Dec 2026: cut for the hackathon deadline. Its boxes stay unticked; `review.reserve_heading`, `review.add_reserve_button` and `review.error_reserve` stay `null`.
- Tasks 1.2 (confirm-only decisions), 6.1 (wording) and 6.2 (numbers) are owner gates. Do not start 7.x, 10.x or 11.x before the owner answers OD-REP-2 and OD-REV-3 in 1.2. Gates 6.1 and 6.2 block the live demo, not the build.
- Tasks 4.5, 5.2, 7.5, 9.6, 11.4 and 13.2 are checkpoints. Only 13.2 runs `npm run test:integration`; `npx supabase test db` runs at the checkpoints after a migration or pgTAP change.
- Task 12 (12.1 and 12.2) is optional. Run it only if the owner answered yes to OD-REV-4 in 1.2; otherwise mark it skipped in the report and go to 13.1.
- Task 1.1 reads the item-pool code. If `src/agents/pool/` does not exist, tasks 7.1 onward stop and report; no stand-in module is written.
- `src/lib/config/schemas/copy.ts` and `copy-text.yaml` are written by 5.1 and again by 9.5, `scale-review.ts` by 10.1 and then 12.1, so those tasks sit in different waves. Task 7.4 only writes the integration test; it runs at 13.2.
## Task Dependency Graph
```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.4", "2.5", "4.1", "5.1"] },
    { "id": 3, "tasks": ["2.3", "3.1", "3.2", "4.2", "4.3", "4.4"] },
    { "id": 4, "tasks": ["4.5"] },
    { "id": 5, "tasks": ["5.2"] },
    { "id": 6, "tasks": ["6.1"] },
    { "id": 7, "tasks": ["6.2"] },
    { "id": 8, "tasks": ["7.1", "7.2", "8.1", "8.2", "10.1"] },
    { "id": 9, "tasks": ["7.3", "9.1", "9.2", "9.3", "9.4", "11.1", "11.2"] },
    { "id": 10, "tasks": ["7.4", "9.5", "11.3"] },
    { "id": 11, "tasks": ["7.5"] },
    { "id": 12, "tasks": ["9.6"] },
    { "id": 13, "tasks": ["11.4"] },
    { "id": 14, "tasks": ["12.1"] },
    { "id": 15, "tasks": ["12.2"] },
    { "id": 16, "tasks": ["13.1"] },
    { "id": 17, "tasks": ["13.2"] }
  ]
}
```
