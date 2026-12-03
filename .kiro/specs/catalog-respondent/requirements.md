# Requirements Document

## Introduction

The catalog-respondent spec closes the gaps that ui-shell left between the PRD and the running app (PRD 7.11 FR-CAT and 7.12 FR-RESP), and adds one small security change to the R service (`r-service-auth`, the code part of the deploy plan). It is small on purpose: ui-shell already built the landing catalog, the `/s/[token]` respondent flow, the tiered result page, the share link and the dashboard.

The spec builds five things:

1. An owner-run **catalog seed loader** (`npm run catalog:seed`) that puts published scales with an open license into the database (FR-CAT-2). The loader writes no content. Every item, citation, DOI and license note is typed by the owner from the original source.
2. A **search box** on the landing catalog. The RPC already supports it.
3. A **citation line** on the card of an external scale (citation, DOI link, license status).
4. A short **scale intro** (scale name and item count) on the consent screen.
5. **Token auth for the R service** as a second layer behind the loopback bind.

It also names one owner value that blocks the respondent result: `feedback_tiers.tier2_min`.

The requirements build on code that exists today and reuse its names:

- `public.catalog_list(search_term text default null)` (`supabase/migrations/20261130031605_rpc_functions.sql`). It returns `id`, `name`, `construct_name`, `source_type`, `citation`, `doi`, `license_status`, `verification_note`, `dimensions`, `validity_tier`, `response_count`, `search_rank`, `catalog_link_token` for scales with `status = 'published'` and `data_policy = 'research'`. The search term goes through `plainto_tsquery('english', ...)` against `search_vector` (`name || ' ' || construct_name`).
- `public.scales` and its triggers (`20261130030811_create_core_schema.sql`, `20261130031306_trigger_functions.sql`): `scales_external_items_need_open_license`, `scales_external_policy_research`, `scales_external_nullity`, `create_catalog_link` (AFTER INSERT OR UPDATE, creates the one catalog link for a published research scale with items and, if external, an open license), `enforce_scale_lifecycle` (status rules compare `old.status`; item and dimension locks apply to `current_user = 'authenticated'` only), `validate_and_normalize_scale_insert` (item and dimension shape, `reverse_keyed` allowed on external scales).
- `20261203100000_external_scale_doi.sql`: `scales_external_doi_normalized` check, unique index `scales_external_doi_unique`, and `upsert_external_scale` (inserts a `draft` with no items and `license_status = 'unknown'`).
- `src/agents/literature/doi.ts` (`normalizeDoi`).
- `src/lib/supabase/service-role.ts` (`createServiceRoleClient`, no `server-only` import, so plain Node scripts can use it).
- `src/app/page.tsx` (landing page, `loadCatalog`), `src/components/molecules/CatalogCard.tsx`, `src/components/organisms/CatalogSection.tsx`.
- `src/app/s/[token]/page.tsx`, `src/lib/respondent/resolved-link.ts` (`parseResolvedLink`; `resolve_share_link` already returns `name` and `items`), `src/components/organisms/ConsentScreen.tsx`, `RespondentFlow.tsx`, `src/lib/respondent/submit-flow.tsx`, `src/lib/respondent/feedback.ts`.
- `app-config/copy-text.yaml` (`catalog.*`, `respondent.*`, `informed_consent.*`, `literature.license_status.unknown`), `src/lib/config/schemas/copy.ts`, `app-config/pipeline-runtime.yaml` (`ui.*`), `app-config/psychometric-procedure.yaml` (`feedback_tiers`).
- `r-service/api.R` (`build_router`, `cors_filter`, `health_handler`, `make_handler`), `r-service/CONTRACT.md`, `r-service/README.md`, `r-service/tests/run_all.R`, `r-service/tests/helpers.R`.
- Steering: `.kiro/steering/tech.md` and `.kiro/steering/r-service.md` both say token auth is planned and must not be added ad hoc. This spec is that plan.

**Assumed interface (not in the repo yet).** The R_Client of the structural-and-rehearsal spec (`src/lib/r-service/client.ts`, with `buildHeaders(): Record<string, string>`) does not exist in the working tree today; structural-and-rehearsal task 5.1 creates it, and that spec runs before this one. FR-RAUTH-07 states the change to it, and the task for it stops with a report if the file is absent.

**What this document does not decide.** Seed content, `feedback_tiers.tier2_min`, every new wording and the search length cap are owner decisions (section "Owner decisions"). The deploy runbook (VPS, Supabase Cloud, process manager, keep-alive, release checklist) is not part of this spec.

## Glossary

Terms reused unchanged from earlier specs: Creator, Respondent, Service_Role_Client, ConfigError, Config_Loader, Null_Value, Copy_Key, Owner_Wording_Key, Drafted_Chrome_Key, Demo_Fixture, Normalized_DOI, External_Scale, Share_Link, Catalog_Link, R_Client, TEST ONLY.

- **Seed_File**: a JSON file `catalog-seed/<name>.json` that the owner writes. It describes one published scale. Files under `catalog-seed/examples/` are never loaded.
- **Seed_Schema**: the Zod schema `seedFileSchema` in `src/catalog-seed/schema.ts`.
- **Seed_Loader**: the code in `src/catalog-seed/` and its command `npm run catalog:seed`.
- **Seed_Plan**: the list of actions (`insert` or `update`, with the DOI and scale name) that the Seed_Loader computes from valid Seed_Files without writing.
- **Catalog_Search**: the search form on the landing page.
- **Search_Term**: the trimmed, length-capped value of the `q` query parameter.
- **Citation_Line**: the block on an external scale's card that shows the citation, the DOI link and the license status.
- **Scale_Intro**: the line on the consent screen that names the scale and its item count.
- **R_Auth_Filter**: the plumber filter in `r-service/api.R` that checks the bearer token.
- **R_Token**: the value of the environment variable `R_SERVICE_TOKEN`. It is a secret and is never written to a file in the repo, a log line or a response.

## Requirements

### Requirement 1: Seed_File content and validation

**User Story:** As the owner, I want a strict file format for the scales I seed, so that a typo is caught before it reaches the database and no machine-written content enters the catalog.

#### Acceptance Criteria

1. `FR-CAT-01` THE Seed_Loader SHALL read every file that matches `catalog-seed/*.json` (not subfolders) and validate each with the Seed_Schema before any database call.
2. `FR-CAT-02` THE Seed_Schema SHALL require: `name`, `construct_name`, `citation`, `doi`, `license`, `verification_note`, `dimensions` (each with `name`, `definition`), `response_format` (`min_option`, `max_option`, `options` of `{ value, label }`) and `items` (each with `id`, `text`, `dimension`, and an optional boolean `reverse_keyed`). Every text field SHALL be a non-empty string after trimming. The schema SHALL reject unknown keys.
3. `FR-CAT-03` THE Seed_Schema SHALL reject a Seed_File when: `license` is not the string `open`; `doi` does not normalize with `normalizeDoi`; an item `dimension` is not the `name` of a dimension; two items share an `id`; two dimensions share a `name`; `items` is empty; `min_option` or `max_option` is not the smallest or largest option `value`; or an option `value` repeats.
4. `FR-CAT-04` IF any Seed_File is invalid, THEN THE Seed_Loader SHALL write nothing for any file, SHALL print each failure as `<file name>: <field path>: <message>` and SHALL exit with a non-zero code.
5. `FR-CAT-05` IF two Seed_Files have the same Normalized_DOI, THEN THE Seed_Loader SHALL fail as in FR-CAT-04 and name both files.
6. `FR-CAT-06` THE repo SHALL contain no Seed_File that an agent wrote. `catalog-seed/README.md` SHALL state that the owner writes each Seed_File from the original source, checks the license at the source, and copies items verbatim. It MAY show one example with obviously fake text labeled `TEST ONLY`, placed in the README or in `catalog-seed/examples/`.

### Requirement 2: Seed_Loader writes

**User Story:** As the owner, I want one safe command that publishes my verified scales and can be repeated, so that fixing a typo does not create a duplicate.

#### Acceptance Criteria

1. `FR-CAT-07` WHEN `--confirm-write` is absent, THE Seed_Loader SHALL validate, print the Seed_Plan and the host of `NEXT_PUBLIC_SUPABASE_URL`, and SHALL make no write.
2. `FR-CAT-08` WHEN `--confirm-write` is present, THE Seed_Loader SHALL print the Supabase host before the first write and SHALL write through the Service_Role_Client only.
3. `FR-CAT-09` THE Seed_Loader SHALL write each scale with `source_type = 'external'`, `status = 'published'`, `data_policy = 'research'`, `license_status = 'open'`, `creator_id`, `creator_role`, `validity_tier` and `pipeline_run_id` unset, and `name`, `construct_name`, `citation`, `doi` (the Normalized_DOI), `verification_note`, `dimensions`, `response_format` and `items` taken from the Seed_File without change. Each item SHALL carry `reverse_keyed` (false when the file omits it).
4. `FR-CAT-10` THE Seed_Loader SHALL match an existing row by `doi` among external scales. IF a row exists, THEN it SHALL update that row (including a `draft` row that the literature agent created for the same DOI); otherwise it SHALL insert. Running the loader twice with the same files SHALL leave one row per DOI and one Catalog_Link per scale.
5. `FR-CAT-11` THE Seed_Loader SHALL leave `search_vector`, `response_count` and the Catalog_Link to the database. It SHALL NOT insert into `share_links`.
6. `FR-CAT-12` IF the Supabase host is not local (`127.0.0.1` or `localhost`) AND any text in a Seed_File contains `TEST ONLY`, THEN THE Seed_Loader SHALL refuse the run before any write and name the file.
7. `FR-CAT-13` IF a database write fails, THEN THE Seed_Loader SHALL stop at that scale, print the DOI and the database error, report which scales were already written, and exit non-zero. It SHALL NOT delete any row.
8. `FR-CAT-14` THE Seed_Loader SHALL NOT edit `supabase/seed.sql`, any migration, or any row it did not match by DOI.

### Requirement 3: Catalog_Search

**User Story:** As a visitor, I want to search the catalog by name or construct, so that I can find a scale without scrolling.

#### Acceptance Criteria

1. `FR-CAT-15` THE landing page SHALL show a search form above the catalog cards. The form SHALL use `method="get"`, `action="/"`, one text input named `q` and one submit button, and SHALL work without client JavaScript. Its label, placeholder and button text SHALL come from `catalog.search_label`, `catalog.search_placeholder` and `catalog.search_button`.
2. `FR-CAT-16` WHEN the request has a `q` parameter, THE page SHALL compute the Search_Term by trimming `q` and cutting it to `ui.catalog_search_max_chars` characters. IF `q` is an array, THEN the page SHALL use its first value.
3. `FR-CAT-17` WHEN the Search_Term is empty, THE page SHALL call `catalog_list` with `search_term` null. Otherwise it SHALL call `catalog_list` with the Search_Term as `search_term`, on the server.
4. `FR-CAT-18` THE input SHALL show the current Search_Term as its default value.
5. `FR-CAT-19` WHEN the Search_Term is not empty and the RPC returns no rows, THE page SHALL show `catalog.search_empty`. WHEN the Search_Term is empty and the RPC returns no rows, THE page SHALL show `catalog.empty` as today.
6. `FR-CAT-20` WHEN the RPC call fails, THE page SHALL show `catalog.error` as today, with or without a Search_Term.

### Requirement 4: Citation_Line on external cards

**User Story:** As a visitor, I want to see where a published scale comes from and under what license, so that I can trust and cite it.

#### Acceptance Criteria

1. `FR-CAT-21` FOR a row with `source_type = 'external'`, THE `CatalogCard` SHALL show the Citation_Line: the citation text under `catalog.citation_label`, the DOI under `catalog.doi_label`, and the license status under `catalog.license_label`, using `catalog.license_status.<status>` for the status text.
2. `FR-CAT-22` THE DOI SHALL be a link to `https://doi.org/<doi>` with `target="_blank"` and `rel="noopener noreferrer"`. The page SHALL build the URL from the stored Normalized_DOI with `encodeURI`, and SHALL render a DOI that does not match the Normalized_DOI shape as plain text without a link.
3. `FR-CAT-23` WHEN `citation` or `doi` is null for an external row, THE Citation_Line SHALL omit that part and SHALL NOT show a placeholder or invented text.
4. `FR-CAT-24` THE card of an app-built scale SHALL be unchanged: no Citation_Line.
5. `FR-CAT-25` WHEN `catalog_link_token` is null, THE card SHALL show no link to take the scale (existing behavior of `CatalogCard`). An external scale whose license is not `open` has no token.
6. `FR-CAT-26` THE card SHALL show no verdict, score or wording of the kind `diagnosis`, `clinical` or `risk`, and SHALL show `verification_note` nowhere (it is an owner note and may hold URLs or internal remarks).

### Requirement 5: Scale_Intro on the consent screen

**User Story:** As a respondent, I want to see what I am about to answer before I agree, so that I know the scale and its length.

#### Acceptance Criteria

1. `FR-RESP-01` THE consent screen of `/s/[token]` SHALL show the Scale_Intro above the consent body, built from `respondent.intro_template` with `{scale_name}` set to the scale `name` and `{item_count}` set to the number of items that `resolve_share_link` returned.
2. `FR-RESP-02` THE Scale_Intro SHALL show the scale name as plain text, never as markup. THE `ResolvedLink` type SHALL carry `scaleName`, read from the `name` column of `resolve_share_link`; `parseResolvedLink` SHALL throw when `name` is not a string.
3. `FR-RESP-03` THE consent screen SHALL keep `informed_consent.body` (with the data policy text), the agree button and the decline button unchanged. The intro SHALL NOT replace or shorten the consent text.
4. `FR-RESP-04` THE Scale_Intro SHALL appear for app-built and external scales alike.

### Requirement 6: Feedback tier 2 value

**User Story:** As the owner, I want the tier-2 threshold to be my decision, so that comparisons do not appear before they are stable.

#### Acceptance Criteria

1. `FR-RESP-05` THE value `feedback_tiers.tier2_min` SHALL be set only by the owner, in `app-config/psychometric-procedure.yaml`. No task of this spec SHALL write it.
2. `FR-RESP-06` THE spec SHALL record that, while `tier2_min` is `null`, `src/lib/respondent/submit-flow.tsx` throws `ConfigError` before the `submit_response` RPC, so a respondent cannot submit. The owner gate for `tier2_min` therefore comes before any live respondent test.
3. `FR-RESP-07` AFTER the owner sets the value, THE spec SHALL verify with a Demo_Fixture scale (or a local scale built by a test) that the result page shows tier 1 when fewer than `tier2_min` other responses exist and tier 2 when at least `tier2_min` exist. No code change is expected; any gap SHALL be reported to the owner, not patched here.
4. `FR-RESP-08` THE result text SHALL keep the existing no-diagnosis rule (`respondent.result_disclaimer`). This spec adds no result wording.

### Requirement 7: Config and copy keys

**User Story:** As the owner, I want every new text and number to be my choice, so that the agent invents none.

#### Acceptance Criteria

1. `FR-CAT-27` THE spec SHALL add these keys to `app-config/copy-text.yaml` and to `src/lib/config/schemas/copy.ts` as Owner_Wording_Keys committed as `null`: `catalog.search_label`, `catalog.search_placeholder`, `catalog.search_button`, `catalog.search_empty`, `catalog.citation_label`, `catalog.doi_label`, `catalog.license_label`, `catalog.license_status.open`, `catalog.license_status.closed`, `catalog.license_status.unknown`, and `respondent.intro_template` (placeholders `{scale_name}` and `{item_count}`).
2. `FR-CAT-28` THE spec SHALL add `ui.catalog_search_max_chars` (positive integer) to `app-config/pipeline-runtime.yaml` and to `src/lib/config/schemas/runtime.ts` as a Null_Config_Key.
3. `FR-CAT-29` EVERY read of these keys SHALL go through `copy()` or `get()`. No `??`, `||` or default parameter SHALL supply a value. A `null` key SHALL surface as `ConfigError` through `withConfigErrorSurfaced`, as the existing page keys do.
4. `FR-CAT-30` No task of this spec SHALL fill any of these keys. The existing owner text `catalog.external_label` stays as it is.

### Requirement 8: R service token auth (r-service-auth)

**User Story:** As the owner, I want the R service to refuse calls without a shared secret, so that a process on the same host cannot use it by accident.

#### Acceptance Criteria

1. `FR-RAUTH-01` WHEN `R_SERVICE_TOKEN` is set to a non-empty value, THE R_Auth_Filter SHALL require the header `Authorization: Bearer <R_Token>` on every route except `GET /health`. IF the header is missing, is not a `Bearer` header, or carries another value, THEN THE service SHALL answer HTTP 401 with the body `{"status":"error","message":"Unauthorized","request_id":"<uuid>"}` and the header `WWW-Authenticate: Bearer`.
2. `FR-RAUTH-02` THE route `GET /health` SHALL stay open in every mode.
3. `FR-RAUTH-03` WHEN `R_SERVICE_TOKEN` is unset or empty, THE service SHALL accept requests without a header and SHALL write one JSON log line at startup with `level` `warn` and `event` `auth_disabled`. It SHALL NOT write that line per request.
4. `FR-RAUTH-04` THE token comparison SHALL not stop at the first differing byte. It SHALL compare the full padded byte vectors of both values with base R only (no new R package) and SHALL treat a length difference as a mismatch.
5. `FR-RAUTH-05` THE R_Token SHALL NOT appear in any log line, response body, error message, test output or file of the repo. The 401 response SHALL NOT say whether the header was missing or wrong.
6. `FR-RAUTH-06` WHEN `R_SERVICE_CORS` is `true`, THE CORS filter SHALL run before the R_Auth_Filter so that an `OPTIONS` preflight answers 204 without a token, and `Access-Control-Allow-Headers` SHALL list `Authorization` as well as `Content-Type`.
7. `FR-RAUTH-07` WHEN `R_SERVICE_TOKEN` is set in the environment of the caller, THE R_Client `buildHeaders()` SHALL add `Authorization: Bearer <R_Token>`. WHEN it is unset or empty, THE R_Client SHALL send no `Authorization` header. THE R_Client SHALL NOT log the header.
8. `FR-RAUTH-08` THE docs SHALL describe the header and the 401 response: `r-service/CONTRACT.md` (replace the line "Authentication: none today"), `r-service/README.md`, the `R_SERVICE_TOKEN` row in `.kiro/steering/tech.md` (R service and R_Client rows) and the auth sentence in `.kiro/steering/r-service.md`.
9. `FR-RAUTH-09` THE R tests (`Rscript tests/run_all.R` from `r-service/`) SHALL cover: no token configured, request accepted; token set and header missing, 401; header with the wrong token, 401; a non-`Bearer` scheme, 401; the right token, accepted; `/health` open with a token set; the CORS preflight without a token; and that the 401 body and the log lines hold no token text.
10. `FR-RAUTH-10` THE spec SHALL NOT generate, store or print a real token. The owner creates the secret and sets it in the environments of the worker and the R service.

## Owner decisions

An owner decision is a value or text only the owner can set (**gate**) or a behavior the author chose (**design default**) that the owner may overturn before the task named in the table. The agent fills none of the gates.

| Id | Decision | Kind | Options | Recommendation and consequence | Needed by |
| --- | --- | --- | --- | --- | --- |
| OD-CR-1 | Which published scales to seed, and their content (FR-CAT-02, FR-CAT-06) | Gate | (a) 2 to 4 scales from an item pool whose site states a public-domain or open license; (b) none for now | (a). The owner checks the license at the original source and copies items from the source. Each Seed_File needs a `verification_note` that states the license basis and the check date. Without seed data the catalog shows `catalog.empty` and the respondent flow can only be shown with app-built scales. | Task 13 |
| OD-CR-2 | `feedback_tiers.tier2_min` (FR-RESP-05) | Gate | a positive integer, at most `tier3_min` (1000) | The owner's number. A small number makes a percentile easy to trace to one person's score and unstable; a large number rarely reaches tier 2 during the hackathon. Until set, respondents cannot submit (FR-RESP-06). | Task 9 (before any live respondent test) |
| OD-CR-3 | Wording of the 11 new copy keys (FR-CAT-27) | Gate | owner writes; or Kiro drafts and the owner approves | The author recommends Kiro drafts neutral chrome texts as proposals and the owner approves each. Texts must not claim a diagnosis, a clinical use or a validity level for a seeded scale. | Task 5 |
| OD-CR-4 | `ui.catalog_search_max_chars` (FR-CAT-28) | Gate | a positive integer | The owner's number. | Task 5 |
| OD-CR-5 | Show the Scale_Intro (FR-RESP-01) | Design default | show; do not show | Show. It costs one line and tells the respondent the length. The owner may remove it by leaving no intro task; the key stays unused. | Task 7 |
| OD-CR-6 | License facts stay in `verification_note` (FR-CAT-09) | Design default | owner puts the license name and URL in `verification_note`; add new columns | No new columns. The note is not shown on the card (FR-CAT-26); the card shows only the status. Showing the license name would need a column and a migration. | Task 2 |
| OD-CR-7 | Loader is a dry run unless `--confirm-write` (FR-CAT-07) | Design default | dry run by default; write by default | Dry run by default, because the same command can target the cloud database. | Task 2 |
| OD-CR-8 | Search covers `name` and `construct_name` only (FR-CAT-17) | Design default | keep the RPC; extend `search_vector` to `citation` | Keep. A citation search needs a migration and is not in the PRD. A visitor who types an author's name gets no result. | Task 6 |
| OD-CR-9 | Auth applies to every route except `/health` (FR-RAUTH-01) | Design default | only `/ega` and `/cfa`; all except `/health` | All except `/health`. An unknown route answers 401 without a token instead of 404. This leaks nothing and keeps the rule one line. | Task 10 |
| OD-CR-10 | The value of `R_SERVICE_TOKEN` (FR-RAUTH-10) | Gate | owner generates a long random string and sets it in the worker and R service environments | Owner action outside the repo. The deploy runbook covers the placement. Without it the service runs open and logs the `auth_disabled` warning. | Deploy |

## Null config keys the owner must set

| File | Key | Value |
| --- | --- | --- |
| `app-config/psychometric-procedure.yaml` | `feedback_tiers.tier2_min` | Positive integer, at most `tier3_min`. Owner pastes it (the `config-guard` hook blocks agents). |
| `app-config/pipeline-runtime.yaml` | `ui.catalog_search_max_chars` | Positive integer. |
| `app-config/copy-text.yaml` | `catalog.search_label`, `catalog.search_placeholder`, `catalog.search_button`, `catalog.search_empty`, `catalog.citation_label`, `catalog.doi_label`, `catalog.license_label`, `catalog.license_status.open`, `catalog.license_status.closed`, `catalog.license_status.unknown`, `respondent.intro_template` | Non-empty text. `respondent.intro_template` contains `{scale_name}` and `{item_count}`. |

## Out of scope

- Deploy runbook parts: VPS, Supabase Cloud project, environment files, process manager, keep-alive, release checklist. They stay owner actions.
- Writing or generating any seed item, citation or license claim.
- Migrations. Every data path used here exists (`catalog_list`, `resolve_share_link`, the triggers, the unique DOI index).
- Catalog pagination, filters, sorting and a detail page for a catalog scale.
- A real `R_SERVICE_TOKEN` value, and any change to the bind address of the R service.
