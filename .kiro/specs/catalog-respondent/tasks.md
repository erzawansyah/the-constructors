# Implementation Plan: catalog-respondent

## Overview

The implementation is TypeScript (Node 22, Next.js App Router, Zod, vitest, fast-check), a few R functions with the repo's own R test runner, and YAML keys committed as `null`. It follows design.md and implements requirements.md as written, including every design default in "Owner decisions" unless the owner overturned it before the task named there. Neither document changes in any task. No migration is needed.

The order:

1. Tasks 1 to 3: seed core, seed loader, local integration test. No UI and no config key is needed yet.
2. Task 4: config and copy keys (committed `null`). Task 5: **owner gate A** (wording and search cap).
3. Tasks 6 and 7: search form, citation line, scale intro. Task 8: checkpoint.
4. Task 9: **owner gate B** (`tier2_min`) and the tier check.
5. Tasks 10 to 12: R token auth, R_Client header, documents.
6. Task 13: **owner gate C** (seed content, local run, then cloud through the deploy runbook).
7. Task 14: final checkpoint and handover.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit.
- Write only inside this repository. Never edit `.kiro/specs/catalog-respondent/requirements.md` or `design.md`, any other spec folder, or `notes/`. Never read or edit a `.env*` file.
- Never edit `app-config/psychometric-procedure.yaml`; the `config-guard` hook blocks it and only the owner edits it (task 9). Do not work around the hook through the shell or another tool.
- Invent no number, text, item, citation, DOI, license claim or catalog entry. Every new config key of this spec is committed as `null`. No task fills `catalog.search_*`, `catalog.citation_label`, `catalog.doi_label`, `catalog.license_label`, `catalog.license_status.*`, `respondent.intro_template`, `ui.catalog_search_max_chars` or `feedback_tiers.tier2_min`. No `??`, `||` or default parameter for any of these keys.
- Write no file under `catalog-seed/` except `README.md`. Never write a `catalog-seed/*.json`. Never edit `supabase/seed.sql` or add a migration.
- Never run `npm run catalog:seed -- --confirm-write`. The owner runs it (task 13). Tests use `MemorySeedWriter` or the local stack only. No test touches a cloud database.
- No diagnosis language in any text, test fixture or comment. Fixtures and examples use fake text labeled `TEST ONLY`, never an item of a published scale.
- No explicit `any`. Follow the nearby code for imports (`@/` alias) and style.
- Tests label every config value they set `TEST ONLY`, write it into a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts`, and never modify a committed file in `app-config/`.
- Property tests use fast-check with `numRuns >= 100`, a fixed seed labeled `TEST ONLY` (reuse the seed constant of the existing property tests in `src/agents/__tests__/`), one `fc.assert` per design property and the tag comment `// Feature: catalog-respondent, Property N: <title>`. Verify arbitrary names against the installed fast-check `.d.ts`. If a property finds a counterexample, report the shrunk example; never weaken the property.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` and `npm run typecheck`. Only checkpoints run `npx supabase db reset`, `npx supabase test db` and `npm run test:integration`. R tests run with `Rscript tests/run_all.R` from `r-service/`, in tasks 10 and 14 only.
- Edit shared files by adding to them only (`src/app/page.tsx` excepted, which this spec changes). Do not reformat or reorder lines that belong to other specs: `app-config/*.yaml`, `src/lib/config/schemas/*.ts`, `src/lib/config/__tests__/*`, `package.json`, `r-service/api.R`.
- No build, no install of a dependency, no live model call.

## Tasks

- [x] 1. Seed core (pure)
  - [x] 1.1 Create `src/catalog-seed/schema.ts`
    - `seedFileSchema` and `SeedFile` as design "Seed core": strict object, trimmed non-empty texts, `license` is the literal `open`, `doi` accepted only when `normalizeDoi` (from `src/agents/literature/doi.ts`) returns a value, `dimensions` with `name` and `definition`, `response_format` with `min_option`, `max_option`, `options`, `items` with optional `reverse_keyed`. `superRefine` adds one issue per defect with a precise path: duplicate dimension name, duplicate item id, item dimension not in dimensions, duplicate option value, `min_option` or `max_option` not the smallest or largest option value.
    - _Requirements: FR-CAT-02, FR-CAT-03_

  - [x] 1.2 Create `src/catalog-seed/plan.ts`
    - `planSeed(inputs, existingDois, { local })`, `SeedRow`, `SeedAction`, `SeedFailure`, `PlanResult` as design. It collects every failure of every file, rejects two files with the same Normalized_DOI (names both files), refuses any file with a string value containing `TEST ONLY` when `local` is false, sets `reverse_keyed` to `false` when omitted, and copies every text unchanged. It never throws on bad input.
    - _Requirements: FR-CAT-03, FR-CAT-04, FR-CAT-05, FR-CAT-09, FR-CAT-12_

  - [x] 1.3 Write tests
    - `src/catalog-seed/__tests__/schema.test.ts`: `accepts a valid TEST ONLY file`; `rejects license closed`; `rejects license unknown`; `rejects an empty verification_note`; `rejects a bad DOI`; `rejects unknown key`; `rejects an item with a dimension not in dimensions`; `rejects duplicate item id`; `rejects duplicate dimension name`; `rejects empty items`; `rejects min_option that is not the smallest option value`; `rejects a repeated option value`; each failure carries the expected path.
    - `src/catalog-seed/__tests__/plan.test.ts`: `marks insert for a new DOI and update for an existing DOI`; `normalizes the DOI in the row`; `reports failures of two files together`; `rejects the same DOI in two files and names both`; `refuses TEST ONLY text when the host is not local`; `allows TEST ONLY text when the host is local`; `sets reverse_keyed false when omitted`; `leaves item text unchanged`.
    - `src/catalog-seed/__tests__/plan.property.test.ts`: Property 1 `planSeed never throws and returns ok or failures`; Property 2 `item text, order and count are preserved`.
    - _Requirements: FR-CAT-01 to FR-CAT-05, FR-CAT-09, FR-CAT-12_

- [x] 2. Seed writer, runner and command
  - [x] 2.1 Create `src/catalog-seed/writer.ts`
    - `SeedWriter`, `SupabaseSeedWriter` (client type `Pick<SupabaseClient, "from">`), `MemorySeedWriter`, as design. `existingDois` selects external scales with a non-null `doi`; `insert` inserts the row; `updateByDoi` updates the row where `source_type = 'external'` and `doi` matches. A Supabase error becomes an `Error` that names the DOI and the table `scales`. The memory writer enforces unique DOI like the index.
    - _Requirements: FR-CAT-09, FR-CAT-10, FR-CAT-11, FR-CAT-14_

  - [x] 2.2 Create `src/catalog-seed/run.ts` and `src/catalog-seed/cli.ts`
    - `runSeed(opts, deps)` and `RunReport` as design "Seed writer and CLI". Dry run unless `confirmWrite`. Print the Supabase host before the plan and before the first write. On a failure of a write, stop, print the DOI, the error and the scales already written, and return exit code 1; delete nothing.
    - `cli.ts`: parse `--confirm-write` and `--dir` (default `catalog-seed`); read the host from `checkPublicEnv()` (host only); build the client with `createServiceRoleClient()`; read `catalog-seed/*.json` (not subfolders) sorted by name; call `runSeed`; set `process.exitCode`. It is the only file of the folder with side effects and it is not imported by tests.
    - `package.json`: add `"catalog:seed": "tsx --env-file-if-exists=.env.local src/catalog-seed/cli.ts"` to `scripts`.
    - `catalog-seed/README.md`: the owner steps of design "Seed writer and CLI": copy items verbatim from the original source, check and note the license basis and date in `verification_note`, the file format with one example labeled `TEST ONLY` using fake text, the dry-run and write commands, that only `catalog-seed/*.json` is loaded, and that no agent writes these files. Create no `.json` file.
    - _Requirements: FR-CAT-06, FR-CAT-07, FR-CAT-08, FR-CAT-13, FR-CAT-14_

  - [x] 2.3 Write tests
    - `src/catalog-seed/__tests__/writer.test.ts` with a fake client: `existingDois selects external scales with a doi`; `insert sends the row unchanged`; `updateByDoi filters by source_type and doi`; `a database error names the DOI`.
    - `src/catalog-seed/__tests__/run.test.ts` with `MemorySeedWriter` and a log spy: `dry run prints host and plan and writes nothing`; `confirm-write inserts then updates`; `an invalid file stops before any write and exits 1`; `a failed write stops, lists written scales and exits 1`; `a second run only updates`; `the host is printed before the first write`.
    - `src/catalog-seed/__tests__/plan.property.test.ts` (add): Property 3 `a second run leaves one row per DOI`.
    - _Requirements: FR-CAT-07 to FR-CAT-11, FR-CAT-13_

- [x] 3. Checkpoint: seed against the local stack
  - [x] 3.1 Write `src/catalog-seed/__tests__/seed.integration.test.ts`
    - Against the local Supabase stack with the service-role client. Build `TEST ONLY` Seed_Files at runtime, never from a repo file. Cases: `inserts a published external scale and the database creates one catalog link`; `a second run updates and keeps one link`; `updates a draft created by upsert_external_scale for the same DOI to published`; `catalog_list(null) returns the citation, doi and license_status columns`; `catalog_list with a word of the name finds the scale`; `the row has no creator, role or validity_tier`; `corrects an item text on a published scale through the service role`. Delete the rows it created by id in `afterAll`.
    - _Requirements: FR-CAT-09, FR-CAT-10, FR-CAT-11, FR-CAT-17_

  - [x] 3.2 Checkpoint
    - Run `npx supabase db reset`, `npm test`, `npm run typecheck` and `npm run test:integration`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 4. Config and copy keys (all committed `null`)
  - [x] 4.1 Add the copy keys
    - `app-config/copy-text.yaml` and `src/lib/config/schemas/copy.ts`: under `catalog`, add `search_label`, `search_placeholder`, `search_button`, `search_empty`, `citation_label`, `doi_label`, `license_label` and the section `license_status` with `open`, `closed`, `unknown`; under `respondent`, add `intro_template` with the placeholders `{scale_name}` and `{item_count}`. Use `openText()` for texts and the open-template helper of `src/lib/config/schemas/fields.ts` for the template. Every new value is `null` with the comment `# Owner wording.` Existing `catalog.*` and `respondent.*` keys keep their schema and value.
    - _Requirements: FR-CAT-27, FR-CAT-29, FR-CAT-30_

  - [x] 4.2 Add the runtime key
    - `app-config/pipeline-runtime.yaml` and `src/lib/config/schemas/runtime.ts`: `ui.catalog_search_max_chars`, `positiveInt()`, committed `null`, comment `# positive integer; owner decision`.
    - _Requirements: FR-CAT-28, FR-CAT-29, FR-CAT-30_

  - [x] 4.3 Update the config tests and `app-config/README.md`
    - Add the new keys to `src/lib/config/__tests__/arbitraries.ts`, `committed-config.test.ts` (the keys read as `null`), `copy-text.test.ts` and `src/lib/copy/__tests__/owner-texts.test.ts` (new keys are not asserted to hold text). Add rows for the keys to `app-config/README.md` with "starts null (owner wording)". Write `src/lib/config/__tests__/catalog-respondent-config.test.ts`: `reading each new key while null throws ConfigError naming the key`; `a template without {item_count} is rejected`; `a template without {scale_name} is rejected`; `a non-integer ui.catalog_search_max_chars is rejected`.
    - _Requirements: FR-CAT-27 to FR-CAT-30_

- [x] 5. **Owner gate A: wording and search cap**
  - The owner decides (OD-CR-3, OD-CR-4): the 11 copy texts and `ui.catalog_search_max_chars`. The agent may show proposals in the report (neutral chrome only: no diagnosis, no clinical or validity claim for a seeded scale) and does not write them. The owner pastes the values into `app-config/copy-text.yaml` and `app-config/pipeline-runtime.yaml`. The agent then confirms with a read-only load check (`npx vitest run src/lib/config/__tests__/committed-config.test.ts src/lib/config/__tests__/copy-text.test.ts`) that the files still parse. Tasks 6 and 7 are coded and tested with `TEST ONLY` values before this gate, but the landing page and the consent screen show `ConfigError` for a null key until it is done.
  - _Requirements: FR-CAT-27, FR-CAT-28, FR-CAT-30_

- [x] 6. Catalog UI: search and citation line
  - [x] 6.1 Create `src/lib/catalog/search-term.ts`
    - `searchTerm(q: string | string[] | undefined, max: number): string`: first value when an array, `trim`, cut to `max` code points with `Array.from`, `""` for undefined. Pure; no config import.
    - _Requirements: FR-CAT-16_

  - [x] 6.2 Create `src/components/molecules/CatalogSearch.tsx`
    - `CatalogSearchProps` as design. A `<form method="get" action="/" role="search" data-slot="catalog-search">` with a label, an input `name="q"` (`defaultValue`, `maxLength`, `placeholder`) and a submit button. No hooks, no client directive. All texts are props.
    - _Requirements: FR-CAT-15, FR-CAT-18_

  - [x] 6.3 Extend `src/components/molecules/CatalogCard.tsx`
    - The external branch gains `citation`, `doi`, `licenseText`, `citationLabel`, `doiLabel`, `licenseLabel` as design D-CR6. Render a `<dl data-slot="citation-line">` with one pair per non-null part. The DOI link is `https://doi.org/` plus `encodeURI(doi)`, `target="_blank"`, `rel="noopener noreferrer"`, only when `doi` matches `DOI_SHAPE` (import from `src/agents/literature/doi.ts`), else plain text. The app-built branch is unchanged. `verification_note` is not a prop.
    - _Requirements: FR-CAT-21, FR-CAT-22, FR-CAT-23, FR-CAT-24, FR-CAT-25, FR-CAT-26_

  - [x] 6.4 Wire `src/app/page.tsx`
    - `LandingPage({ searchParams })` with `searchParams: Promise<{ q?: string | string[] }>`. Read `get("runtime", "ui.catalog_search_max_chars")`; compute `term`; `loadCatalog(term)` passes `search_term: term === "" ? null : term`; extend `CatalogRow` with `citation`, `doi`, `license_status`; resolve `catalog.license_status.<status>` once per distinct status among the returned external rows; choose `catalog.search_empty` when `term` is not empty and there are no rows, else `catalog.empty`; render `CatalogSearch` above `CatalogSection`; pass the new external props. Add nothing else.
    - _Requirements: FR-CAT-15 to FR-CAT-20, FR-CAT-21, FR-CAT-29_

  - [x] 6.5 Write and update tests
    - `src/lib/catalog/__tests__/search-term.test.ts`: `trims`; `cuts to max code points without splitting a surrogate pair`; `takes the first of an array`; `returns empty for undefined and for whitespace`.
    - `src/lib/catalog/__tests__/search-term.property.test.ts`: Property 4 `no edge whitespace and at most max code points`.
    - `src/components/molecules/__tests__/catalog-search.test.tsx`: `renders a GET form to / with an input named q`; `shows the default value`; `sets maxLength`; `has a submit button with the given label`.
    - `src/components/molecules/__tests__/catalog-card-citation.test.tsx`: `an external card shows citation, DOI link and license text`; `the DOI link points to doi.org, opens in a new tab and has rel noopener noreferrer`; `a DOI that is not DOI-shaped renders as text`; `a null citation or doi omits that part`; `an app-built card shows no citation line`; `no link to take the scale when linkToken is null`; `the card text never contains the verification note` (pass a note through the page mock and assert absence).
    - `src/app/__tests__/landing-search.test.tsx` (mock the Supabase client, `copy` and `get` as `landing-nav.test.tsx` does): `no q calls catalog_list with search_term null`; `q calls catalog_list with the trimmed term`; `a long q is cut to the configured max`; `no rows with a term shows catalog.search_empty`; `no rows without a term shows catalog.empty`; `an RPC error shows catalog.error with and without a term`; `an external row reaches the card with citation, doi and the license text key`.
    - Update `src/app/__tests__/landing-nav.test.tsx`: call `LandingPage({ searchParams: Promise.resolve({}) })` and make the `get` mock return a TEST ONLY positive integer for `ui.catalog_search_max_chars`; keep its two existing assertions unchanged.
    - _Requirements: FR-CAT-15 to FR-CAT-26_

- [x] 7. Scale intro on the consent screen
  - [x] 7.1 Extend `src/lib/respondent/resolved-link.ts`
    - `ResolvedLink.scaleName: string` from `row.name`; throw `resolve_share_link returned a row without a name` when it is not a string. Update `src/lib/respondent/__tests__/resolved-link.test.ts` fixtures to include `name` and add `throws when name is missing`.
    - _Requirements: FR-RESP-02_

  - [x] 7.2 Extend `ConsentScreen` and the page
    - `src/components/organisms/ConsentScreen.tsx`: add `intro: string` to `ConsentScreenProps` and render `<p data-slot="consent-intro">` between the title and the body. `RespondentFlow.tsx` needs no change.
    - `src/app/s/[token]/page.tsx`: `intro: copy("respondent.intro_template", { scale_name: link.scaleName, item_count: ... })`; check `src/lib/copy/interpolate.ts` for the accepted value type and pass `link.items.length` in that type.
    - Update the existing tests that render `ConsentScreen` or `RespondentFlow` (search `src/components/organisms/__tests__/` and `src/lib/respondent/__tests__/`) to pass `intro`.
    - _Requirements: FR-RESP-01, FR-RESP-03, FR-RESP-04_

  - [x] 7.3 Write tests
    - `src/components/organisms/__tests__/consent-intro.test.tsx`: `shows the intro above the body`; `still shows the body, agree and decline buttons`; `decline still shows the closing text`.
    - `src/app/s/__tests__/respondent-intro.test.tsx` (mock the RPC and `copy`): `the intro template receives the scale name and the item count`; `a scale name with markup renders as text`; `an external scale gets the same intro as an app-built scale`.
    - _Requirements: FR-RESP-01 to FR-RESP-04_

- [x] 8. Checkpoint: UI
  - Run `npm test` and `npm run typecheck`; both must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 9. **Owner gate B: `feedback_tiers.tier2_min` and the tier check**
  - [x] 9.1 Owner sets the value (OD-CR-2)
    - The owner pastes a positive integer, at most `tier3_min`, into `feedback_tiers.tier2_min` of `app-config/psychometric-procedure.yaml`. The agent does not write it and does not propose a number. Until it is set, a respondent cannot submit (FR-RESP-06); the report says so.
    - _Requirements: FR-RESP-05, FR-RESP-06_

  - [x] 9.2 Verify the tier behavior
    - After 9.1, run `npx vitest run src/lib/respondent/__tests__/submit-flow.test.tsx src/lib/respondent/__tests__/feedback-tier.property.test.ts` (they use `TEST ONLY` thresholds and must still pass) and `npx vitest run src/lib/config/__tests__/committed-config.test.ts`. If the committed-config test asserted `tier2_min` as `null`, report it to the owner; do not edit the test to hide it. Then check by reading `src/lib/respondent/submit-flow.tsx` and the `respondent_feedback` RPC that fewer than `tier2_min` other responses give tier 1 and at least `tier2_min` give tier 2, and that the result page keeps `respondent.result_disclaimer`. Report any gap; patch nothing here.
    - _Requirements: FR-RESP-07, FR-RESP-08_

- [x] 10. R token auth in the service
  - [x] 10.1 Read the installed plumber
    - Read the installed `plumber` package source for `forward()` and for the request field that holds the `Authorization` header (expected `req$HTTP_AUTHORIZATION`). Record in a comment above `is_authorized` what was found. If the header field differs, use the real name. No install.
    - _Requirements: FR-RAUTH-01_

  - [x] 10.2 Change `r-service/api.R`
    - Add `tokens_equal`, `is_authorized` and `make_auth_filter` as design "R token auth". `build_router(cors, token = Sys.getenv("R_SERVICE_TOKEN"))` registers the auth filter after the CORS filter only when `nzchar(token)`. `cors_filter` allows `Content-Type, Authorization`. The start block prints one `auth_disabled` warning line when the token is empty, and the startup line gains `auth` (a logical, never the token). Update the header comment (environment variable, 401 status). The 401 body is `{"status":"error","message":"Unauthorized","request_id":...}` with `WWW-Authenticate: Bearer`. `/health` is open. No new package.
    - _Requirements: FR-RAUTH-01 to FR-RAUTH-06_

  - [x] 10.3 Write `r-service/tests/test_auth.R`
    - Use `helpers.R` (`assert_true`, `assert_equal`). Cases: `tokens_equal` equal, different, different length, empty vs non-empty, multibyte; `is_authorized` with no header, `Basic x`, `Bearer ` with an empty value, wrong token, right token, extra spaces; the filter with no token header returns status 401, header `WWW-Authenticate`, and the fixed body; wrong token 401; non-Bearer scheme 401; right token forwards (test style chosen in 10.1: `withRestarts` or a router-level check of the registered filters); `/health` forwards with a token set and no header; `build_router(token = "")` registers no auth filter; the CORS `OPTIONS` preflight answers 204 without a token when CORS is on; the 401 body and captured stdout and stderr do not contain the test token (`TEST ONLY token`). Run `Rscript tests/run_all.R` from `r-service/`; all existing tests must still pass.
    - _Requirements: FR-RAUTH-09, FR-RAUTH-05_

- [x] 11. R_Client header
  - [x] 11.1 Check the client file (structural-and-rehearsal task 5.1 owns creating it and runs before this spec; this task only adds the token header)
    - Check that `src/lib/r-service/client.ts` exists and exports `buildHeaders`. If it does not (structural-and-rehearsal task 5 not built), stop this task, report `src/lib/r-service/client.ts is missing; the header change waits for structural-and-rehearsal task 5`, and note in the report the exact change of design "R_Client header" for that spec to include. Do not create the client here.
    - _Requirements: FR-RAUTH-07_

  - [x] 11.2 Change and test `buildHeaders`
    - Apply the design change: `buildHeaders(env = process.env)` adds `Authorization: Bearer <token>` when `R_SERVICE_TOKEN` is non-empty. Check that the client's logger and error paths do not log headers. Write `src/lib/r-service/__tests__/client-auth.test.ts`: `no header when R_SERVICE_TOKEN is unset`; `no header when it is empty`; `adds the Bearer header when set`; `a failed call's error text does not contain the token`.
    - _Requirements: FR-RAUTH-07, FR-RAUTH-05_

- [x] 12. Documents for the R auth
  - Update `r-service/CONTRACT.md` (replace "Authentication: none today..." with the header, the 401 body, `/health` open and the unset-token mode; add `tests/test_auth.R` to the test table), `r-service/README.md` (environment variables, a `curl` example with and without the header, the new test file), `.kiro/steering/tech.md` (the deployment sentence and a `R_SERVICE_TOKEN` row: worker and R service), `.kiro/steering/r-service.md` (replace "Token auth is planned in the deploy spec" with the rule: the token filter exists, never log or commit the token, `/health` stays open). Show no token value anywhere.
  - _Requirements: FR-RAUTH-08, FR-RAUTH-10_

- [x] 13. **Owner gate C: seed content (OD-CR-1)**
  - The owner writes `catalog-seed/<name>.json` from the original sources (items verbatim, `verification_note` with the license basis and check date), then runs, in this order: `npm run catalog:seed` (dry run and plan), `npm run catalog:seed -- --confirm-write` against the local stack, a look at the landing page (search, citation line, take the scale, consent intro, submit), and only then the same write against the cloud database as part of the deploy runbook. The agent writes none of these files and runs none of these commands. The report lists the commands.
  - Recorded 4 Dec 2026 (owner answer): the seed content is the committed `catalog-seed/mini-ipip.json` and `catalog-seed/ipip-self-discipline.json`, approved by the owner. The owner created `R_SERVICE_TOKEN` herself in `.env.local` and the R service runs with auth on (OD-CR-10). No token value is recorded anywhere. The agent did not open `.env.local`. The write against the cloud database stays a step of the deploy runbook and is not done by this task.
  - _Requirements: FR-CAT-06, FR-CAT-07, FR-CAT-08_

- [x] 14. Final checkpoint and owner handover
  - [x] 14.1 Final checkpoint
    - Run `npx supabase db reset`, `npm test`, `npm run typecheck`, `npm run test:integration`, and from `r-service/` `Rscript tests/run_all.R`; all must pass.

  - [x] 14.2 Owner handover
    - Report to the owner, as data and without filling anything: the keys still `null` (the table "Null config keys the owner must set" in requirements.md); proposals for the 11 wordings if the owner asked for drafts (OD-CR-3); the design defaults used (OD-CR-5 to OD-CR-9); task 11 status (done, or waiting on the R_Client); the commands for task 13; `R_SERVICE_TOKEN` to be created and set in the worker and R service environments (OD-CR-10); the limits that remain (search covers name and construct only; the token comparison length shortcut in design D-CR9); and the list of files to commit.
    - _Requirements: FR-CAT-30, FR-RESP-05, FR-RAUTH-10_
## Notes
- Tasks 5 (gate A: wording and search cap), 9.1 (gate B: `feedback_tiers.tier2_min`) and 13 (gate C: seed content and the `catalog:seed` runs) are owner gates. The owner edits the config files and runs every seed command; the agent runs none of them and writes no `catalog-seed/*.json`.
- Gate C (task 13) was answered by the owner on 4 Dec 2026: the two committed seed files are approved and `R_SERVICE_TOKEN` is set with R auth on. The cloud seed write remains a deploy-runbook step, not a task item.
- Tasks 3.2, 8 and 14.1 are checkpoints. Task 9.2 only verifies after the owner sets the value and patches nothing.
- Task 11.1 needs `src/lib/r-service/client.ts` from structural-and-rehearsal task 5. If the file is missing, the task stops and reports; it does not create the client. Task 11.2 waits for it.
- Task 4.3 and 6.5 edit shared test files by adding to them only; the tasks that touch the same file sit in different waves.
- Task 14.2 reports the still-null keys and the files to commit; the agent never runs git.
## Task Dependency Graph
```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2"] },
    { "id": 5, "tasks": ["2.3"] },
    { "id": 6, "tasks": ["3.1"] },
    { "id": 7, "tasks": ["3.2"] },
    { "id": 8, "tasks": ["4.1", "4.2"] },
    { "id": 9, "tasks": ["4.3"] },
    { "id": 10, "tasks": ["5"] },
    { "id": 11, "tasks": ["6.1", "6.2", "6.3", "7.1"] },
    { "id": 12, "tasks": ["6.4", "7.2"] },
    { "id": 13, "tasks": ["6.5", "7.3"] },
    { "id": 14, "tasks": ["8"] },
    { "id": 15, "tasks": ["9.1"] },
    { "id": 16, "tasks": ["9.2"] },
    { "id": 17, "tasks": ["10.1"] },
    { "id": 18, "tasks": ["10.2"] },
    { "id": 19, "tasks": ["10.3"] },
    { "id": 20, "tasks": ["11.1"] },
    { "id": 21, "tasks": ["11.2"] },
    { "id": 22, "tasks": ["12"] },
    { "id": 23, "tasks": ["13"] },
    { "id": 24, "tasks": ["14.1"] },
    { "id": 25, "tasks": ["14.2"] }
  ]
}
```
