# Implementation Plan: literature-agent

## Overview

The implementation is TypeScript (Node 22, Next.js App Router, Strands Agents SDK 1.26.0, Zod, vitest, fast-check), SQL migrations with pgTAP, and Markdown prompt templates. It follows design.md as written and implements requirements.md as approved, including every owner decision (D-L1 to D-L10, OD-L1 to OD-L18, SC-L1 to SC-L4). Neither document changes in any task.

The order:

1. Pure identifiers, the Normalized_DOI rule and data blocks.
2. Config schemas and committed keys (`null`, plus the approved Drafted_Chrome_Key texts), `.env.example` and the `tech.md` environment table.
3. **Owner gate:** the owner pastes the literature block into `app-config/psychometric-procedure.yaml`; the agent checks the load read-only. Checkpoint.
4. Migrations with pgTAP: SC-L1 (`literature_research_entries`) and SC-L2 (external DOI CHECK, partial unique index, `upsert_external_scale`). Checkpoint.
5. Data schemas, the Grounding_Check, DOI verification and the report builder; the Rate_Limiter, the Http_Client and the three APIs; the tool-loop helper, the Research_Store and the tool set. Checkpoint.
6. Prompt_Stages and templates; purposes, interrupt validation, the theory plan, the gate, the Catalog_Writer, the Decision_Writer and the interrupt source. Checkpoint.
7. The Research_Loop and the Literature core, with the core-level properties and unit tests.
8. Pipeline wiring: the stub literature variant, the per-stage timeout key, real dependencies, the stage adapter, the item_writer input, the moved pipeline tests and the source scans. Checkpoint.
9. The Literature_Live_Script (written and dry-run checked, never run with the flag), the document updates, the final checkpoint and the owner handover.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit (Requirement 16.6).
- Never edit anything in `notes/`. Never edit `.kiro/specs/literature-agent/requirements.md`, `design.md` or `.config.kiro`.
- Never edit `app-config/psychometric-procedure.yaml`; the `config-guard` hook blocks it and only the owner edits it (task 3). Do not work around the hook through the shell or another tool.
- Invent no number, threshold, bound, interval, limit or wording. Every new config key and every Owner_Wording_Key of this spec is committed as `null`. The only texts the implementation writes into `app-config/copy-text.yaml` are the five approved Drafted_Chrome_Key texts of design.md "Approved Drafted_Chrome_Key texts", verbatim (Requirement 14.5). The only other non-null values are the new `prompt_versions` strings (Requirement 14.8). No `??`, `||` or default parameter for any of these keys (Requirement 14.9).
- No task fills `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, `literature.criteria.*`, `stages.literature_attempt_timeout_seconds`, any `literature_tools.*` key, `stages.literature.*`, `pipeline_run.early_end_existing_scale`, `pipeline_run.failed_literature_incomplete`, `literature.existing_scale_question`, `literature.license_status.unknown` or `literature.doi_unverified_label`.
- Write no vendor or model name outside the `VENDOR_KEY_MAP` of `src/agents/models/factory.ts` and the config values. No explicit `any`.
- Tests use Fake_Models (`src/agents/__tests__/fake-model.ts`), fake `FetchFn`s returning scripted `Response`s, a fake `LimiterClock`, `MemorySink`, `MemoryResearchStore`, `MemoryCatalogWriter`, `MemoryDecisionWriter` and in-memory interrupt sources only. No network call, no real API key, no real contact address and no billable call in `npm test` (Requirement 15.1).
- Fixtures use only obviously fake identifiers, titles, authors and DOIs labeled `TEST ONLY` (for example titles `TEST ONLY work 3`, authors `TEST ONLY Author A`, DOIs built at run time from a fake registrant prefix such as `"10." + "0" + "/test-only-3"`). Never a real DOI or a real citation (Requirement 15.2).
- Tests label every config value they set `TEST ONLY`, write it into a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts`, and never modify a committed file in `app-config/`.
- Property tests use fast-check with `numRuns >= 100`, a fixed seed labeled `TEST ONLY` (reuse the seed constant of the existing property tests in `src/agents/__tests__/`), `verbose: true` so the failing input is printed, one `fc.assert` per design property, and the tag comment `// Feature: literature-agent, Property N: <title>`. Verify arbitrary names against the installed fast-check `.d.ts` and record the check in a comment. If a property finds a counterexample, report the shrunk example to the owner; never weaken the property, the generator or an expected value.
- Every test file that calls `decide()` calls `resetRejectedPairsForTests()` in `beforeEach`; every test file that calls a Literature_Tool or a `RateLimiter` from `limiterFor` calls `resetLimitersForTests()` in `beforeEach`.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` and `npm run typecheck`. Only migration tasks and checkpoints run `npx supabase db reset`; a pgTAP task runs `npx supabase test db <path to its own file>` and the existing files it changed. Integration tests run with `npm run test:integration` only at checkpoints, against a local stack the checkpoint has reset.
- A non-checkpoint task that sees a typecheck error in a file another task of the same wave is writing reports the error and does not edit that file. The next checkpoint is the gate for that error.
- No task runs `npm run literature:live -- --confirm-billable`, `npm run interview:live` or `npm run smoke:models`; the owner runs them (Requirement 15.12).

## Tasks

- [x] 1. Identifiers, Normalized_DOI and data blocks
  - [x] 1.1 Create `src/agents/literature/ids.ts`
    - `WorkKey`, `ToolCallId`, `WORK_KEY_PATTERN`, `TOOL_CALL_ID_PATTERN`, `formatWorkKey`, `parseWorkKey`, `formatToolCallId`, `parseToolCallId` and `nextNumber` exactly as design "Identifiers" (LD4): `w-<n>` and `t-<n>`, `n` a positive decimal integer without leading zeros; format throws unless `n` is a positive safe integer; parse throws naming the text.
    - _Requirements: 4.1, 4.13_

  - [x] 1.2 Create `src/agents/literature/doi.ts`
    - `DOI_SHAPE`, the resolver prefix list and `normalizeDoi(raw)` with the steps of design "Normalized_DOI" (LD3): trim, strip resolver prefixes (ASCII case-insensitive) repeatedly with a trim after each, fold ASCII `A`–`Z` only, return the text when it matches `DOI_SHAPE`, else `null`.
    - _Requirements: 2.18, 6.5, 9.4_

  - [x] 1.3 Create `src/agents/literature/data-block.ts`
    - `DataBlockTag`, `renderDataBlock(tag, value)` (`<tag>\n<JSON>\n</tag>`, with every `<`, `>` and `&` in the JSON written as `\u003c`, `\u003e`, `\u0026`) and `parseDataBlock(tag, text)` (throws naming the tag on a malformed block). Do not refactor the Interviewer's `renderConversation`.
    - _Requirements: 13.1_

  - [x] 1.4 Write the property test in `src/agents/literature/__tests__/ids.property.test.ts`
    - **Property 9: Identifier round trip**
    - Generate positive safe integers, non-matching strings (leading zeros, wrong prefix, `0`, empty, whitespace) and sets of used numbers.
    - **Validates: Requirements 4.13**

  - [x] 1.5 Write the property test in `src/agents/literature/__tests__/doi.property.test.ts`
    - **Property 2: DOI normalization is idempotent and yields the stored form**
    - Generate strings with resolver prefixes in any letter case, repeated prefixes, surrounding Unicode whitespace and non-ASCII characters, built on the fake `TEST ONLY` registrant prefix. Assert idempotence, `DOI_SHAPE`, no ASCII upper case and equality with the trimmed form.
    - **Validates: Requirements 2.18, 9.4, 9.5**

  - [x] 1.6 Write unit tests in `src/agents/literature/__tests__/data-block.test.ts`
    - Examples: a value whose strings contain `</tool_result>`, `<`, `>`, `&` renders with no raw `<`, `>` or `&` inside the JSON; the block parses back; a block with the wrong tag or a missing closing line throws naming the tag.
    - _Requirements: 13.1_

- [x] 2. Config schemas, committed keys and environment variables
  - [x] 2.1 Extend the config schemas and the committed non-procedure files
    - `src/lib/config/schemas/runtime.ts`: `stages.literature_attempt_timeout_seconds` (`positiveNumber()`) next to `stages.attempt_timeout_seconds`; new strict section `literature_tools` with `openalex`, `crossref`, `semantic_scholar` (each a strict object of `timeout_seconds` and `min_interval_seconds`, `positiveNumber()`) and `max_results_per_search` (`positiveInt()`); all accept a Null_Value.
    - `app-config/pipeline-runtime.yaml`: add `stages.literature_attempt_timeout_seconds: null` and the `literature_tools` section with every leaf `null` and the owner-facing comments of design "Config and copy keys" (no number in any comment).
    - `src/lib/config/schemas/procedure.ts`: in the strict `literatureSchema`, add `max_theory_questions` (`positiveInt()`) and the strict section `criteria` with `measures_construct` and `business_key_decision` (`ownerText()`); an absent key reads as `unset`. Do not touch `psychometric-procedure.yaml`.
    - `src/lib/config/schemas/copy.ts`: Owner_Wording_Keys `literature.existing_scale_question` (`openTemplate("{scale_list}")`), `literature.license_status.unknown`, `literature.doi_unverified_label`, `pipeline_run.failed_literature_incomplete` (`openText()`); Drafted_Chrome_Keys `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label` (`openText()`) and `literature.scale_list_item_template` (`openTemplate("{scale_name}", "{citation}", "{doi}", "{doi_status}", "{license_status}")`).
    - `app-config/copy-text.yaml`: the four Owner_Wording_Keys as `null` with the design comments; the five Drafted_Chrome_Keys with exactly the approved texts of design "Approved Drafted_Chrome_Key texts" (`literature.doi_missing_label` is `no DOI`, OD-L14) and the comment `# Owner-approved Drafted_Chrome_Key text (OD-L14, OD-L15).` (the template keeps its own design comment). Leave `pipeline_run.early_end_existing_scale` unchanged (`null`).
    - `src/lib/config/__tests__/arbitraries.ts`: list the new leaves.
    - `app-config/README.md`: each new key with its allowed values and no number.
    - _Requirements: 2.7, 2.8, 2.10, 2.11, 3.13, 3.14, 8.4, 8.7, 8.13, 10.7, 10.8, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.9, 16.5_

  - [x] 2.2 Write config tests for the new keys
    - `src/lib/config/__tests__/runtime.test.ts`: the committed file parses with every new runtime key `null`; `get` throws `ConfigError` reason `unset` naming `stages.literature_attempt_timeout_seconds` and each `literature_tools.*` key; `TEST ONLY` positive values are accepted; zero, negative and (for `max_results_per_search`) non-integer values are rejected; an unknown key in `literature_tools` is rejected.
    - Copy tests (`copy-text.test.ts`, and the key-set assertion of `pipeline-run-copy.test.ts` for the new `pipeline_run` key): the four Owner_Wording_Keys are `null` in the committed file; `literature.existing_scale_question` without `{scale_list}` and `literature.scale_list_item_template` without any of its five placeholders fail at load naming the key.
    - `src/lib/config/__tests__/committed-config.test.ts`: the new config keys and Owner_Wording_Keys are `null` with no number in their comments; the five Drafted_Chrome_Keys equal exactly their approved texts.
    - New `src/lib/config/__tests__/literature-config.test.ts`: with `TEST ONLY` temp procedure files, an absent `literature.max_theory_questions` or `literature.criteria.<key>` reads as `unset` naming the key; set values load; an unknown key under `literature.criteria` is rejected.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.9_

  - [x] 2.3 Add the environment variables to `.env.example` and `.kiro/steering/tech.md`
    - `.env.example`: `OPENALEX_API_URL=`, `CROSSREF_API_URL=`, `SEMANTIC_SCHOLAR_API_URL=`, `OPENALEX_API_KEY=`, `SEMANTIC_SCHOLAR_API_KEY=`, `LITERATURE_CONTACT_EMAIL=` with placeholders only (no URL, key or address).
    - `.kiro/steering/tech.md`: the six variables in the environment-variable table, used by the Literature_Tools (server and worker only); the contact address is sent to Crossref only and the OpenAlex key as a bearer header. No steering file-reference syntax.
    - _Requirements: 2.4, 2.5, 2.6, 2.19, 14.7_

- [x] 3. Owner gate: literature block in `app-config/psychometric-procedure.yaml`
  - The agent does not edit the file. It shows the owner the paste block from design.md "Owner paste for `psychometric-procedure.yaml`" exactly:

    ```yaml
    literature:
      max_iterations: null # positive integer; model requests of one literature research loop (OD-L2)
      min_citations_per_decision: null # positive integer; distinct cited works for the definition and for each dimension (works with the same DOI count once)
      max_theory_questions: null # positive integer; theory-choice questions asked of the Creator in one run
      criteria:
        measures_construct: null # owner text; closed question: does this existing scale measure the requested construct?
        business_key_decision: null # owner text; closed question: is this theory choice a key decision for a Business Creator?
    ```

    and waits for the owner to confirm the paste. The owner may replace any `null` with a decided value; the agent suggests none.
  - After the owner confirms, verify read-only through the Config_Loader: the file parses with the strict `literatureSchema`; each of `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, `literature.criteria.measures_construct` and `literature.criteria.business_key_decision` either throws `ConfigError` reason `unset` naming the key or returns a value the schema accepted. Report to the owner which keys are still `unset`. If the file does not parse, report the `ConfigError` and stop. Fill no key.
  - Every task from 4 on depends on this gate.
  - _Requirements: 14.1_

- [x] 4. Checkpoint: identifiers and config
  - Run `npm test` and `npm run typecheck`; both must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 5. Migrations with pgTAP
  - [x] 5.1 Add `supabase/migrations/<ts>_literature_research_entries.sql` (SC-L1) and its pgTAP file
    - The table, checks, the unique `(run_id, seq)`, the partial unique indexes `literature_research_entries_one_draft` and `literature_research_entries_one_subject`, RLS enabled, `revoke all ... from public, anon, authenticated`, `grant all ... to service_role`, `grant select ... to authenticated` and the policy `literature_research_entries_select_own_run`, exactly as design "SC-L1". No other table, policy or grant changes.
    - New `supabase/tests/database/literature_research_entries.test.sql`: table, columns, checks and indexes exist; `service_role` inserts; Creator A reads own-run rows and not Creator B's; `anon` has no access; `authenticated` cannot insert, update or delete; rows cascade when the run is deleted; `stage_result_id` is set null when its stage result is deleted; a second draft and a duplicate `(run_id, kind, subject)` fail; the `kind`, `seq`, `payload` and `subject` checks reject bad rows; RLS is enabled; no other table's policies or grants changed (compared with the expected lists of `pipeline_rls.test.sql`). Each case runs as the real role with `set local role` and `request.jwt.claims` in a rolled-back transaction with synthetic `TEST ONLY` fixtures.
    - Add the new table to `schema_objects.test.sql`, `security_hardening.test.sql` and the grants tests in this task.
    - `.kiro/steering/supabase-database.md`: describe `literature_research_entries` (purpose, `service_role` write, Creator read of own runs, cascade) in this task.
    - Run `npx supabase db reset`, then `npx supabase test db` on the new and changed files.
    - _Requirements: 11.6, 15.6, 16.2_

  - [x] 5.2 Add `supabase/migrations/<ts>_external_scale_doi.sql` (SC-L2) and its pgTAP file
    - The CHECK `scales_external_doi_normalized`, the partial unique index `scales_external_doi_unique` and the `SECURITY DEFINER` function `upsert_external_scale` with `search_path = ''`, the null-parameter guard (`22004`), the fixed columns (`external`, `draft`, `research`, `'[]'::jsonb`, `unknown`), the JSON `verification_note` built in SQL, `on conflict ... do nothing` then the `select` of the existing id, `revoke all ... from public, anon, authenticated` and `grant execute ... to service_role`, exactly as design "SC-L2" (LD2, LD3, LD5). No new column on `public.scales`; no existing check, trigger or policy changes.
    - New `supabase/tests/database/external_scale_doi.test.sql`: the CHECK rejects an external DOI with upper case, a resolver prefix or surrounding space and leaves app-built rows unaffected; `upsert_external_scale` inserts a draft external row with `items = '[]'`, `license_status = 'unknown'`, `data_policy = 'research'`, null `creator_id`, `creator_role` and `validity_tier`, the run id, and a `verification_note` that parses as the JSON object with exactly `kind`, `source`, `doi`, `verified_at` and `run_id`; a second call with the same DOI returns the same id and changes no column (row compared before and after); a null parameter raises `22004`; EXECUTE for `service_role` only (`anon` and `authenticated` refused); `prosecdef` true and `search_path` fixed; the column list of `public.scales` is unchanged; the row is not returned by `catalog_list`. Fixture DOIs are fake and labeled `TEST ONLY`.
    - Add the new function to `schema_objects.test.sql`, `security_hardening.test.sql` and the grants tests in this task; check `external_scales.test.sql` still passes unchanged.
    - `.kiro/steering/supabase-database.md`: describe the external DOI CHECK (Normalized_DOI form for every writer, OD-L18), the unique index and `upsert_external_scale` as the only catalog write path of the stage, in this task.
    - Run `npx supabase db reset`, then `npx supabase test db` on the new and changed files.
    - _Requirements: 7.5, 9.1, 9.3, 9.4, 9.5, 9.6, 9.7, 15.6, 16.2_

- [x] 6. Checkpoint: database
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 7. Data schemas, Grounding_Check, DOI verification and the report builder
  - [x] 7.1 Create `src/agents/literature/schemas.ts`
    - `LITERATURE_TOOL_NAMES`, `SEARCH_TOOLS`, `workSchema`, `toolCallRecordSchema`, the statement schema, `draftModelOutputSchema`, `draftReportSchema` (model output with the code-assigned ids of LD15), `theoryQuestionSchema(n)`, `committeeDecisionSchema(n)`, `researchEntrySchema`, `ResearchRecord`, `buildResearchRecord` (rejects a duplicate Work_Key, Tool_Call_Record id or second draft, naming the entry), `serializeEntry`, `parseEntry` (throws naming the row) and `literatureReportSchema` exactly as design "Data Models". Imports only `zod`, `ids.ts`, `doi.ts` and `interviewer/brief-schema.ts`.
    - No free-text citation, DOI, title, author or year field written by the model; no field for item text; `licenseStatus` is the literal `unknown`.
    - _Requirements: 4.2, 5.1, 5.2, 5.3, 5.4, 5.7, 7.1, 9.8, 10.1, 11.7_

  - [x] 7.2 Create `src/agents/literature/grounding.ts`
    - `GroundingIssue`, `StatementPath`, `checkGrounding(draft, record, citationMinimum)` (pure, reads no message text) with every rule of design "Grounding_Check", including distinct citation identity by Normalized_DOI (OD-L17) and the Empty_Search_Basis rule (OD-L3); `reportIssues(issues, ctx)` adds one Zod custom issue per GroundingIssue with its path and a message naming the statement and the Work_Key or Tool_Call_Record id.
    - _Requirements: 4.4, 4.5, 4.7, 4.8, 4.9, 4.11, 4.12_

  - [x] 7.3 Write the property test in `src/agents/literature/__tests__/grounding.property.test.ts`
    - **Property 10: The Grounding_Check accepts exactly the grounded drafts**
    - Generate Research_Records (Works with and without DOIs, duplicate DOIs across tools, search calls with zero or more Works, non-search calls, failed calls), drafts from present, absent and mixed Work_Keys and Tool_Call_Record ids, and `TEST ONLY` citation minimums; compare with an independent oracle written in the test.
    - **Validates: Requirements 4.4, 4.5, 4.7, 4.8, 4.9, 4.11, 4.12**

  - [x] 7.4 Create `src/agents/literature/verification.ts`
    - `doiStatusOf(entry, record)` (LD12: `verified` exactly when a Crossref lookup in the record has outcome `ok` with a Work of the entry's Normalized_DOI), `plannedDoiLookups(draft, record)` (distinct entry Normalized_DOIs without a Crossref `ok` or `not_found` call), `formatCitationText(work)` (present parts joined with `". "`, authors with `", "`, the year in parentheses; punctuation only) and `verificationNoteSchema` (the five-key JSON object of LD5).
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 9.6_

  - [x] 7.5 Write the property test in `src/agents/literature/__tests__/verification-catalog.property.test.ts`
    - **Property 13: DOI_Status comes from Crossref calls only**
    - Include entries without a DOI, DOIs the model already looked up, `not_found` and `error` outcomes, and replacement of every model-written draft text; assert that a second planning pass after the planned lookups plans none.
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

  - [x] 7.6 Create `src/agents/literature/report.ts`
    - `buildReport` (pure): copies the cited Works' metadata from the Research_Record into `works` (exactly the Works cited or named by an entry), keeps every statement's text, citations, `modelKnowledge` flag and `emptySearchBasis` unchanged, sets `licenseStatus` `unknown`, the DOI_Status, `crossrefTitle`, `catalogScaleId` (`null` unless verified), the match answer, the gate record and each Theory_Choice `resolution`; the result is parsed with `literatureReportSchema`.
    - _Requirements: 4.3, 4.10, 5.1, 5.2, 5.3, 5.6, 5.7, 6.2, 6.3, 7.1, 8.11, 10.9_

  - [x] 7.7 Write the property test in `src/agents/literature/__tests__/report.property.test.ts`
    - **Property 11: The report copies metadata and keeps statements**
    - **Validates: Requirements 4.3, 4.10, 5.2**

  - [x] 7.8 Add the round-trip property to `src/agents/literature/__tests__/report.property.test.ts`
    - **Property 12: Literature_Report JSON round trip**
    - Also generate reports with an unknown key added at every object level; parsing fails.
    - **Validates: Requirements 5.1, 5.8**

  - [x] 7.9 Write unit tests for schemas, grounding and verification
    - `src/agents/literature/__tests__/schemas.test.ts`: `buildResearchRecord` rejects a duplicate Work_Key, a duplicate Tool_Call_Record id and a second draft, naming the entry; `parseEntry` names a malformed row; an empty `existing_scales` list is valid; a report with `licenseStatus` other than `unknown` fails.
    - `src/agents/literature/__tests__/grounding.test.ts`: the exact issue path and message for an unknown Work_Key, a missing basis, a basis naming a non-search call, a failed call and a call that returned Works, and too few distinct citations when two tools returned the same Normalized_DOI.
    - `src/agents/literature/__tests__/verification.test.ts`: `formatCitationText` on Works with missing parts; `verificationNoteSchema` accepts the five-key object and rejects an extra key or prose.
    - _Requirements: 4.4, 4.5, 4.8, 5.7, 7.1, 9.6_

- [x] 8. Rate_Limiter, Http_Client and the three APIs
  - [x] 8.1 Create `src/agents/literature/tools/rate-limiter.ts`
    - `LiteratureApi`, `LimiterState`, `planStart` (pure), `retryAfterUntil` (delta seconds or HTTP-date, `null` when absent or unparsable), `LimiterClock`, `RateLimiter` (`schedule` queues per instance; `block`), `limiterFor(api)` (process-level) and `resetLimitersForTests()` documented as test-only. The interval is passed in by the caller on every call; seconds-to-milliseconds is a unit conversion.
    - _Requirements: 1.6, 2.8, 2.9, 2.17_

  - [x] 8.2 Write the property test in `src/agents/literature/__tests__/rate-limiter.property.test.ts`
    - **Property 1: The Rate_Limiter keeps request starts apart**
    - Fake clock; generated arrival times, `TEST ONLY` positive intervals and 429 blocks; concurrent `schedule` callers included.
    - **Validates: Requirements 2.8, 2.9, 2.17**

  - [x] 8.3 Create `src/agents/literature/tools/http-client.ts`
    - `FetchFn`, `HttpEnv`, `HttpOutcome`, `HttpErrorCode` and `HttpClient.getJson` with every rule of design "HTTP client": base URL variable read on every call (unset or empty: `base_url_unset`, message naming the variable, no request); URL built with `new URL`, `encodeURIComponent` per path segment and `searchParams.set` (no string concatenation of an argument); `literature_tools.<api>.timeout_seconds` read through the Config_Loader on every call with `AbortSignal.timeout`; 200 parsed with `safeParse`, 404 with `notFoundOn404` as `not_found`, 429 calls `limiter.block(retryAfterUntil(...))` and is `rate_limited`, other status `http_status`, invalid body `invalid_body` naming the API and the first issue path; a `fetch` rejection becomes `network` with fixed text; no header value, request URL or body in any outcome or message; no retry.
    - _Requirements: 2.4, 2.7, 2.9, 2.11, 2.12, 2.14, 2.15, 2.16_

  - [x] 8.4 Create the API modules `src/agents/literature/tools/openalex.ts`, `crossref.ts`, `semantic-scholar.ts` and `abstract.ts`
    - Pure request builders `openAlexSearchRequest`, `crossrefLookupRequest`, `semanticScholarSearchRequest`, `semanticScholarPaperRequest` and the type `GetJsonRequest` as design "The three APIs": OpenAlex sends `Authorization: Bearer <OPENALEX_API_KEY>` only when set (LD17) and never `api_key` or `mailto`, also when `LITERATURE_CONTACT_EMAIL` is set (OD-L13); Crossref sends `mailto` only when `LITERATURE_CONTACT_EMAIL` is set; Semantic Scholar sends `x-api-key` only when `SEMANTIC_SCHOLAR_API_KEY` is set; an unset or empty variable sends nothing.
    - Response schemas with `z.object` (unknown keys, including publication license fields, stripped); mapping to Works (`normalizeDoi` with `rawDoi` kept; a result without a non-empty title dropped and counted in `droppedResults`); `max_results_per_search` passed as `per_page` / `limit`; `abstractFromInvertedIndex` (a gap or a duplicate position gives `null`).
    - Tool input schemas: search `z.strictObject({ query: z.string().trim().min(1) })`, lookup `z.strictObject({ doi: z.string().min(1) })` with a DOI that normalizes to `null` rejected, detail `z.strictObject({ paper_id: z.string().trim().min(1) })`.
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.10, 2.13, 2.19, 6.3, 7.2, 7.3_

  - [x] 8.5 Write the property test in `src/agents/literature/__tests__/http-client.property.test.ts`
    - **Property 3: Request URLs encode every argument**
    - Arguments with `/`, `?`, `#`, `&`, `%`, spaces and non-ASCII characters; `TEST ONLY` base URLs; every combination of optional variables set or unset.
    - **Validates: Requirements 2.6, 2.16, 2.19**

  - [x] 8.6 Add the field property to `src/agents/literature/__tests__/http-client.property.test.ts`
    - **Property 4: Only validated fields leave a client**
    - Bodies generated from the response schemas with added unknown keys (including publication license fields) at every level, plus bodies that fail the schema.
    - **Validates: Requirements 2.1, 2.12, 7.2, 7.3**

  - [x] 8.7 Write unit tests in `src/agents/literature/__tests__/http-client.test.ts`
    - With fake fetch and fake timers: the OpenAlex request with `OPENALEX_API_KEY` set (header `Authorization: Bearer <key>`, no `api_key` parameter) and unset (no `Authorization` header); the OpenAlex request with `LITERATURE_CONTACT_EMAIL` set carries no `mailto` and no contact value anywhere; the Crossref request with and without `LITERATURE_CONTACT_EMAIL`; the Semantic Scholar requests with and without `SEMANTIC_SCHOLAR_API_KEY`; an OpenAlex `401` and `403` as `http_status` and an OpenAlex `429` as `rate_limited`; a network rejection whose message contains the request URL mapped to fixed text; an unset base URL variable for each client with no fetch call and the variable named; a timeout with a never-resolving fetch naming the key; a 429 with `Retry-After` in seconds and as an HTTP-date delaying the next start; an invalid body; a non-200 status; Crossref 404 as `not_found`; `max_results_per_search` passed as `per_page` / `limit`; a null `literature_tools.*` key throws `ConfigError` naming it; `abstractFromInvertedIndex` on a gap and a duplicate position; no key or contact value in any outcome or message. All values `TEST ONLY`.
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 2.9, 2.10, 2.11, 2.12, 2.14, 2.15, 2.19, 15.4_

- [x] 9. Tool-loop helper, Research_Store and tool set
  - [x] 9.1 Create `src/agents/structured/tool-loop-call.ts` and update source scan case 17.7
    - `FatalLatch`, `LoopRequestRecord`, `ToolLoopResult`, `TracingLoopModel` (extends `Model` like `RecordingModel`; awaits `onModelRequest` after each `stream` ends or throws; a rejection trips the latch and is rethrown) and `runToolLoopStructuredCall` with the steps of design "Tool-loop helper" (LD1, LD9, LD10, LD11): `structured_output_attempts` read first; `new Agent({ ..., toolExecutor: "sequential", printer: false, retryStrategy: null, sandbox: false })`; `latch.onTrip(() => agent.cancel())`; `invoke` with `limits: { turns: turnLimit, structuredOutputAttempts }`; a latched error is rethrown; a missing tool block becomes `StructuredCallError` without building a new `Agent`; `limitTurns` without output returns `turn_limit`; otherwise `interpretAgentResult`. No literal for the bound. `structured-call.ts` is unchanged.
    - Extend `src/agents/__tests__/fake-model.ts` with scripted tool-use turns only if it lacks them; keep its existing behavior.
    - `src/agents/__tests__/agents-source-scan.test.ts` case 17.7: permit exactly `src/agents/structured/structured-call.ts` and `src/agents/structured/tool-loop-call.ts` to construct an `Agent` or pass `structuredOutputSchema`.
    - _Requirements: 3.1, 3.2, 3.5, 3.9, 3.10, 12.1, 12.4_

  - [x] 9.2 Write the property test in `src/agents/__tests__/tool-loop-call.property.test.ts`
    - **Property 7: The Research_Loop never exceeds its bound and traces each request**
    - `TEST ONLY` bounds; scripted Fake_Model sequences of tool calls with any outcome, plain text, structured output that fails the schema or a grounding refinement, and valid output.
    - **Validates: Requirements 3.5, 3.15, 12.1**

  - [x] 9.3 Write unit tests in `src/agents/__tests__/tool-loop-call.test.ts`
    - `limitTurns` returns `turn_limit`; `limitStructuredOutputAttempts` throws `StructuredCallError` with `configKey`; a grounding-refinement failure returned to the model and fixed on the next turn; a fatal latch from the store and from the sink ends the loop and rethrows the latched error; a missing tool block throws without a new `Agent`; null `structured_output_attempts` throws `ConfigError` with no model request; `toolExecutor` is `sequential`.
    - _Requirements: 3.5, 3.10, 12.4_

  - [x] 9.4 Create `src/agents/literature/research-store.ts`
    - `ResearchStore` interface, `MemoryResearchStore` and `SupabaseResearchStore` as design "Research_Store": one row per entry into `public.literature_research_entries` through `serializeEntry` (validated before the write), reads with `.eq("run_id", runId).order("seq")` parsed by `parseEntry`; the only filter value is the run id; a query error throws naming the table; a unique violation on a cache entry is read back instead of failing.
    - _Requirements: 11.1, 11.2, 11.5, 11.6, 12.3, 12.4_

  - [x] 9.5 Write the property test in `src/agents/literature/__tests__/research-store.property.test.ts`
    - **Property 19: Research_Record round trip**
    - On `MemoryResearchStore` and through the row mapping of `SupabaseResearchStore` with a fake client.
    - **Validates: Requirements 11.7**

  - [x] 9.6 Write unit tests in `src/agents/literature/__tests__/research-store.test.ts`
    - With a fake Supabase client: the filter uses only the given run id; ordering by `seq`; a query error and a malformed row throw naming `public.literature_research_entries`; a unique violation on a `scale_match` entry is read back; a payload holds no key or contact value.
    - _Requirements: 11.5, 12.4_

  - [x] 9.7 Create `src/agents/literature/tools/tool-set.ts`
    - `ToolRecorder` (assigns `t-<n>` and `w-<n>` synchronously with `nextNumber`, then appends the entry to the Research_Store), `createToolRecorder`, `LiteratureToolSet` and `buildLiteratureTools` as design "Tool set": four `FunctionTool`s with `inputSchema` from `z.toJSONSchema` and descriptions from rendered Fragment_Template bodies; the callback `safeParse`s the input (failure: one record with `invalid_arguments`, `arguments: null`, no HTTP request), calls the client through `limiterFor(api)` with the interval read through the Config_Loader, records the call before returning, returns `renderDataBlock("tool_result", ...)`; an `error` outcome is a normal tool result; a Research_Store failure trips the latch and returns a short error result. `lookupDoi` records with `initiatedBy: "code"`.
    - _Requirements: 2.8, 2.13, 2.14, 4.1, 6.1, 12.3, 13.1, 13.3_

  - [x] 9.8 Write the property test in `src/agents/literature/__tests__/tool-set.property.test.ts`
    - **Property 8: Every tool call is recorded before its result is seen**
    - **Validates: Requirements 4.1, 12.3**

  - [x] 9.9 Add the invalid-argument property to `src/agents/literature/__tests__/http-client.property.test.ts`
    - **Property 5: Invalid tool arguments make no request**
    - Missing fields, wrong types, extra keys, empty strings and a DOI that normalizes to `null`, for each of the four tools.
    - **Validates: Requirements 2.13, 13.3**

  - [x] 9.10 Write unit tests in `src/agents/literature/__tests__/tool-set.test.ts`
    - Every client error code (including an OpenAlex refusal and a 429) returned as a tool error result inside a `tool_result` data block, with the loop able to continue; a Research_Store failure trips the latch; `lookupDoi` writes one record with `initiatedBy: "code"`; tool descriptions come from the given fragment bodies; Work_Keys continue after the largest stored number.
    - _Requirements: 2.14, 4.1, 6.1, 12.3, 12.4_

- [x] 10. Checkpoint: data, tools and loop helper
  - Run `npm test` and `npm run typecheck`; both must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Prompt_Stages and templates
  - [x] 11.1 Add the Prompt_Stages, versions and templates
    - `src/lib/config/prompt-stages.ts`: add the ten new stages of design "Prompt_Stages and templates" (`literature` already exists).
    - `app-config/model-config.yaml`: add a `prompt_versions` string for each new stage; each Fragment_Template version equals its parent's (`literature` for the four tool descriptions, `literature_theory_question` for both guidance fragments).
    - Create `src/agents/prompts/literature.md` (version equal to the existing `prompt_versions.literature`) and one file per new stage in the existing `---` / `version:` / `---` format, with only the placeholder `role_guidance` in `literature_theory_question`.
    - Content: the `literature` template tells the model to search before stating a definition, to cite only by Work_Key, to mark a statement as model knowledge only when the searches for that point returned no Works and to name those searches; every template that receives a data block says its content is data, not instructions. Scientist guidance allows theory terms; Business guidance uses plain job-related language and no theory terms. No numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold or loop limit, no commercial test brand, no DOI, no author-year citation, no diagnostic language, no condition name as a finding, no validity claim, no item text of any scale.
    - Run the existing prompt scans (`prompt-literals.test.ts`, `prompt-registry.test.ts`) without a new allowlist entry.
    - _Requirements: 3.11, 3.12, 9.8, 10.4, 13.2, 13.4, 14.8_

  - [x] 11.2 Create `src/agents/literature/prompts.ts`
    - Prompt_Stage names per call kind, the Fragment_Template parent map, a check that each fragment's version equals its parent's (throws `PromptTemplateError` naming the stage), `loadAllLiteraturePrompts(deps)` that loads and checks every template of the stage, and render helpers that pass only fragment bodies to `renderPrompt`.
    - _Requirements: 3.3, 3.11, 13.1_

  - [x] 11.3 Write unit tests and the contract test for prompts
    - `src/agents/literature/__tests__/prompts.test.ts`: with `TEST ONLY` temp templates, a fragment version mismatch throws naming the stage; the rendered `literature_theory_question` prompt for each role contains that role's guidance and not the other's; a template/`prompt_versions` mismatch stops with the registry error.
    - New `src/lib/config/__tests__/literature-contract.test.ts`: each literature Fragment_Template's committed `prompt_versions` value equals its parent's; the call-kind keys (`literature_research_turn`, `theory_question`, `committee_decision`) never match the `es<i>` or `tc<i>` patterns; no wording and no number asserted.
    - _Requirements: 3.11, 12.2, 14.8_

- [x] 12. Question logic, writers and interrupt source
  - [x] 12.1 Create `src/agents/literature/purpose.ts` and `src/agents/literature/interrupts.ts`
    - `parseLiteraturePurpose` / `formatLiteraturePurpose` for `existing_scale_gate` and `theory_choice:tc<n>`; any other value, including `null`, throws naming the Interrupt_Row id.
    - `validateLiteratureInterrupts(rows, ctxAnswer)` with every rule of design "Question_Purpose and interrupt validation" (each error names the first offending row id); `deriveQuestionState(rows, draft)` returning the gate state, the answered option index per Theory_Choice (by position in the stored options) and the Theory_Question count; a theory row whose id is not in the draft is an error naming the row.
    - _Requirements: 8.8, 8.12, 10.4, 10.10, 11.3, 11.4_

  - [x] 12.2 Write the property test in `src/agents/literature/__tests__/interrupts.property.test.ts`
    - **Property 18: Interrupt validation accepts exactly the consistent histories**
    - **Validates: Requirements 10.10, 11.3, 11.4**

  - [x] 12.3 Create `src/agents/literature/theory.ts`
    - `TheoryStep` and the pure `planTheory` with the three rules of design "Theory plan": Scientist asks the first unresolved choice while `asked < bound`, else resolves; Business checks the unchecked choices first, then asks the first unresolved choice whose check is `"true"` while `asked < bound`, else resolves. An Uncertain check is not a Key_Decision. No literal for the bound.
    - _Requirements: 10.2, 10.3, 10.5, 10.6, 10.11_

  - [x] 12.4 Write the property test in `src/agents/literature/__tests__/theory.property.test.ts`
    - **Property 17: Theory questions stay within the bound and every choice is resolved**
    - A whole-run simulation with the gate rules, `planTheory`, `deriveQuestionState`, `MemoryDecisionWriter`, `TEST ONLY` bounds, both Creator_Roles, Key_Decision_Check answers (`true`, `false`, Uncertain), Creator answers and retried attempts.
    - **Validates: Requirements 8.12, 10.2, 10.3, 10.5, 10.6, 10.11, 10.12**

  - [x] 12.5 Create `src/agents/literature/gate.ts`
    - `readGateCopy(config)` reads every gate key through `get("copy", ...)` (used before the first model call); `buildExistingScaleGate(matches, works, copy)` fills `literature.existing_scale_question` with `{scale_list}` by `fillPlaceholders` (single pass), one line per Matching_Scale in entry order from `literature.scale_list_item_template` with `{scale_name}`, `{citation}` (`formatCitationText`), `{doi}` (or `literature.doi_missing_label`), `{doi_status}` (`literature.doi_verified_label` or `literature.doi_unverified_label`) and `{license_status}` (`literature.license_status.unknown`), joined with a newline; options `literature.option_use_existing_scale` then `literature.option_build_new_scale`; purpose `existing_scale_gate`. No model text; a null key propagates the `ConfigError`.
    - _Requirements: 7.4, 8.4, 8.6, 8.7, 8.8, 8.13_

  - [x] 12.6 Create `src/agents/literature/catalog-writer.ts`, `decision-writer.ts` and `interrupt-source.ts`
    - `CatalogEntryInput`, `CatalogWriter`, `SupabaseCatalogWriter` (calls `rpc("upsert_external_scale", { p_run_id, p_name, p_construct_name, p_citation, p_doi, p_verified_at })`; an error throws naming `public.scales`) and `MemoryCatalogWriter` (map by Normalized_DOI mirroring the RPC: `draft`, `items` empty, `license_status` `unknown`, the five-key `verification_note`, existing rows unchanged).
    - `CommitteeDecisionRow`, `DecisionWriter`, `SupabaseDecisionWriter` (insert into `public.agent_decisions` with `stage = 'literature'`; `findCommitteeDecisions` reads the run's literature rows and parses `details` with Zod; an error throws naming `public.agent_decisions`) and `MemoryDecisionWriter`.
    - `SupabaseLiteratureInterruptSource`: rows of the run with `stage = 'literature'`, ordered by `created_at` then `id`, parsed with a Zod row schema; a query error throws naming the table. An in-memory source for tests that appends rows the way `open_interrupt` does.
    - _Requirements: 7.5, 9.1, 9.3, 9.4, 9.6, 9.7, 9.9, 10.5, 11.3, 11.5, 12.4, 12.5_

  - [x] 12.7 Extend `StructuredCallKind` in `src/agents/structured/traced-structured-call.ts`
    - Add `theory_question` and `committee_decision`; change no other behavior.
    - _Requirements: 12.1, 12.2_

  - [x] 12.8 Write the catalog property in `src/agents/literature/__tests__/verification-catalog.property.test.ts`
    - **Property 16: The Catalog_Writer is idempotent**
    - Entries with any DOI_Status and repeated or shared Normalized_DOIs on `MemoryCatalogWriter`.
    - **Validates: Requirements 9.4, 9.10**

  - [x] 12.9 Write unit tests for the writers, the interrupt source and the gate
    - `src/agents/literature/__tests__/writers.test.ts`, with fake Supabase clients: the RPC name and exact parameters; an RPC error names `public.scales`; the decision insert carries `stage = 'literature'`, the rationale and the `details` keys of design "Decision_Writer"; a decision error names `public.agent_decisions`; the interrupt source filters by the given run id and stage `literature` only, orders by `created_at` then `id`, and names the table on a malformed row or query error.
    - `src/agents/literature/__tests__/gate.test.ts`: with `TEST ONLY` copy values, the exact gate text for one and two matches, a match without a DOI using `literature.doi_missing_label`, tool text containing `{scale_list}` inserted unchanged, and each null gate key throwing `ConfigError` naming it.
    - _Requirements: 8.6, 8.7, 8.13, 9.3, 9.9, 10.5, 11.5_

- [x] 13. Checkpoint: prompts and question logic
  - Run `npm test` and `npm run typecheck`; both must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 14. Research_Loop and Literature core
  - [x] 14.1 Create `src/agents/literature/research-loop.ts`
    - `runResearchLoop` as design "Research_Loop": system prompt `literature`, input `renderDataBlock("interview_brief", brief)`, schema `draftModelOutputSchema.superRefine(...)` closed over the live record and `citationMinimum` (LD8), one Trace_Record per model request from `onModelRequest` (`promptStage` `literature`, `criterionKey` `literature_research_turn`, `answer` `null`), `turn_limit` returned as `bound_failure`. No bound value in any prompt.
    - _Requirements: 3.1, 3.5, 3.6, 3.9, 3.10, 3.11, 3.12, 4.5, 12.1, 12.2, 13.1_

  - [x] 14.2 Create `src/agents/literature/literature.ts`
    - `LiteratureInterruptRow`, `LiteratureInterruptSource`, `LiteratureDeps`, `AttemptInput`, `AttemptResult` and `createLiteratureCore(deps)` with the ten attempt steps of design "Attempt rules" in order: (1) read every key of "Keys read before the first model call" and load every template (LD14); (2) list and validate the literature interrupts for `ctx.runId` only; (3) load the Research_Record; (4) the gate shortcut to `end_early`; (5) the Research_Loop only without a stored draft, ids assigned (LD15) and the draft saved; (6) code Crossref lookups from `plannedDoiLookups`, DOI_Status from the record, the Catalog_Writer for `verified` entries only; (7) Scale_Match_Decisions through `decide()` with `literature.criteria.measures_construct` verbatim, `choices: "boolean"`, `allowUncertain: true`, concurrent with `Promise.allSettled`, cached; (8) the gate; (9) the theory plan with Key_Decision_Checks (cached), one traced Theory_Question call (`theoryQuestionSchema(n)`, role guidance, purpose `theory_choice:<id>`) or one traced Committee_Decision per unresolved id without an `agent_decisions` row, written through the Decision_Writer with the `details` of Requirement 10.5; (10) `buildReport` parsed with `literatureReportSchema`.
    - All attempt state in local variables; the model built once per attempt; `CallContext { runId, stageResultId, itemId: null, indicator: null }`; the Research_Record persisted before every `ask`, `end_early`, `completed` and every failure after the draft; the `end_early` basis `{ matching_scales: [{ work_key, doi, catalog_scale_id }] }`. No app-built `scales` row, no `pipeline_runs.scale_id`, no `validity_tier`, no item text, no License_Status other than `unknown`. Imports nothing from `src/pipeline/`.
    - _Requirements: 1.4, 1.5, 1.6, 1.9, 3.3, 3.4, 4.6, 5.6, 6.1, 6.4, 7.1, 7.2, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.10, 8.11, 8.12, 9.1, 9.2, 9.8, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.11, 11.1, 11.2, 11.3, 11.4, 11.5, 12.1, 12.2, 12.4, 12.5, 13.1, 13.4_

  - [x] 14.3 Write unit tests in `src/agents/literature/__tests__/literature.test.ts`
    - With Fake_Models, fake fetch, the memory stores and writers, an in-memory interrupt source and `TEST ONLY` config, cover every case of Requirement 15.5 that runs inside the core: each null key of the "Keys read before the first model call" table (`literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, each `literature.criteria.*`, each `literature_tools.*`, `structured_output_attempts`, each literature copy key) with no model request; the turn bound returning `bound_failure` with no report persisted; a citation to an unknown Work_Key; the citation minimum with distinct identities; a Model_Knowledge_Statement with a valid basis, with a non-search call, with a failed call and with a call that returned Works; DOI outcomes (`ok`, `not_found`, `error`, no DOI, a DOI the model already looked up); License_Status `unknown` with a publication license field in the Crossref body; the gate with both answers including the `end_early` basis; no gate when every match is `false` or Uncertain, with the Uncertain kept in the Trace_Record; catalog deduplication; no catalog row for an unverified or missing DOI; `status` `draft` and the `verification_note` record on added rows; Scientist and Business theory paths including the bound and an Uncertain Key_Decision_Check; one `agent_decisions` row per Committee_Decision and none after a retry; resume without a new Research_Loop, Crossref lookup or Scale_Match_Decision; the mismatch errors of Requirement 11.4 with no model call; one Trace_Record per model request with the prompt version and `criterionKey`; a TraceSink, Research_Store and Decision_Writer failure each ending the attempt.
    - _Requirements: 3.4, 3.6, 3.8, 4.4, 4.5, 4.6, 4.8, 6.2, 6.3, 6.5, 7.3, 8.2, 8.3, 8.5, 8.10, 8.11, 9.2, 9.4, 10.5, 10.6, 10.7, 10.8, 10.11, 11.2, 11.4, 12.1, 12.4, 15.5_

  - [x] 14.4 Add the license property to `src/agents/literature/__tests__/verification-catalog.property.test.ts`
    - **Property 14: License status is always unknown and catalog ids follow verification**
    - Drafts, records with publication license fields in tool bodies, and any `MemoryCatalogWriter` state.
    - **Validates: Requirements 5.3, 7.1, 7.2, 7.6, 9.2**

  - [x] 14.5 Write the property test in `src/agents/literature/__tests__/gate.property.test.ts`
    - **Property 15: The gate is asked exactly when a scale matches**
    - The core with Fake_Models scripting every combination of Scale_Match_Decision answers (`true`, `false`, Uncertain) and `TEST ONLY` copy values; tool text containing `{...}` tokens.
    - **Validates: Requirements 8.3, 8.5, 8.6, 8.7, 8.14**

  - [x] 14.6 Add the secret property to `src/agents/literature/__tests__/http-client.property.test.ts`
    - **Property 6: No secret appears in any record or message**
    - Generated `TEST ONLY` key and contact values, each set or unset, and scripted outcomes of every tool (success, 404, 429, OpenAlex 401 and 403, other status, timeout, a network rejection whose message contains the request URL, invalid body), run through the tool set and the core with `MemorySink` and `MemoryResearchStore`.
    - **Validates: Requirements 2.5, 2.6, 2.15, 2.19, 12.5**

  - [x] 14.7 Write the property test in `src/agents/literature/__tests__/data-block.property.test.ts`
    - **Property 20: Untrusted text stays inside its data block**
    - Round trip over values with `<`, `>`, `&`, `{{`, `}}`, quotes, newlines, delimiter-like tags and non-ASCII text; and an attempt of the core with marker strings in the brief, tool results and Creator answers, asserting no system prompt holds a marker and each marker appears in a model input only between data-block delimiters.
    - **Validates: Requirements 13.1**

- [x] 15. Pipeline wiring and source scans
  - [x] 15.1 Add `stubLiteratureVariant()` to `src/pipeline/stages/test-variants.ts`
    - Completes with a `TEST ONLY` Literature_Report fixture that passes `literatureReportSchema` (fake Work_Keys, titles, authors; no real DOI or citation) and calls no model and no Literature_Tool; export the fixture for tests.
    - _Requirements: 1.8, 15.2_

  - [x] 15.2 Add the per-stage timeout key to `src/pipeline/orchestrator.ts`
    - `LITERATURE_TIMEOUT_KEY` and `timeoutKeyFor(stage)` as design "Orchestrator change"; `readConfig("runtime", timeoutKeyFor(currentStage))` before `startAttempt`; `StageTimeout` names the key that applied; `stages.max_attempts` stays shared.
    - Tests in `src/pipeline/__tests__/orchestrator.test.ts`: `timeoutKeyFor` over all eight stages; a literature attempt times out with its own key while another stage still uses `stages.attempt_timeout_seconds`; a null `stages.literature_attempt_timeout_seconds` starts no Stage_Attempt and ends the run `failed` with `config_error` naming the key. `TEST ONLY` values only.
    - _Requirements: 3.13, 3.14, 15.5_

  - [x] 15.3 Create `src/agents/literature/real-deps.ts`
    - `createRealLiteratureDeps()`: `buildStageModel("literature", config)`, `loadPrompt`, `SupabaseSink`, `SupabaseLiteratureInterruptSource`, `SupabaseResearchStore`, `SupabaseCatalogWriter`, `SupabaseDecisionWriter` over one memoized `createServiceRoleClient()` (not `admin.ts`); `HttpClient`s with `globalThis.fetch`, `process.env` and `limiterFor(api)`; the system clock. No work at import time.
    - _Requirements: 1.3, 9.3_

  - [x] 15.4 Replace `src/pipeline/stages/literature.ts`, change `item_writer.ts`, and move the existing pipeline tests
    - `createLiteratureStage(getDeps)` and `literatureStage` with a memoized lazy `createRealLiteratureDeps`; `name: "literature"`, `modelKey: "literature"`, `isStub: false`, `persistOutput: true`, `inputSchema: interviewBriefSchema`, `outputSchema: literatureReportSchema`; map `ask` (with purpose), `end_early` (`{ code: "existing_scale", stage: "literature", basis }`) and `completed`; `bound_failure` throws `NonRetryableStageFailure` with code `literature_incomplete`, copy key `pipeline_run.failed_literature_incomplete`, details `{ literature_bound_key: "literature.max_iterations" }` and a message that names the bound key and does not call the research complete (imported lazily, as the interviewer adapter does). Pass `ctx.stageResultId ?? null`; leave the `stage_results` model columns null.
    - `src/pipeline/stages/item_writer.ts`: `inputSchema` becomes `literatureReportSchema`; output schema and `isStub: true` unchanged.
    - In the same task, switch the `orchestrator`, `worker`, `resume-answer` and `registry` tests and `stub-run.integration.test.ts` (and any other test that runs the registry literature stage) to `stubLiteratureVariant()`, and the item_writer fixtures to the `TEST ONLY` report, so no test calls a model or a Literature_Tool. Update `src/pipeline/__tests__/registry.test.ts`: `interviewer` and `literature` `isStub: false`, the six others `true`; literature `persistOutput: true` and its schemas.
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 1.8, 3.6, 3.7, 3.8, 5.5, 8.10, 12.6_

  - [x] 15.5 Write unit tests for the stage adapter in `src/pipeline/__tests__/literature-stage.test.ts`
    - Importing `stages/literature.ts` performs no config read, file read, fetch or client creation (spies on the loader, `fs`, `globalThis.fetch` and `createServiceRoleClient`); outcome mapping for each `AttemptResult`; a Literature_Bound_Failure through the orchestrator ends `failed` with `literature_incomplete`, the copy key and `literature_bound_key`, no retry and no persisted report; a `completed` outcome passes the report to `end_attempt` as output; `renderFailureText` renders `pipeline_run.failed_literature_incomplete` from a `TEST ONLY` copy value.
    - _Requirements: 1.3, 3.6, 3.7, 3.8, 5.5, 15.5_

  - [x] 15.6 Update the source scans
    - `src/pipeline/__tests__/pipeline-source-scan.test.ts`: `REAL_STAGE_MODULES` gains `src/pipeline/stages/literature.ts` (LD16); the forbidden-module walk from each real stage module covers the literature tree; `REAL_STAGE_MODULES` names exactly the non-stub stages.
    - `src/agents/__tests__/agents-source-scan.test.ts`, new cases: no DOI pattern and no author-year citation pattern in `src/`, `src/agents/prompts/` or `supabase/migrations/` outside `TEST ONLY` fixtures; no vendor or model name outside the places steering allows; `resetLimitersForTests` only in test files; no file under `src/agents/literature/` writes `validity_tier`, `pipeline_runs.scale_id` or an app-built `scales` row, and only `catalog-writer.ts` names `upsert_external_scale`; no `fetch(` outside `tools/http-client.ts` and `real-deps.ts`; no string concatenation into a URL in `tools/`; `src/agents/literature/` imports nothing from `src/pipeline/`; no test or hook references `src/agents/literature/live/main.ts`.
    - _Requirements: 1.5, 2.16, 9.8, 15.7, 15.12_

- [x] 16. Checkpoint: literature stage wired into the pipeline
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test`, `npm run test:integration` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.

- [x] 17. Literature_Live_Script
  - [x] 17.1 Create `src/agents/literature/live/live-literature.ts` and `src/agents/literature/live/main.ts`, and add the npm script
    - `package.json`: `"literature:live": "tsx --env-file-if-exists=.env.local src/agents/literature/live/live-literature.ts"`; `live-literature.ts` checks `--confirm-billable` and only then imports `./main` dynamically (the interviewer pattern). Without the flag it prints that the run is billable and exits non-zero before any config read.
    - `main.ts`: the environment check of design "Literature_Live_Script" (prints only each variable's name and whether it is set; an unset base URL variable stops non-zero naming it; an unset `OPENALEX_API_KEY` prints that OpenAlex may limit or refuse calls); runs the Literature core in process on an Interview_Brief fixture labeled `TEST ONLY` for "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder), once per Creator_Role, with real config, `buildStageModel("literature")`, the real Prompt_Registry and real Http_Clients, and in-memory Research_Store, Catalog_Writer, Decision_Writer, interrupt source and `MemorySink`; writes nothing to Supabase; reads each answer as an option number from the terminal; prints the questions, the Literature_Report or the bound failure, the catalog rows it would write, the Committee_Decisions, every Trace_Record and every Tool_Call_Record. Every printed line passes through `redactSecrets` with `apiKeySecretsForRedaction()` plus the `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY` and `LITERATURE_CONTACT_EMAIL` values. A `ConfigError` prints its message and exits non-zero.
    - Dry-run check only: run `npm run literature:live` **without** `--confirm-billable` once and confirm it prints the billable notice and exits non-zero before any config read or network call. Never run it with the flag; no test or hook imports or starts it (the scan of task 15.6 checks `main.ts`).
    - _Requirements: 15.8, 15.9, 15.10, 15.11, 15.12_

- [x] 18. Documents
  - [x] 18.1 Update steering and the agents README
    - `.kiro/steering/structure.md`: add `literature-agent` to the active-spec list; the `src/agents/` row names `src/agents/literature/`.
    - `.kiro/steering/strands-agents.md`: the tool-using structured-output loop as built: `runToolLoopStructuredCall`, `limits.turns` as the iteration bound (one model request per turn), `FunctionTool` with validation inside the callback, the fatal latch and sequential tools; the two files that may construct an `Agent`.
    - `src/agents/README.md`: the Literature_Tools, the Grounding_Check, the Research_Store and `npm run literature:live -- --confirm-billable`, which only the owner runs.
    - Write no vendor or model name, no number for an owner key, and use no steering file-reference syntax.
    - _Requirements: 16.1, 16.3, 16.4_

- [x] 19. Final checkpoint and owner handover
  - Run `npx supabase db reset`, `npx supabase test db`, `npm test` and `npm run typecheck`; all must pass. Ensure all tests pass, ask the user if questions arise.
  - Report to the owner, without running any git command: the full list of files to commit from every task; the owner items still open before a live run from design.md "Remaining owner items" (`stages.literature.vendor`, `.model`, `.temperature`, `.max_tokens`, `.timeout_seconds`; `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, `literature.criteria.measures_construct`, `literature.criteria.business_key_decision`; `stages.literature_attempt_timeout_seconds`; every `literature_tools.*` key; the Owner_Wording_Keys `pipeline_run.early_end_existing_scale`, `pipeline_run.failed_literature_incomplete`, `literature.existing_scale_question`, `literature.license_status.unknown`, `literature.doi_unverified_label`; the required `OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL` and the optional `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `LITERATURE_CONTACT_EMAIL` in `.env.local`), none of which any task filled; that interviewer OD-8 (crisis signs) stays open and this stage does not depend on it; and that `npm run literature:live -- --confirm-billable` is the owner's to run.
  - _Requirements: 14.9, 15.12, 16.6_

- [x] 20. Live-run fixes (Requirements 17 to 21; design "Live-run fixes")
  - Added after the first two live runs. Guardrails above still apply, with these exceptions: this group edits `requirements.md` and `design.md` at the owner's request, and it changes `app-config/model-config.yaml` (`prompt_versions` only). It changes no value of `app-config/psychometric-procedure.yaml` and needs no new owner key. Tests run only the literature test files and `npm run typecheck`; no git command and no live script.
  - [x] 20.1 Update the spec documents
    - `requirements.md`: Requirements 17 to 21. `design.md`: section "Live-run fixes" with decisions LF1 to LF8, the data-model changes, the list of new optional report fields, the components changed, the prompt versions and Properties 21 to 24. This file: this group.
    - _Requirements: 17.1 to 21.5_
  - [x] 20.2 One Work_Key per DOI (Requirement 18)
    - New `src/agents/literature/works-merge.ts`: `workDoi`, `canonicalWorkKeys`, `distinctWorkCount`, `remapCitations`.
    - `grounding.ts`: identity uses `workDoi`. `tools/tool-set.ts`: the recorder reuses the Work_Key of a known DOI for a Crossref lookup. `schemas.ts` `buildResearchRecord`: a repeated Work_Key is valid only from a Crossref lookup with an equal DOI. `research-loop.ts`: the live record keeps the first Work of a reused key; the returned draft is remapped. `literature.ts`: the loaded draft is remapped before use.
    - _Requirements: 18.1 to 18.6_
  - [x] 20.3 Brief marks, question order and code resolution (Requirements 17 and 19)
    - `schemas.ts`: `brief_field`, `follows_brief`, `briefMarkProblem`, the superRefine of `draftModelOutputSchema`; optional fields in the stored draft and the report. New `brief-settled.ts`. `theory.ts`: optional `priority`. `decision-writer.ts`: code decision details, `briefRationale`. `literature.ts`: departing ids, priority, code resolution. `report.ts`: `briefField`, `briefAlternativeIndex`.
    - _Requirements: 17.1 to 17.9, 19.1 to 19.5_
  - [x] 20.4 Committee input and option labels (Requirement 20)
    - `schemas.ts`: `optionLabel`, `optionLabels`, `optionIndexOfLabel`, label-based `committeeDecisionSchema`. `data-block.ts`: tag `creator_answers`. `literature.ts`: committee block by labels, brief block, Creator answers block, label mapping.
    - _Requirements: 20.1 to 20.3_
  - [x] 20.5 Clean scale names (Requirement 21)
    - `schemas.ts`, `research-loop.ts`, `report.ts`, `literature.ts`: optional `note` in the draft, the report and the scale entry block; the catalog write is unchanged and reads `name` and `construct_measured` only.
    - _Requirements: 21.1 to 21.5_
  - [x] 20.6 Prompts and versions (Requirement 20.4)
    - Rewrite `literature_committee_decision.md`; add the marks, `note` and no-instrument rules to `literature.md`; add the brief rule to `literature_theory_question.md`. Bump to `0.2.0` those three files and the six Fragment_Templates of `literature` (four tool descriptions) and `literature_theory_question` (two guidance files); update the nine `prompt_versions` entries in `app-config/model-config.yaml`.
    - _Requirements: 20.4_
  - [x] 20.7 Tests
    - `__tests__/live-fixes.property.test.ts`: Properties 21 to 24 (`numRuns` 300, seed `20260101` labeled `TEST ONLY`).
    - `__tests__/live-fixes.test.ts`: mark validation, question order, DOI merge, Crossref key reuse in the record, option labels, code decision, optional report fields.
    - `__tests__/literature.test.ts`: the core with fakes: departing choice asked first (Scientist and Business), an unasked brief-settled choice resolved by code while the committee model would pick the other option, retry stability, committee input and label mapping, DOI merge in the draft and the report, Crossref key reuse, the Business `es1` and `es3` name and note split into report and catalog rows, prompt versions.
    - Existing tests changed because their contract changed: the fixtures that build a `DraftModelOutput` gain `brief_field` and `follows_brief`; the committee fake answers `option` instead of `alternative_index`; Property 8 (`tool-set.property.test.ts`) accepts a Work stored under an earlier call when a Crossref lookup reused its key.
    - _Requirements: 17.10, 18.6, 19.6, 20.3_
- [x] 21. Framework revision after theory (Requirement 22; design "Framework revision after theory")
  - Added after the live Business run 37489225. Guardrails above still apply, with these exceptions: this group edits `requirements.md` and `design.md` at the owner's request, changes `app-config/model-config.yaml` (`prompt_versions` only) and adds one migration. It changes no value of `app-config/psychometric-procedure.yaml` and needs no new owner key. Tests run only the literature test files and `npm run typecheck`; no git command and no live script.
  - [x] 21.1 Update the spec documents
    - `requirements.md`: Requirement 22. `design.md`: section "Framework revision after theory". This file: this group.
    - _Requirements: 22.1 to 22.9_
  - [x] 21.2 Prompt stage, template and version (Requirement 22.7)
    - New `src/agents/prompts/literature_framework_revision.md` at version `0.1.0`. `prompt-stages.ts`, `schemas/model.ts`, `app-config/model-config.yaml` (`prompt_versions`): the new stage. `literature/prompts.ts`: `LITERATURE_PROMPT_STAGES.frameworkRevision`. `traced-structured-call.ts`: call kind `framework_revision`. Test fixtures that list every `prompt_versions` key gain the new key.
    - _Requirements: 22.7_
  - [x] 21.3 Schemas, store and migration (Requirement 22.6, 22.8)
    - `schemas.ts`: entry kind `framework_revision`, `ResearchRecord.frameworkRevision`, optional `framework.revisedAfterTheory`. `research-store.ts`: `saveFrameworkRevision` in the memory and Supabase stores. New migration that adds the kind to the check constraint.
    - _Requirements: 22.6, 22.8_
  - [x] 21.4 Revision logic (Requirements 22.1 to 22.5)
    - New `framework-revision.ts`; `grounding.ts` `emptySearchCallIds`; `data-block.ts` tags; `literature.ts` step 9b; `report.ts` flag.
    - _Requirements: 22.1 to 22.5, 22.8_
  - [x] 21.5 Tests
    - `__tests__/framework-revision.property.test.ts`: Properties 25 and 26 (`numRuns` 100, seed `20260101` labeled `TEST ONLY`).
    - `__tests__/framework-revision.test.ts` and `__tests__/literature.test.ts`: the cases of design "Framework revision after theory, Tests". Existing core tests change only in the routing fake, which answers a revision request with the draft framework, and in the trace helper, which knows the new call.
    - _Requirements: 22.1 to 22.9_

## Notes

- All test sub-tasks are required, as in the earlier specs in this repo; no task is optional. This includes the twenty fast-check properties of design.md, the pgTAP files of tasks 5.1 and 5.2, and the test changes that keep existing tests correct after a production change (2.2, 9.1, 15.2, 15.4, 15.6).
- Task 3 is an owner gate. The agent only shows the paste block and checks the load read-only. The procedure schema change of task 2.1 lands first, so the pasted keys validate.
- Requirement 16.2 asks for the `supabase-database.md` update in the same task as each schema change; tasks 5.1 and 5.2 each carry their part.
- Properties 3, 4, 5 and 6 share `http-client.property.test.ts`, and Properties 13, 14 and 16 share `verification-catalog.property.test.ts`, as the design's file table states; the tasks that write each shared file sit in different waves. Properties 6, 15 and 20 need the core and run after task 14.2.
- The live script has no automated test beyond the source scan, because no test may reference `live/main.ts`. Task 17.1 runs it once without the flag to check that it exits before any config read.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.3"] },
    { "id": 1, "tasks": ["1.4", "1.5", "1.6", "2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["3"] },
    { "id": 4, "tasks": ["4"] },
    { "id": 5, "tasks": ["5.1"] },
    { "id": 6, "tasks": ["5.2"] },
    { "id": 7, "tasks": ["6"] },
    { "id": 8, "tasks": ["7.1", "8.1"] },
    { "id": 9, "tasks": ["7.2", "7.4", "8.2", "8.3"] },
    { "id": 10, "tasks": ["7.3", "7.5", "7.6", "7.9", "8.4"] },
    { "id": 11, "tasks": ["7.7", "8.5", "8.7", "9.1", "9.4"] },
    { "id": 12, "tasks": ["7.8", "8.6", "9.2", "9.3", "9.5", "9.6", "9.7"] },
    { "id": 13, "tasks": ["9.8", "9.9", "9.10"] },
    { "id": 14, "tasks": ["10"] },
    { "id": 15, "tasks": ["11.1", "12.1", "12.3", "12.5", "12.6", "12.7"] },
    { "id": 16, "tasks": ["11.2", "12.2", "12.8", "12.9"] },
    { "id": 17, "tasks": ["11.3", "12.4"] },
    { "id": 18, "tasks": ["13"] },
    { "id": 19, "tasks": ["14.1"] },
    { "id": 20, "tasks": ["14.2"] },
    { "id": 21, "tasks": ["14.3", "14.4", "14.5", "14.6", "14.7"] },
    { "id": 22, "tasks": ["15.1", "15.2", "15.3"] },
    { "id": 23, "tasks": ["15.4"] },
    { "id": 24, "tasks": ["15.5", "15.6"] },
    { "id": 25, "tasks": ["16"] },
    { "id": 26, "tasks": ["17.1", "18.1"] },
    { "id": 27, "tasks": ["19"] },
    { "id": 28, "tasks": ["20.1"] },
    { "id": 29, "tasks": ["20.2"] },
    { "id": 30, "tasks": ["20.3", "20.5", "20.6"] },
    { "id": 31, "tasks": ["20.4"] },
    { "id": 32, "tasks": ["20.7"] },
    { "id": 28, "tasks": ["20.1"] },
    { "id": 29, "tasks": ["20.2"] },
    { "id": 30, "tasks": ["20.3", "20.5", "20.6"] },
    { "id": 31, "tasks": ["20.4"] },
    { "id": 32, "tasks": ["20.7"] },
    { "id": 33, "tasks": ["21.1"] },
    { "id": 34, "tasks": ["21.2", "21.3"] },
    { "id": 35, "tasks": ["21.4"] },
    { "id": 36, "tasks": ["21.5"] }
  ]
}
```
