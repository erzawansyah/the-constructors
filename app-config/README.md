# app-config

Runtime configuration for The Constructors. The app reads these files through the loader in `src/lib/config/`. Nothing in the running app reads `.kiro/`.

## Files

| File                          | Purpose                                                                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `psychometric-procedure.yaml` | The psychometric procedure: item pool size, language-review flag lists, content panel thresholds and rating options, structural screening (`/ega`) fields, simulation parameters, feedback tiers, loop bounds. |
| `model-config.yaml`           | Model settings per pipeline stage (vendor, model, temperature, token and time limits), the content panel judges, the embedding model, and prompt version strings.                                       |
| `copy-text.yaml`              | All user-facing text: consent, clinical-construct warnings, validity ladder labels, honesty statements, allowed result phrasing, the business disclaimer, and error message templates for the UI.       |
| `pipeline-runtime.yaml`       | Pipeline runtime settings: worker timing, stage attempt limits, per-creator run limits and the Run_Page status poll interval. Every value is an owner decision and `null` until set. |

## `null` means undecided

A value that is `null`, absent or `""` has not been decided by the owner. The files parse and validate with `null` values. Reading a `null` value throws `ConfigError` with `reason: "unset"`, and the message names the full dotted key and says "Owner decision required". The pipeline stops at that point and reports the key. The loader never supplies a default.

## `pipeline-runtime.yaml` keys

All values are owner decisions and `null` until the owner sets them. Reading a `null` key throws `ConfigError` and stops the run. Durations are in seconds. The `graph.*` keys are omitted because the pipeline does not use the Strands Graph.

| Key                                 | Allowed range type                                                       |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `worker.poll_interval_seconds`      | positive number                                                          |
| `worker.heartbeat_interval_seconds` | positive number; must be smaller than `worker.heartbeat_timeout_seconds` |
| `worker.heartbeat_timeout_seconds`  | positive number                                                          |
| `worker.shutdown_grace_seconds`     | positive number                                                          |
| `stages.max_attempts`               | positive integer                                                         |
| `stages.attempt_timeout_seconds`    | positive number                                                          |
| `stages.retry_backoff_seconds`      | positive number (seconds); wait before the next Stage_Attempt after a transient provider error (HTTP 429, 500, 502, 503, 504, 529); doubles on each further attempt; other errors retry at once |
| `runs.max_active_per_creator`       | positive integer                                                         |
| `runs.max_request_chars`            | positive integer                                                         |
| `runs.max_answer_chars`             | positive integer; longest free-text answer in characters, checked by `answer_interrupt` |
| `ui.poll_interval_seconds`          | positive number (seconds)                                                |

## Interviewer keys (interviewer-agent)

All start as `null` (or absent) and stop the run at the point they are read until the owner sets them.

| File                          | Key                                                | Allowed values                                                                                  |
| ----------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `psychometric-procedure.yaml` | `interview.completeness_criteria.<id>` (five ids)  | Non-empty text. The section is optional; an absent section or key reads as unset. The owner pastes it. |
| `pipeline-runtime.yaml`     | `runs.max_answer_chars`                           | Positive integer                                                                                |
| `copy-text.yaml`            | `interview.revise_request_question`               | Non-empty text                                                                                  |
| `copy-text.yaml`            | `pipeline_run.answer_refused_too_long`            | Non-empty text that contains `{limit}`                                                        |
| `copy-text.yaml`            | `pipeline_run.failed_interview_incomplete`        | Non-empty text                                                                                  |
| `copy-text.yaml`            | `clinical_warning.scientist.body`                 | Non-empty text that contains `{construct_name}`                                               |
| `copy-text.yaml`            | `clinical_warning.business.redirect_message`      | Non-empty text that contains `{construct_name}` and `{alternative_construct}`                |

## Literature agent keys (literature-agent)

Keys marked "starts null" stop the run at the point they are read until the owner sets them.

| File                          | Key                                                     | Allowed values                                                                                   |
| ----------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `psychometric-procedure.yaml` | `literature.max_theory_questions`                       | Positive integer; theory-choice questions asked of the Creator in one run. Owner pastes it.      |
| `psychometric-procedure.yaml` | `literature.criteria.measures_construct`                | Non-empty text; closed question. The section is optional; an absent key reads as unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `literature.criteria.business_key_decision`             | Non-empty text; closed question. Same rules as above.                                            |
| `pipeline-runtime.yaml`       | `stages.literature_attempt_timeout_seconds`             | Positive number (seconds); starts null; Stage_Attempt timeout of the literature stage only       |
| `psychometric-procedure.yaml` | `structural_screening.selection_order`                  | List of `i_cvi`, `kappa_star`, `stability`, `attribute_flags`; non-empty, no repeat; OD-SS-2. Owner pastes it (block below). Never sent to the R service. |
| `model-config.yaml`           | `embedding.max_batch_size`                              | Positive integer; texts per embedding request. Set to 100 by the owner.                          |
| `pipeline-runtime.yaml`       | `stages.structural_screening_attempt_timeout_seconds`   | Positive number (seconds); starts null (OD-SS-6); Stage_Attempt timeout of the structural screening stage only |
| `pipeline-runtime.yaml`       | `r_service.request_timeout_seconds`                     | Positive number (seconds); starts null (OD-SS-6); timeout of one R service request. The section is optional; an absent key reads as unset. |
| `pipeline-runtime.yaml`       | `literature_tools.<api>.timeout_seconds`                | Positive number (seconds); starts null; `<api>` is `openalex`, `crossref` or `semantic_scholar`  |
| `pipeline-runtime.yaml`       | `literature_tools.<api>.min_interval_seconds`           | Positive number (seconds); starts null; same three APIs                                          |
| `pipeline-runtime.yaml`       | `literature_tools.max_results_per_search`               | Positive integer; starts null; results requested per search call, within each API's page limit   |
| `copy-text.yaml`              | `literature.existing_scale_question`                    | Non-empty text that contains `{scale_list}`; starts null (owner wording)                         |
| `copy-text.yaml`              | `literature.license_status.unknown`                     | Non-empty text; starts null (owner wording)                                                      |
| `copy-text.yaml`              | `literature.doi_unverified_label`                       | Non-empty text; starts null (owner wording)                                                      |
| `copy-text.yaml`              | `pipeline_run.failed_literature_incomplete`             | Non-empty text; starts null (owner wording); shown when the research reaches `literature.max_iterations` |
| `copy-text.yaml`              | `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label` | Non-empty text; owner-approved (OD-L14, OD-L15) |
| `copy-text.yaml`              | `literature.scale_list_item_template`                   | Non-empty text that contains `{scale_name}`, `{citation}`, `{doi}`, `{doi_status}` and `{license_status}`; owner-approved (OD-L15) |

## Item pool and language review keys (item-pool)
Keys marked "starts null" or "starts unset" stop the run at the point they are read until the owner sets them.
| File | Key | Allowed values |
| ---- | --- | -------------- |
| `psychometric-procedure.yaml` | `item_generation.pool_rounding` | `ceil`, `floor` or `round`; starts unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `item_generation.response_format.min_option`, `.max_option` | Any number; starts unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `item_generation.response_format.options` | List of `{ value, label }` with a number `value` and a non-empty `label`; at least one entry; the labels are shown to respondents. Owner pastes it. |
| `psychometric-procedure.yaml` | `language_review.active_flags` | List of at least one non-empty flag name taken from `defect_flags` and `attribute_flags`; checked against the flag registry when the stage reads it. Owner pastes it. |
| `psychometric-procedure.yaml` | `language_review.uncertain_defect_rule` | `keep_flagged` or `drop`; starts unset. Owner pastes it. |
| `pipeline-runtime.yaml` | `stages.item_writer_attempt_timeout_seconds` | Positive number (seconds); starts null; Stage_Attempt timeout of the item writer stage only |
| `pipeline-runtime.yaml` | `stages.language_reviewer_attempt_timeout_seconds` | Positive number (seconds); starts null; Stage_Attempt timeout of the language reviewer stage only |
| `psychometric-procedure.yaml` | `content_panel.relevant_options` | Non-empty list of options taken from `relevance_options` that count as relevant; starts unset. Owner pastes it under `content_panel`. |
| `psychometric-procedure.yaml` | `content_panel.uncertain_rule` | `count_as_not_relevant` or `exclude_from_denominator`; starts unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `content_panel.distinctiveness_mode` | `off` or `record`; `gate` is rejected until the owner closes OD-CP-3; starts unset. `distinctiveness_options` is needed only for `record`. Owner pastes it. |
| `psychometric-procedure.yaml` | `content_panel.i_cvi_comparison`, `content_panel.kappa_star_comparison` | `gte` or `gt`; starts unset. Owner pastes them. |
| `pipeline-runtime.yaml` | `stages.content_panel_attempt_timeout_seconds` | Positive number (seconds); set by the owner; Stage_Attempt timeout of the content panel stage only |
| `copy-text.yaml` | `content_panel.relevance_question`, `content_panel.distinctiveness_question` | Non-empty text; set by the owner |
| `copy-text.yaml` | `catalog.search_label`, `search_placeholder`, `search_button`, `search_empty`, `citation_label`, `doi_label`, `license_label` | Non-empty text; starts null (owner wording) |
| `copy-text.yaml` | `catalog.license_status.open`, `.closed`, `.unknown` | Non-empty text; starts null (owner wording) |
| `copy-text.yaml` | `respondent.intro_template` | Non-empty text that contains `{scale_name}` and `{item_count}`; starts null (owner wording) |
| `pipeline-runtime.yaml` | `ui.catalog_search_max_chars` | Positive integer; starts null; longest catalog search term in characters |
| `pipeline-runtime.yaml` | `decisions.max_concurrent` | Positive integer; starts null; decision calls in flight at once in one Stage_Attempt |
| `copy-text.yaml` | `pool.coverage_question` | Non-empty text that contains `{dimension_name}`, `{active_count}` and `{minimum}`; starts null (owner wording) |
| `copy-text.yaml` | `pool.merge_question` | Non-empty text that contains `{dimension_name}`; starts null (owner wording) |
| `copy-text.yaml` | `pool.committee_rationale` | Non-empty text that contains `{dimension_name}`, `{active_count}`, `{minimum}` and `{choice}`; starts null (owner wording) |
| `copy-text.yaml` | `pipeline_run.failed_pool_too_large`, `pipeline_run.failed_language_flag_invalid` | Non-empty text; starts null (owner wording) |
| `copy-text.yaml` | `pool.option_rewrite`, `pool.option_merge`, `pool.option_drop`, `pool.option_continue` | Non-empty text; starts null (drafted chrome; the owner approves the draft) |
| `copy-text.yaml` | `language_flags.<name>` | Non-empty text, one key for each of the 22 names in `defect_flags` and `attribute_flags`; starts null (drafted chrome; the owner approves the draft) |
| `model-config.yaml` | `prompt_versions.item_writer_examples`, `item_writer_revision`, `language_trigger`, `language_flag_<key>` | Version string; set to the first version for the new prompt stages (20 `language_flag_<key>` entries) |
## Simulation keys (structural-and-rehearsal)

The simulation is a technical rehearsal of the analysis code path. It is not validation, and its data is never shown to respondents or used for norms.

| File | Key | Allowed values |
| ---- | --- | -------------- |
| `psychometric-procedure.yaml` | `simulation.enabled` | `true` or `false` (OD-SIM-1); absent reads as unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `simulation.persona_rounding` | `ceil`, `floor` or `round` (OD-SIM-2); absent reads as unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `simulation.band_cut_low`, `simulation.band_cut_high` | Any number, in SD units from `latent_trait_mean` (OD-SIM-3); when both are set, low must be less than high. Owner pastes them. |
| `psychometric-procedure.yaml` | `simulation.rehearsal_pass_rule` | `converged` or `converged_and_loadings_positive` (OD-SIM-5; the second also requires every loading above zero); absent reads as unset. Owner pastes it. |
| `psychometric-procedure.yaml` | `simulation.uncertain_handling` | `disabled` or `missing`; the stage rejects `missing`. |
| `pipeline-runtime.yaml` | `stages.simulation_attempt_timeout_seconds` | Positive number (seconds); OD-SIM-9; set to 2400 by the owner. Stage_Attempt timeout of the simulation stage only. |
| `copy-text.yaml` | `simulation.band_low`, `simulation.band_mid`, `simulation.band_high` | Non-empty text; owner-written. |

When `simulation.enabled` is `false` the stage is skipped: it reads only that key, then returns a skip output with no rehearsal, and writes no `sim_*` row. A CFA error reported by the R service is recorded as outcome `cfa_error` and not retried. Simulated data never counts as responses.

### Owner paste block for the simulation keys

In `psychometric-procedure.yaml`, uncomment these five lines under `simulation:` (they are already there, commented):

```yaml
  enabled: true # OD-SIM-1
  persona_rounding: ceil # OD-SIM-2; same rule as pool_rounding
  band_cut_low: -0.5 # OD-SIM-3; SD units from latent_trait_mean
  band_cut_high: 0.5 # OD-SIM-3
  rehearsal_pass_rule: converged # OD-SIM-5
```

## Report and review keys (report-and-review)

The owner approved the texts and numbers below at gates 6.1 and 6.2 (4 Dec 2026). Owner_Wording_Keys are texts the owner wrote. Drafted_Chrome_Keys were drafted by the agent and approved by the owner. A page or action that reads a null key stops with a ConfigError that names it. The reserve swap was cut by the owner, so the three reserve keys stay `null` and nothing reads them.

| File | Key | Allowed values |
| ---- | --- | -------------- |
| `copy-text.yaml` | `report.no_existing_scales`, `report.no_dropped_items`, `report.rehearsal_skipped`, `report.no_edits`, `report.empty_search_note` | Non-empty text (owner wording, set) |
| `copy-text.yaml` | `pipeline_run.failed_report_no_items` | Non-empty text (owner wording, set) |
| `copy-text.yaml` | `review.policy_confirm`, `review.tier_note` | Non-empty text (owner wording, set) |
| `copy-text.yaml` | `review.dimension_minimum_warning` | Non-empty text that contains `{dimension}`, `{count}` and `{minimum}` (owner wording, set) |
| `copy-text.yaml` | `report.heading`, `report.nav_*`, `report.section_*`, `report.label_ai_written`, `report.print_button`, `report.export_link`, `report.unavailable`, `report.back_to_run`, `report.not_computed`, `report.scale_note_label`, `report.followed_brief_label`, `report.framework_revised_note`, `report.table_*` (one per table column) | Non-empty text (drafted chrome, approved and set) |
| `copy-text.yaml` | `run_page.report_link` | Non-empty text (drafted chrome, approved and set). It replaced `run_page.succeeded_body`, which is removed. |
| `copy-text.yaml` | `review.heading`, `review.*_button` (except `review.add_reserve_button`), `review.delete_confirm`, `review.edited_label`, `review.added_label`, `review.rename_label`, `review.publish_heading`, `review.report_link`, `review.error_*` (except `review.error_reserve`) | Non-empty text (drafted chrome, approved and set) |
| `copy-text.yaml` | `review.reserve_heading`, `review.add_reserve_button`, `review.error_reserve` | Stay `null`: the reserve swap is cut and nothing reads them |
| `pipeline-runtime.yaml` | `ui.report_decimals` | Positive integer, set by the owner; decimals shown for metric numbers in the report (display only; the JSON export keeps full precision) |
| `pipeline-runtime.yaml` | `review.max_item_chars`, `review.max_name_chars` | Positive integers, set by the owner; longest edited item text and scale name, in Unicode code points |

## Committee keys (visual-committee)

`copy-text.yaml` holds `committee.members.<stage>.name` for the eight stages in Stage_Order. Each is a Drafted_Chrome_Key committed as `null`; the owner approves the text (OD-VIS-3). The run page reads them on the server, so a `null` name stops the run page with a `ConfigError` naming the key.

### Tier B keys (visual-committee)

Committed as `null` until the owner approves the text (OD-VIS-8): `run_page.step_progress_template` (placeholders `{n}`, `{total}`), `run_page.minutes_heading`, `run_page.cancelled_stage_template` (`{stage}`), `catalog.heading`, `measure.tagline`, `measure.role_desc_scientist`, `measure.role_desc_business`, `validity_ladder.heading`. `validity_ladder.max_rung_note` is an owner-written key. A component reads a key only after it is set; a `null` key makes the task that reads it skip its text.

## Site chrome keys (app-shell-design)

`copy-text.yaml` holds `site.brand`, `site.theme_toggle`, `site.footer_license` and `site.footer_source` (the header, theme toggle and footer on every page), plus `measure.eyebrow` and `measure.committee_note` (the home hero eyebrow and the committee note under the form). All six are required non-empty texts, approved by the owner on 4 Dec 2026. The root layout reads the `site.*` keys, so an empty value stops every page with a `ConfigError` naming the key.

## Final fixes keys (5 Dec 2026)

Approved by the owner on 5 Dec 2026, all required non-empty texts:

- `report.scale_page_link`: the report page link to the scale page (the scale page keeps `review.report_link` for its link to the report). Its comment carries no date, because comments after the item-pool section hold no numbers.
- `respondent.decline_catalog_link`: the catalog link shown after a respondent declines consent.
- `site.not_found_heading`, `site.not_found_link`: the app's not-found page and its link to the start page.

## UI polish keys (round two)

Required text, owner-approved: `catalog.citation_expand` (the "show full citation" disclosure on an external catalog card), `catalog.take_button` (the call to take a scale on a catalog card) and `run_page.steps_not_started_template` (placeholder `{n}`, the count of steps that have not started on the run screen).

## How the owner decides a value

1. Find the key. The `ConfigError` message names it, for example `content_panel.i_cvi_threshold` in `psychometric-procedure.yaml`.
2. Decide the value. The comment next to the key shows the allowed range and, where one exists, a literature reference value.
3. Edit the YAML and replace `null` with the value. `psychometric-procedure.yaml` is edited by hand; the agent is blocked from writing to it.
4. Record the decision in the journal (`notes/kiro-journal.md`): key, value, reason, date.
5. Run `npm test`. The schemas reject values outside the field's rule (for example a threshold outside 0 to 1, or a count that is not a positive integer).

## Current owner-decided values

| Key                                          | Value | Note                                         |
| -------------------------------------------- | ----- | -------------------------------------------- |
| `item_generation.target_items_per_dimension` | 5     | A reference length, not a quota (FR-ITEM-4)  |
| `content_panel.min_items_per_dimension`      | 3     | FR-ITEM-9                                    |
| `feedback_tiers.tier3_min`                   | 1000  | Respondents needed for the norms tier        |

Every other psychometric value starts as `null`.

## Literature reference values

Reference values appear only in YAML comments on the matching key. They are never field values and never defaults. They show the owner a starting point; the decision stays explicit.

Sources:

- Polit, D. F., & Beck, C. T. (2006). I-CVI, S-CVI/Ave, kappa\* (k\*), and the 4-point relevance scale.
- Almanasreh, E., Moles, R., & Chen, T. F. (2019). Content validity methods review.
- Colquitt, J. A., et al. (2019). Definitional correspondence (c) and definitional distinctiveness (d). The exact formulas are pending owner verification, so `definitional_correspondence_threshold` and `distinctiveness_threshold` accept any finite number until then.

## Reading a value in code

```ts
import { get, ConfigError } from "@/lib/config";

try {
  const iCvi = get("procedure", "content_panel.i_cvi_threshold"); // number
  // ... screen items with iCvi
} catch (e) {
  if (e instanceof ConfigError && e.reason === "unset") {
    // Stop the pipeline and report e.key to the owner.
    console.error(`Owner decision required: ${e.key}`);
  }
  throw e;
}
```

`get` has no default-value parameter. Use `isSet` only to decide whether to ask the owner or skip an optional feature, never to substitute a value.

## Config directory: `APP_CONFIG_DIR`

The loader picks the directory in this order:

1. The explicit `configDir` option, for example `get("procedure", key, { configDir })`.
2. The `APP_CONFIG_DIR` environment variable, when it is not empty.
3. `./app-config`, resolved against `process.cwd()`.

A relative path is resolved against `process.cwd()`. Results are cached per directory; tests call `clearConfigCache()` to force a new read.

### Fast test profile (`npm run config:fast`)

`npm run config:fast` copies this folder to a new folder under the OS temp directory, applies the owner-approved TEST ONLY overrides (smaller pool, one revision round, two judges, fewer literature iterations, bootstrap iterations and personas), checks the copy with the loader and prints the folder path. Each changed line carries a `TEST ONLY fast profile` comment. It never writes to `app-config/`. The overrides are listed in `scripts/make-fast-config.ts`.

Start the worker with the printed PowerShell line, for example `$env:APP_CONFIG_DIR = '<printed folder>'; npm run worker`. Runs made this way are TEST ONLY and must not be shown as real results. Their reports cite the config hash of the temp copy, not of `app-config/`.

## `/ega` config builder

`buildEgaConfig()` reads the `structural_screening` section and returns the `config` object for the R service `/ega` request (`r-service/CONTRACT.md`).

- The fields come from the exported constant `EGA_CONTRACT_FIELDS`. A test compares it to the contract.
- If any contract field is `null`, the builder throws `ConfigError` naming the first such key, for example `structural_screening.wto_threshold`. No partial object is returned, so a `null` never reaches the R service.
- `uva_method` must be `mbr` (any letter case). Any other value throws `ConfigError` with key `structural_screening.uva_method`, because the R service accepts only `mbr`.
- Extra keys added to `structural_screening` are never sent to the R service. `selection_order` is one such key.

### Owner paste block for `selection_order` (OD-SS-2)

Only the owner edits `psychometric-procedure.yaml`. Paste this at the end of the `structural_screening` section, indented two spaces, and reorder the list if you decide another order. Each name appears once; the four names are `i_cvi`, `kappa_star`, `stability`, `attribute_flags`.

```yaml
  selection_order: # OD-SS-2
    - i_cvi
    - kappa_star
    - stability
    - attribute_flags
```
- The builder does not read `R_SERVICE_URL`.

### Structural screening and embeddings
- `embedding.provider`, `embedding.model`, `embedding.dimensions` and `embedding.max_batch_size` in `model-config.yaml` choose the embedding model. Only `src/lib/embeddings/providers.ts` maps a provider key to an SDK class (see `.kiro/steering/tech.md`).
- `structural_screening.selection_order` and `stages.structural_screening_attempt_timeout_seconds` are described in the keys table above.

## Other accessors

- `getConfigHash(file)` and `getConfigHashes()` return a SHA-256 of each file's text with line endings converted to LF. Reports cite these hashes as the config version. `.gitattributes` keeps `app-config/**` at LF.
- `getJudges()` returns the content panel judges from `model-config.yaml`. It throws `ConfigError` naming the first `null` judge field, and throws if the judges come from fewer than two distinct vendors (FR-PANEL-3).
- `getPromptVersion(stage)` returns the prompt version string for a stage and throws `ConfigError` with key `prompt_versions.<stage>` for an unknown stage.
