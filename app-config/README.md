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
| `pipeline-runtime.yaml`       | `literature_tools.<api>.timeout_seconds`                | Positive number (seconds); starts null; `<api>` is `openalex`, `crossref` or `semantic_scholar`  |
| `pipeline-runtime.yaml`       | `literature_tools.<api>.min_interval_seconds`           | Positive number (seconds); starts null; same three APIs                                          |
| `pipeline-runtime.yaml`       | `literature_tools.max_results_per_search`               | Positive integer; starts null; results requested per search call, within each API's page limit   |
| `copy-text.yaml`              | `literature.existing_scale_question`                    | Non-empty text that contains `{scale_list}`; starts null (owner wording)                         |
| `copy-text.yaml`              | `literature.license_status.unknown`                     | Non-empty text; starts null (owner wording)                                                      |
| `copy-text.yaml`              | `literature.doi_unverified_label`                       | Non-empty text; starts null (owner wording)                                                      |
| `copy-text.yaml`              | `pipeline_run.failed_literature_incomplete`             | Non-empty text; starts null (owner wording); shown when the research reaches `literature.max_iterations` |
| `copy-text.yaml`              | `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label` | Non-empty text; owner-approved (OD-L14, OD-L15) |
| `copy-text.yaml`              | `literature.scale_list_item_template`                   | Non-empty text that contains `{scale_name}`, `{citation}`, `{doi}`, `{doi_status}` and `{license_status}`; owner-approved (OD-L15) |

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

## `/ega` config builder

`buildEgaConfig()` reads the `structural_screening` section and returns the `config` object for the R service `/ega` request (`r-service/CONTRACT.md`).

- The fields come from the exported constant `EGA_CONTRACT_FIELDS`. A test compares it to the contract.
- If any contract field is `null`, the builder throws `ConfigError` naming the first such key, for example `structural_screening.wto_threshold`. No partial object is returned, so a `null` never reaches the R service.
- `uva_method` must be `mbr` (any letter case). Any other value throws `ConfigError` with key `structural_screening.uva_method`, because the R service accepts only `mbr`.
- Extra keys added to `structural_screening` are never sent to the R service.
- The builder does not read `R_SERVICE_URL`.

## Other accessors

- `getConfigHash(file)` and `getConfigHashes()` return a SHA-256 of each file's text with line endings converted to LF. Reports cite these hashes as the config version. `.gitattributes` keeps `app-config/**` at LF.
- `getJudges()` returns the content panel judges from `model-config.yaml`. It throws `ConfigError` naming the first `null` judge field, and throws if the judges come from fewer than two distinct vendors (FR-PANEL-3).
- `getPromptVersion(stage)` returns the prompt version string for a stage and throws `ConfigError` with key `prompt_versions.<stage>` for an unknown stage.
