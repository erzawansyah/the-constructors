# Requirements Document

## Introduction

This feature creates the runtime configuration layer of The Constructors: a minimal Next.js and TypeScript scaffold, the `app-config/` YAML files, a lazy, schema-validated loader in `src/lib/config/`, a builder for the `/ega` request `config` object, tests, and a README.

The owner decides every psychometric value. Undecided values are `null`, and reading a `null` value is an error that names the key. Exactly three numbers are owner-decided: `item_generation.target_items_per_dimension = 5` (a reference, not a quota), `content_panel.min_items_per_dimension = 3` (PRD FR-ITEM-9), and the norms tier at 1000 respondents (`feedback_tiers.tier3_min`). Literature reference values appear in YAML comments only. The statements in this document follow PRD sections 7, 9, 10 and 14, and the steering files `core-rules`, `psychometrics-item-writing`, `psychometrics-screening`, `user-facing-copy`, `strands-agents`, and the statistics contract `r-service/CONTRACT.md`. The superseded draft `.kiro/specs/03-config-structure.md` is a reference for field names only.

## Glossary

- **Config_Loader**: The module in `src/lib/config/` that reads, parses and validates the YAML files.
- **Config_Error**: The error class `ConfigError` thrown by Config_Loader and Ega_Config_Builder. Its message contains the dotted key path.
- **Procedure_Config**: The file `app-config/psychometric-procedure.yaml`.
- **Model_Config**: The file `app-config/model-config.yaml`.
- **Copy_Config**: The file `app-config/copy-text.yaml`.
- **Config_Files**: Procedure_Config, Model_Config and Copy_Config together.
- **Ega_Config_Builder**: The function that builds the `config` object of the `/ega` request from Procedure_Config.
- **Ega_Contract_Fields**: The eight fields `wto_threshold`, `stability_threshold`, `boot_iterations`, `network_method`, `community_algorithm`, `random_seed`, `uva_method` and `bootstrap_type`, as defined in `r-service/CONTRACT.md`.
- **Psychometric_Field**: Any field in Procedure_Config that holds a threshold, loop bound, multiplier, count, latent-trait parameter, method name or other procedure parameter.
- **Null_Value**: A YAML value that is `null`, absent, or empty, meaning the owner has not decided it.
- **Owner_Decided_Value**: One of the three values the owner has set: `item_generation.target_items_per_dimension = 5`, `content_panel.min_items_per_dimension = 3` and `feedback_tiers.tier3_min = 1000`.
- **Initial_Content**: The content of a Config_File as created by this feature, before any owner edit.
- **Owner_Edit**: A later change by the owner to a Config_File, such as replacing a Null_Value with a decided value or naming a vendor and model.
- **Scaffold**: The Next.js project files at the repository root (`package.json`, `tsconfig.json`, `next.config`, `src/app/`).
- **Config_Dir**: The directory the Config_Loader reads Config_Files from.
- **Test_Suite**: The vitest and fast-check tests for this feature.
- **README**: The file `app-config/README.md`.

## Requirements

### Requirement 1: Next.js scaffold

**User Story:** As a developer, I want a minimal TypeScript Next.js project at the repository root, so that the config loader and later specs have a runnable base.

#### Acceptance Criteria

1. WHEN no `package.json` exists at the repository root, THE Scaffold SHALL be created with Next.js using the App Router under `src/app/`.
2. THE Scaffold SHALL set `"strict": true` in `tsconfig.json`.
3. THE Scaffold SHALL contain only the default page and layout as UI.
4. THE Scaffold SHALL declare `vitest` and `fast-check` as `devDependencies`.
5. THE Scaffold SHALL declare `zod` and a YAML parsing library as `dependencies`.
6. THE Scaffold SHALL provide an npm script `test` that runs vitest in single-run mode.
7. IF a `package.json` already exists at the repository root, THEN THE Scaffold SHALL keep the existing file and add only the missing dependencies and scripts.
8. THE Scaffold SHALL keep `.kiro/` and `notes/` out of the application source tree and SHALL leave `.gitignore` entries for `notes/` unchanged.

### Requirement 2: Config directory and file set

**User Story:** As the owner, I want the runtime configuration in one directory with one file per concern, so that I can find and decide each value.

#### Acceptance Criteria

1. THE System SHALL provide the files `app-config/psychometric-procedure.yaml`, `app-config/model-config.yaml`, `app-config/copy-text.yaml` and `app-config/README.md`.
2. THE Config_Files SHALL contain no secrets, API keys or credentials.
3. THE `.kiro/` directory SHALL contain no copy of Config_Files values.
4. WHEN an Owner_Edit replaces a Null_Value with a value that passes schema validation, THE Config_Files SHALL remain conformant to this document; criteria that describe Initial_Content apply only to the files as created by this feature, and such Owner_Edits are expected and are not a defect.

### Requirement 3: Null policy for the psychometric procedure file

**User Story:** As the owner, I want every undecided psychometric value to be `null`, so that the system stops and asks me instead of guessing.

#### Acceptance Criteria

1. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, every Psychometric_Field to `null`, except the three Owner_Decided_Values (`item_generation.target_items_per_dimension`, `content_panel.min_items_per_dimension` and `feedback_tiers.tier3_min`).
2. THE Procedure_Config SHALL contain the key `item_generation.target_items_per_dimension` with a comment stating it is a reference and not a quota.
3. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, the Owner_Decided_Value `item_generation.target_items_per_dimension` to `5`.
4. THE Procedure_Config SHALL contain the key `feedback_tiers.tier3_min` as the norms tier minimum respondent count.
5. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, the Owner_Decided_Value `feedback_tiers.tier3_min` to `1000`.
6. THE Procedure_Config SHALL contain the keys `feedback_tiers.tier2_min`, `item_generation.pool_multiplier`, `item_generation.max_pool_size` and `simulation.persona_multiplier`.
7. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, `feedback_tiers.tier2_min`, `item_generation.pool_multiplier`, `item_generation.max_pool_size` and `simulation.persona_multiplier` to `null`.
8. THE Procedure_Config SHALL contain the key `content_panel.min_items_per_dimension` with a comment citing PRD FR-ITEM-9 as the owner decision.
9. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, the Owner_Decided_Value `content_panel.min_items_per_dimension` to `3`.
10. THE Procedure_Config SHALL contain the panel threshold keys `i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `definitional_correspondence_threshold` and `distinctiveness_threshold`.
11. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, every panel threshold listed in criterion 10 to `null`.
12. THE Procedure_Config SHALL contain the loop bound keys `content_panel.max_revision_rounds`, `rewrite.max_rounds_business`, `rewrite.max_rounds_scientist`, `interview.max_iterations` and `literature.max_iterations`.
13. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, every loop bound listed in criterion 12 to `null`.
14. THE Procedure_Config SHALL contain the key `literature.min_citations_per_decision`.
15. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, `literature.min_citations_per_decision` to `null`.
16. THE Procedure_Config SHALL contain the literature reference values (I-CVI ≥ .78, S-CVI/Ave ≥ .90, k\* > .74, c > .88, d > .35) inside YAML comments on the corresponding panel threshold keys.
17. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL hold, in its Initial_Content, none of the literature reference values from criterion 16 as a field value.
18. THE Procedure_Config SHALL contain no field named `cfa_reference_fit` and no numeric fit cut-offs (CFI, TLI, RMSEA, SRMR).
19. THE Procedure_Config SHALL contain the language review defect flag list and attribute flag list from PRD FR-LANG-2 as list values.
20. THE Procedure_Config SHALL contain the panel rating option list keys `content_panel.relevance_options` and `content_panel.distinctiveness_options`.
21. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, `content_panel.relevance_options` and `content_panel.distinctiveness_options` to `null`, since PRD FR-PANEL-4 defines no option lists and both lists are owner decisions.
22. THE Procedure_Config SHALL contain a YAML comment on `content_panel.relevance_options` citing the 4-point relevance scale used for I-CVI (Polit & Beck 2006) as the reference format.
23. THE Procedure_Config SHALL contain a YAML comment on `content_panel.distinctiveness_options` citing the Colquitt et al. (2019) rating format for c and d as the reference format, pending owner verification.
24. THE Procedure_Config SHALL document in a comment on `content_panel` that an `Uncertain` rating is recorded as `Uncertain` and is never coerced to another option.
25. THE Procedure_Config SHALL contain the interview checklist item names (`construct_definition`, `target_population`, `intended_dimensions`, `response_format`, `context_of_use`), marked in a YAML comment as provisional and to be finalized in the interviewer-agent spec.
26. WHEN an Owner_Edit replaces a value of a Psychometric_Field in Procedure_Config with a value that passes schema validation, THE Procedure_Config SHALL remain conformant to this requirement, since criteria 1, 3, 5, 7, 9, 11, 13, 15, 17 and 21 describe Initial_Content only and such Owner_Edits are expected and are not a defect.

### Requirement 4: Structural screening fields

**User Story:** As a developer, I want the structural screening section to hold every `/ega` config field, so that the R contract has a single source in YAML.

#### Acceptance Criteria

1. THE Procedure_Config SHALL have a `structural_screening` section with exactly the eight Ega_Contract_Fields as keys.
2. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, each of the eight Ega_Contract_Fields in `structural_screening` to `null`.
3. WHERE additional `structural_screening` fields not part of the Ega_Contract_Fields are added, THE Procedure_Config SHALL document that the Ega_Config_Builder does not send them to the R service.
4. THE Procedure_Config SHALL document in a comment that `uva_method` accepts only `mbr` in the R service.
5. WHEN an Owner_Edit replaces a `null` field in `structural_screening` with a value that passes schema validation, THE Procedure_Config SHALL remain conformant to this requirement, since criterion 2 describes Initial_Content only and such Owner_Edits are expected and are not a defect.

### Requirement 5: Simulation section

**User Story:** As the owner, I want simulation personas to be sampled from configured latent-trait parameters, so that ground truth is known as PRD FR-SIM-2 requires.

#### Acceptance Criteria

1. THE Procedure_Config SHALL contain a `simulation` section with the latent-trait parameter keys `latent_trait_distribution`, `latent_trait_mean`, `latent_trait_sd`, `latent_factor_correlation` and `sampling_seed`.
2. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, each latent-trait parameter key listed in criterion 1 to `null`.
3. THE Procedure_Config SHALL contain no persona demographics field (name, occupation, age range, gender) and no `sampling_strategy` field.
4. THE Procedure_Config SHALL contain the key `simulation.uncertain_handling` with a comment that the allowed choices are `disabled` and `missing` (PRD FR-SIM-3).
5. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, `simulation.uncertain_handling` to `null`.
6. THE Procedure_Config SHALL contain the key `simulation.persona_multiplier`.
7. WHEN this feature creates the Procedure_Config, THE Procedure_Config SHALL set, in its Initial_Content, `simulation.persona_multiplier` to `null`.
8. THE Procedure_Config SHALL contain a comment on `simulation` stating "technical rehearsal (smoke test) — not validation".
9. WHEN an Owner_Edit replaces a `null` field in `simulation` with a value that passes schema validation, THE Procedure_Config SHALL remain conformant to this requirement, since criteria 2, 5 and 7 describe Initial_Content only and such Owner_Edits are expected and are not a defect.

### Requirement 6: Model configuration file

**User Story:** As the owner, I want per-stage model settings that name no vendor or model until I decide, so that the provider choice stays open (PRD §14 #1).

#### Acceptance Criteria

1. THE Model_Config SHALL define sections for the stages `interviewer`, `literature`, `item_writer`, `language_reviewer`, `content_panel`, `persona_simulator` and `reporter`, plus an `embedding` section.
2. THE Model_Config SHALL contain, in each stage section other than `content_panel`, the keys `vendor`, `model`, `temperature`, `max_tokens` and `timeout_seconds`.
3. WHEN this feature creates the Model_Config, THE Model_Config SHALL set, in its Initial_Content, every `vendor` and `model` field to `null`.
4. WHEN this feature creates the Model_Config, THE Model_Config SHALL set, in its Initial_Content, every `temperature`, `max_tokens` and `timeout_seconds` field to `null`.
5. THE Model_Config SHALL contain, in the `embedding` section, the keys `provider`, `model` and `dimensions`.
6. WHEN this feature creates the Model_Config, THE Model_Config SHALL set, in its Initial_Content, the embedding `provider`, `model` and `dimensions` fields to `null`.
7. THE Model_Config SHALL contain no example model names or vendor names in YAML comments or in example entries; this criterion does not restrict `vendor`, `model` or `provider` values, which contain real vendor and model names once the owner chooses providers.
8. THE Model_Config SHALL define `content_panel.judges` as a list of judge entries, each with the keys `id`, `vendor`, `model` and `temperature`.
9. WHEN this feature creates the Model_Config, THE Model_Config SHALL set, in its Initial_Content, the `vendor`, `model` and `temperature` of every judge entry to `null`.
10. THE Model_Config SHALL define prompt version identifiers for each stage as strings, since they are not psychometric values.
11. IF a judge `vendor`, `model` or `temperature` field is a Null_Value when `Config_Loader.getJudges` is called, THEN THE Config_Loader SHALL throw Config_Error naming the judge field that is `null`.
12. IF fewer than two distinct non-null vendors are configured among judges, THEN THE Config_Loader SHALL throw Config_Error naming `stages.content_panel.judges` and citing FR-PANEL-3.
13. WHEN an Owner_Edit replaces a `null` field in Model_Config with a value that passes schema validation, THE Model_Config SHALL remain conformant to this requirement, since criteria 3, 4, 6 and 9 describe Initial_Content only and such Owner_Edits are expected and are not a defect.

### Requirement 7: Copy text file

**User Story:** As the owner, I want user-facing text in one file with open-question texts left empty, so that no consent or clinical wording is invented.

#### Acceptance Criteria

1. THE Copy_Config SHALL contain the keys `informed_consent.body`, `clinical_warning.scientist.body` and `clinical_warning.business.redirect_message`, each with a comment referencing PRD §14 #6 as an open question.
2. WHEN this feature creates the Copy_Config, THE Copy_Config SHALL set, in its Initial_Content, `informed_consent.body`, `clinical_warning.scientist.body` and `clinical_warning.business.redirect_message` to `null`.
3. THE Copy_Config SHALL contain the button labels and placeholders (`{data_policy}`, `{construct_name}`, `{alternative_construct}`) for consent and clinical warnings.
4. THE Copy_Config SHALL contain the validity ladder labels "Passed LLM content screening", "Passed structural semantic screening" and "Passed technical rehearsal (smoke test)", plus labels for human data and norms.
5. THE Copy_Config SHALL contain the allowed result phrasing from `user-facing-copy` and a business disclaimer stating the output is a draft for review by a qualified professional.
6. THE Copy_Config SHALL contain the label "technical rehearsal (smoke test) — not validation".
7. THE Copy_Config SHALL contain the statement that LLM judges were used for relevance and distinctiveness screening and are not independent human experts.
8. THE Copy_Config SHALL contain the statement that structural screening is not equivalent to factor analysis of human responses.
9. THE Copy_Config SHALL NOT use the phrases "content validity" or "expert panel validation" to describe LLM content screening, SHALL NOT use "validation", "pilot study" or "preliminary evidence" to describe simulation, and SHALL NOT use "factor structure" to describe structural screening.
10. THE Copy_Config SHALL contain no diagnostic language such as "high risk", "low risk", "you have" followed by a condition, or condition names.
11. THE Copy_Config SHALL define error message templates for null configuration values and invalid configuration values using the placeholders `{key}` and `{reason}`.
12. WHEN an Owner_Edit replaces a `null` body or message in Copy_Config with owner-approved text that passes schema validation, THE Copy_Config SHALL remain conformant to this requirement, since criterion 2 describes Initial_Content only and such Owner_Edits are expected and are not a defect.

### Requirement 8: Schema validation

**User Story:** As a developer, I want each config file validated by a zod schema, so that wrong types are rejected before any agent uses them.

#### Acceptance Criteria

1. THE Config_Loader SHALL define one zod schema per Config_File, and the source SHALL contain no `any` type.
2. THE Config_Loader SHALL derive TypeScript types from the zod schemas.
3. WHEN a Config_File value has a type different from its schema (for example a string where a number is expected), THE Config_Loader SHALL throw Config_Error naming the key path and the expected type.
4. WHEN a Config_File contains a key not defined in its schema, THE Config_Loader SHALL throw Config_Error naming the unknown key.
5. THE schemas SHALL accept `null` for every Psychometric_Field and for every model, vendor and generation parameter field.
6. IF a Config_File does not exist or contains invalid YAML syntax, THEN THE Config_Loader SHALL throw Config_Error naming the file path.
7. WHEN a count, iteration or round field (including `structural_screening.boot_iterations`) holds a number that is not a positive integer, THE Config_Loader SHALL throw Config_Error naming the key.
8. WHEN a multiplier field (`item_generation.pool_multiplier`, `simulation.persona_multiplier`) holds a number that is not greater than 0, THE Config_Loader SHALL throw Config_Error naming the key.
9. WHEN a seed field (`structural_screening.random_seed`, `simulation.sampling_seed`) holds a number that is not an integer greater than or equal to 0, THE Config_Loader SHALL throw Config_Error naming the key.
10. WHEN `i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `structural_screening.wto_threshold` or `structural_screening.stability_threshold` holds a number outside the closed interval 0 to 1, THE Config_Loader SHALL throw Config_Error naming the key.
11. THE Config_Loader SHALL accept any number for `definitional_correspondence_threshold` and `distinctiveness_threshold` until the owner verifies the Colquitt et al. (2019) formulas for c and d.

### Requirement 9: Lazy loading

**User Story:** As a developer, I want no file reads at import time, so that tests and builds work without config files present.

#### Acceptance Criteria

1. WHEN a module in `src/lib/config/` is imported, THE Config_Loader SHALL NOT read any file and SHALL NOT parse YAML.
2. WHEN a config accessor is called for the first time, THE Config_Loader SHALL read and validate the corresponding Config_File.
3. WHEN a config accessor is called again with an unchanged Config_Dir, THE Config_Loader SHALL reuse the validated result without reading the file again.
4. THE Config_Loader SHALL export a function that clears the cache, for use by tests.
5. THE Config_Loader SHALL NOT export singleton instances constructed at import time.

### Requirement 10: Reading values and ConfigError

**User Story:** As a developer, I want `get()` to fail with the key name when a value is unset, so that the pipeline stops and the owner knows what to decide.

#### Acceptance Criteria

1. WHEN `get` is called with a key path whose value is a Null_Value, THE Config_Loader SHALL throw Config_Error whose message contains the full dotted key path and the text "Owner decision required".
2. WHEN `get` is called with a key path that does not exist, THE Config_Loader SHALL throw Config_Error whose message contains the full dotted key path.
3. WHEN `get` is called with a key path whose value is set, THE Config_Loader SHALL return that value with the type given by the schema.
4. THE Config_Error class SHALL expose the key path as a `key` property.
5. THE Config_Loader SHALL provide no default value parameter for Psychometric_Field access.
6. THE Config_Loader SHALL provide an `isSet` function that returns `false` for a Null_Value and `true` otherwise, without throwing.
7. THE Config_Loader SHALL treat the value `0` and the empty list as set values, and SHALL treat `null`, absent and empty-string values as Null_Value.

### Requirement 11: /ega config builder

**User Story:** As a developer, I want the `/ega` config built from the YAML, so that the YAML and the R contract cannot drift.

#### Acceptance Criteria

1. WHEN all Ega_Contract_Fields in `structural_screening` are set, THE Ega_Config_Builder SHALL return an object with exactly the eight keys of the Ega_Contract_Fields and no other keys.
2. THE Ega_Config_Builder SHALL return each field with the value read from Procedure_Config unchanged.
3. IF any Ega_Contract_Field is a Null_Value, THEN THE Ega_Config_Builder SHALL throw Config_Error naming the first such key path, and SHALL NOT return a partial object.
4. IF `uva_method` is set to a value other than `mbr` (case-insensitive), THEN THE Ega_Config_Builder SHALL throw Config_Error naming `structural_screening.uva_method`.
5. THE Ega_Config_Builder SHALL read the field list from a single exported constant, and the Test_Suite SHALL compare that constant to the field names in `r-service/CONTRACT.md`.
6. THE Ega_Config_Builder SHALL NOT read the R service URL.

### Requirement 12: Path and environment configurability

**User Story:** As an operator, I want the config directory to be overridable, so that tests and deployments can point elsewhere.

#### Acceptance Criteria

1. WHERE the environment variable `APP_CONFIG_DIR` is set, THE Config_Loader SHALL read Config_Files from that directory.
2. WHERE `APP_CONFIG_DIR` is not set, THE Config_Loader SHALL read Config_Files from `app-config/` relative to the project root.
3. THE Config_Loader SHALL accept an explicit directory argument that takes precedence over `APP_CONFIG_DIR`.
4. THE Config_Loader SHALL resolve the project root from `process.cwd()` and SHALL NOT hardcode an absolute path.
5. THE System SHALL provide an `.env.example` listing `APP_CONFIG_DIR` and `R_SERVICE_URL` with no secret values.

### Requirement 13: Traceability support

**User Story:** As the owner, I want the config version identifiable, so that reports can cite the thresholds used (PRD FR-REP-1, NFR-1).

#### Acceptance Criteria

1. THE Config_Loader SHALL provide a function returning a SHA-256 hash of the content of each Config_File after converting every CRLF line ending to LF.
2. WHEN a Config_File content changes, THE Config_Loader SHALL return a different hash for that file.
3. THE System SHALL provide a `.gitattributes` file at the repository root containing the line `app-config/** text eol=lf`.
4. THE Config_Loader SHALL provide a `getPromptVersion` function that returns the configured prompt version string for a stage, and SHALL throw Config_Error naming the key for an unknown stage.

### Requirement 14: Tests

**User Story:** As a developer, I want automated tests of the loader, so that the null policy and the R contract are enforced.

#### Acceptance Criteria

1. THE Test_Suite SHALL run with `npm test` in single-run mode and SHALL pass.
2. THE Test_Suite SHALL verify that `get` on a Null_Value throws Config_Error whose message contains the key.
3. THE Test_Suite SHALL verify that `get` on a missing key throws Config_Error whose message contains the key.
4. THE Test_Suite SHALL verify that the schemas reject wrong types, unknown keys, non-positive-integer counts, iterations and rounds, non-positive multipliers, negative or non-integer seeds, and the 0-to-1 bounded thresholds listed in Requirement 8 outside that interval.
5. THE Test_Suite SHALL verify with fast-check, using generated fixture YAML in temporary directories, that FOR ALL key paths whose value is `null`, `get` throws Config_Error containing that key path.
6. THE Test_Suite SHALL verify with fast-check that, FOR ALL valid values of the Ega_Contract_Fields, the Ega_Config_Builder output has exactly eight keys equal to the Ega_Contract_Fields.
7. THE Test_Suite SHALL verify with fast-check that, FOR ALL choices of one Ega_Contract_Field set to `null`, the Ega_Config_Builder throws Config_Error naming that field.
8. THE Test_Suite SHALL verify with fast-check that serializing a validated config to YAML and loading it again yields an equivalent object (round-trip property).
9. THE Test_Suite SHALL verify that importing the config module reads no file, by spying on the file system read functions.
10. THE Test_Suite SHALL verify that the committed Config_Files parse and pass schema validation, and SHALL limit committed-file assertions to the permanent structural invariants that remain true after Owner_Edits: the `structural_screening` keys equal the eight Ega_Contract_Fields (Requirement 4.1); the Procedure_Config keys required by Requirements 3.2, 3.4, 3.6, 3.8, 3.10, 3.12 and 3.14 exist; `content_panel.relevance_options` and `content_panel.distinctiveness_options` exist with their reference-format comments (Requirements 3.20, 3.22, 3.23); the `simulation` latent-trait keys, `uncertain_handling` and `persona_multiplier` exist (Requirements 5.1, 5.4, 5.6); every Model_Config stage section other than `content_panel` has the generation keys, the `embedding` section has its keys, and every judge entry has `id`, `vendor`, `model` and `temperature` keys (Requirements 6.2, 6.5, 6.8); the Copy_Config consent and clinical body keys exist (Requirement 7.1); the language review defect and attribute flag lists match the PRD FR-LANG-2 split and are disjoint; no `cfa_reference_fit` field and no CFI, TLI, RMSEA or SRMR cut-offs exist; no persona demographics field and no `sampling_strategy` field exist; and no secret-like patterns appear. THE Test_Suite SHALL NOT assert any Initial_Content value on the committed Config_Files.
11. THE Test_Suite SHALL verify that the committed Copy_Config contains none of the forbidden phrases and none of the diagnostic language listed in Requirement 7.
12. THE Test_Suite SHALL use temporary directories with fixture YAML for loader tests and SHALL NOT modify the committed Config_Files.
13. THE Test_Suite SHALL verify that a Config_File with CRLF line endings and the same Config_File with LF line endings produce the same hash.

### Requirement 15: README

**User Story:** As the owner, I want a README explaining the config and the decision process, so that I know how to fill in each null value.

#### Acceptance Criteria

1. THE README SHALL describe the purpose of each of the three Config_Files.
2. THE README SHALL describe the owner decision process: find the `null` key, decide the value, edit the YAML, record the decision in the journal, and re-run `npm test`.
3. THE README SHALL list the keys that are currently Owner_Decided_Values: `item_generation.target_items_per_dimension` (5), `content_panel.min_items_per_dimension` (3) and `feedback_tiers.tier3_min` (1000).
4. THE README SHALL state that reading a `null` value throws Config_Error and stops the pipeline.
5. THE README SHALL state that literature reference values appear in YAML comments only and are never defaults.
6. THE README SHALL cite the literature sources for the reference values (Polit & Beck 2006; Almanasreh et al. 2019; Colquitt et al. 2019 for c/d, pending owner verification of the formulas).
7. THE README SHALL show a short TypeScript example of an agent reading a value and handling Config_Error.
8. THE README SHALL document `APP_CONFIG_DIR` and the `/ega` config builder.
