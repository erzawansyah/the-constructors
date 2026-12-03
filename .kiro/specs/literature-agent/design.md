# Design Document: literature-agent

## Overview

This design replaces the `literature` Stub_Stage with the second real agent stage. It implements requirements.md as approved by the owner, including every decision in its "Owner decisions" tables (D-L1 to D-L10, OD-L1 to OD-L18, SC-L1 to SC-L4). It adds no psychometric value and no owner wording. Every number the stage needs is read through the Config_Loader and stops the run with `ConfigError` while `null`. Every user-facing text is a copy key.

The design has seven parts:

1. **Literature_Tools** (Requirement 2): three plain HTTP clients (OpenAlex, Crossref, Semantic Scholar) behind four SDK tools, with per-API timeouts, a per-API Rate_Limiter, optional environment headers and Zod validation of every response body. Folder `src/agents/literature/tools/`.
2. **Research_Loop** (Requirement 3): one bounded SDK `Agent` invocation with the tools and a structured-output schema, run by a new helper `runToolLoopStructuredCall` in `src/agents/structured/tool-loop-call.ts`.
3. **Grounding_Check** (Requirement 4): a pure function of the report and the Research_Record. It runs inside the structured-output schema, so a failed check counts as a failed structured-output attempt and the model can correct itself within `structured_output_attempts`.
4. **After the loop** (Requirements 5 to 10): DOI verification from Crossref tool calls, the Catalog_Writer, the Scale_Match_Decisions and the Existing_Scale_Gate, the Theory_Choice questions and Committee_Decisions, and the Literature_Report.
5. **Resume** (Requirement 11): a new table `public.literature_research_entries` (SC-L1) holds the Research_Record, so a resumed attempt reuses the Draft_Report, the tool results and the cached decisions without searching again.
6. **Database** (SC-L1, SC-L2): the Research_Store table with RLS, and a partial unique index on the DOI of external scales with a `SECURITY DEFINER` RPC `upsert_external_scale` as the only catalog write path.
7. **Config, copy, tests and the Literature_Live_Script** (Requirements 14, 15): new keys, all `null` until the owner sets them, fake-only tests, and `npm run literature:live -- --confirm-billable`, run only by the owner.

### SDK evidence: tools and the bounded loop

Verified in `node_modules/@strands-agents/sdk` (version 1.26.0, `package.json`). Context7 was not needed: these are internals of the installed package, and `.kiro/steering/strands-agents.md` names the installed `.d.ts` and package code as the source for SDK 1.26.0.

| Claim | File and lines | What it shows |
| --- | --- | --- |
| E1. `limits.turns` exists | `dist/src/types/agent.d.ts` 147 to 148, 161 | `InvokeLimits.turns` ("one model call plus the tool calls it requests"); `LIMITS_KEYS` lists `turns`, `outputTokens`, `totalTokens`, `structuredOutputAttempts`. |
| E2. A turn is counted before each model request | `dist/src/agent/agent.js` 1185 to 1191; `dist/src/agent/invocation-context.js` 139 to 146 | The loop calls `reachedLimit` and returns `_buildLimitStopResult` with stop reason `limitTurns` when `turnsTaken >= limits.turns`; otherwise `recordTurn()` and then one `_invokeModel` (line 1242). |
| E3. The forced structured-output retry is a new turn | `agent.js` 1245 to 1253 | A plain-text answer with a schema set sets `structuredOutputChoice` and `continue`s, which passes the limit check and `recordTurn()` again. So every model request, including a forced retry, counts as one turn. This matches OD-L2. |
| E4. Turns have priority over structured-output attempts | `types/agent.d.ts` 128 to 131 | When several limits are reached at once the stop reason is `limitTurns` first, then the token limits, then `limitStructuredOutputAttempts`. |
| E5. Structured output ends the loop at once | `agent.js` 1398 to 1408 | When the structured-output tool returns valid output, the agent returns with stop reason `toolUse` and `structuredOutput`, without another model request. |
| E6. The structured-output tool validates with the schema | `dist/src/tools/structured-output-tool.js` 53 to 70 | `this._schema.parse(toolUse.input)`; a thrown error becomes an error tool result with the error message, which the model sees. Zod refinements run, so a `superRefine` check is part of the validation. |
| E7. JSON schema for the model comes from `z.toJSONSchema` | `dist/src/tools/zod-utils.js` 9 to 12 | Refinements do not appear in the JSON schema; they still run at `parse`. |
| E8. A function tool takes a JSON schema and any callback | `dist/src/tools/function-tool.d.ts` (`FunctionToolConfig`: `name`, `description`, `inputSchema?: JSONSchema`, `callback`) ; `index.d.ts` 36 | `FunctionTool` is exported from the package root. |
| E9. A thrown callback error becomes an error tool result | `function-tool.js` 134 to 140; `dist/src/tools/tool.js` 58 to 66 | `createErrorResult` returns `status: 'error'` with text `Error: <message>`; the loop continues. A store failure must therefore not be thrown from a callback (see "Fatal latch"). |
| E10. `ZodTool` parses before the callback | `dist/src/tools/zod-tool.js` 48, 96 | An invalid argument never reaches a `ZodTool` callback, so no Tool_Call_Record could be written for it. The design uses `FunctionTool` and validates inside the callback (Requirement 12.3). |
| E11. Sequential tool execution exists | `dist/src/agent/agent.d.ts` 59, 214 | `toolExecutor?: ... | 'sequential' | 'concurrent'`, default concurrent. |
| E12. `Agent.cancel()` exists | `agent.d.ts` 574 to 585 | The helper uses it to stop the loop after a fatal store or sink error. |
| E13. String tool results become text blocks | `function-tool.js` 211 to 213 | A callback that returns a string yields one text block. |

### Facts about the literature APIs

| API | Fact used | Source |
| --- | --- | --- |
| OpenAlex | Basic queries work without a key; a free key raises the daily budget. The `mailto` polite pool was retired in February 2026 and the `mailto` parameter is now ignored. | [OpenAlex authentication](https://help.openalex.org/api/authentication/); [openalexR `oa_request` notes](https://docs.ropensci.org/openalexR/reference/oa_request.html) |
| OpenAlex | Key-based metering started on 2026-02-13. | OpenAlex users group announcement "API keys required starting Feb 13" |
| OpenAlex | A key is sent either as the `api_key` query parameter or as `Authorization: Bearer <key>`; the documentation says both work identically. | [OpenAlex authentication](https://help.openalex.org/api/authentication/), section "Sending your key" |
| OpenAlex | Exceeding the daily budget or the per-second limit returns `429`. A key whose email is not yet verified gets `403` with the code `key_not_activated`. | [OpenAlex authentication](https://help.openalex.org/api/authentication/), sections "Rate limits" and "Getting a key for your user" |
| OpenAlex | Works carry the abstract as an inverted index (`abstract_inverted_index`), not as text. | OpenAlex work object documentation |
| Crossref | `GET /works/{doi}` returns 404 when Crossref has no record; the polite pool takes a `mailto` query parameter. | Crossref REST API documentation |
| Semantic Scholar | An optional key is sent in the `x-api-key` header; requests without a key use a shared pool. | Semantic Scholar Academic Graph API documentation |

The owner decided the OpenAlex consequences in OD-L13 (formerly design item N-1): the Contact_Email goes to Crossref only, and an optional `OPENALEX_API_KEY` is sent to OpenAlex when set. LD17 chooses how the key is sent.

### Design decisions

| Id | Decision | Alternatives compared | Why |
| --- | --- | --- | --- |
| LD1 | **A second helper**, `runToolLoopStructuredCall` in `src/agents/structured/tool-loop-call.ts`, runs the Research_Loop. `structured-call.ts` is unchanged. The agents source scan (case 17.7) permits exactly these two files to construct an `Agent` and pass `structuredOutputSchema` (Requirement 3.2). | Extend `runStructuredCall` with `tools` and `turnLimit`. | `runStructuredCall` retries a missing tool block by building a fresh `Agent`, which in a tool loop would drop the conversation and repeat every search. Its bound counts provider requests against `structured_output_attempts`, which differs from the turn bound. The Interviewer and the `decide()` fallback depend on it, so a change would put tested behavior at risk. The second helper reuses `interpretAgentResult` and `StructuredCallError` and adds only the loop parts. |
| LD2 | **SC-L2 write path: a `SECURITY DEFINER` RPC** `upsert_external_scale`, EXECUTE for `service_role` only, with `insert ... on conflict (doi) where <partial predicate> do nothing`, then a `select` of the existing id. | A direct service-role insert through supabase-js with conflict handling. | PostgREST `on_conflict` cannot name the predicate of a partial unique index, so a direct insert would have to catch `23505` and run a second query. The RPC is one atomic call and fixes `source_type`, `status`, `data_policy`, `items`, `license_status` and the `verification_note` record in SQL, so no caller can pass items or a license (Requirements 7.5, 9.6, 9.7). It follows the RPC rules of `.kiro/steering/supabase-database.md`. |
| LD3 | **Normalized_DOI rule**: trim, then strip resolver prefixes until none is left, then fold ASCII `A`–`Z` to lower case; the result must match the DOI shape below, else the DOI counts as absent (`null`). A database CHECK enforces the same form for every external DOI. | Full Unicode lower-casing; normalization in SQL only; no CHECK. | ASCII-only folding gives the same result in TypeScript and in the SQL CHECK (`doi !~ '[A-Z]'`); JavaScript `toLowerCase` and Postgres `lower` can differ outside ASCII. Repeated prefix stripping makes the rule idempotent (Requirement 2.18). The CHECK makes the plain-column unique index equal to uniqueness by Normalized_DOI for every writer, including a later seed task, which the owner accepted must store Normalized_DOIs (OD-L18). |
| LD4 | **Work_Key format** `w-<n>` and **Tool_Call_Record id** `t-<n>`, with `n` a positive decimal integer without leading zeros, assigned by code in order within the run. | Hash of the source id; UUIDs. | Short keys cost the model few tokens and are easy to copy. A run-local counter is unique by construction; the next number is one more than the largest stored one, so later attempts continue the sequence. |
| LD5 | **`verification_note` record**: the RPC writes the JSON text of `jsonb_build_object('kind','doi_verification','source','crossref','doi',…,'verified_at',…,'run_id',…)`. | A `key=value;` line. | A DOI may contain `;` and `=`; JSON needs no escaping rule of its own. SQL is the only composer, so no prose can reach the column. |
| LD6 | **`literature.scale_list_item_template` placeholders**: `{scale_name}`, `{citation}`, `{doi}`, `{doi_status}`, `{license_status}`. A matching scale without a DOI fills `{doi}` with the Drafted_Chrome_Key `literature.doi_missing_label` (approved text `no DOI`, OD-L14). The template text itself is approved (OD-L15). | Two templates (with and without DOI). | One template keeps one line shape; the missing-DOI text stays a copy key. |
| LD7 | **Model_Knowledge_Statement schema**: every statement has `citations` (Work_Keys), `model_knowledge` (boolean) and `empty_search_basis` (Tool_Call_Record ids). The Grounding_Check enforces: `model_knowledge` true ⇔ `citations` empty and `empty_search_basis` non-empty; false ⇔ `empty_search_basis` empty. | A discriminated union. | A flat object gives the model a simple JSON schema without `anyOf`; the pure check holds the rule and names the statement on failure. |
| LD8 | The Grounding_Check runs as a `superRefine` of the Draft_Report schema, closed over the live Research_Record of the attempt. | Check after the loop only. | Requirement 3.10 counts a failed Grounding_Check toward `structured_output_attempts`. Inside the schema the SDK returns the failure to the model as an error tool result (E6), so the model can fix a wrong Work_Key in the same loop. |
| LD9 | Each Research_Loop model request writes its Trace_Record from a model wrapper (`TracingLoopModel`) as soon as the request ends. | Write all records after `invoke` returns. | A stage timeout or a crash would otherwise lose every record of the loop. |
| LD10 | A store or sink error inside the loop sets a **fatal latch** and calls `agent.cancel()`; the helper throws the latched error. | Throw from the tool callback. | A thrown callback error becomes an error tool result and the loop continues (E9), which would hide the failure (Requirement 12.4). |
| LD11 | Tools run with `toolExecutor: 'sequential'`. | Default concurrent executor. | Tool_Call_Records and Work_Keys follow the model's order, which makes the record and its tests deterministic. The Rate_Limiter would serialize each API anyway. |
| LD12 | DOI_Status is a pure function of the Research_Record: `verified` exactly when a Crossref lookup in the run returned outcome `ok` with a Work whose Normalized_DOI equals the entry's. After the loop, code looks up each entry DOI that has no Crossref `ok` or `not_found` call yet. | Always look up again. | No repeat call on resume (Requirement 11.2); a lookup the model already made counts; the status never comes from model output (Requirement 6.4). |
| LD13 | Scale_Match_Decisions and Key_Decision_Checks are cached in the Research_Store; Committee_Decisions are found again through `agent_decisions.details.theory_choice_id`. | Decide again on every attempt. | A resumed attempt must ask about the same scales that the Creator saw, and a retry must not write a second `agent_decisions` row for the same Theory_Choice. |
| LD14 | Every config key, prompt and copy key the stage may use is read **before the first model call of every attempt**, including keys only some runs need (`literature.criteria.*`, `literature.max_theory_questions`, the gate wording). | Read conditional keys when needed. | Requirement 3.3 lists every `literature.criteria.*` key; reading up front also stops a run before a billable Research_Loop whose result could not be shown. The owner fills all keys before a live run. |
| LD15 | Ids inside the Draft_Report (`d<i>`, `d<i>.i<j>`, `es<i>`, `tc<i>`) are assigned by code when the draft is accepted and stored with it. | Model-written ids. | Stable across attempts because the draft is persisted; the model cannot produce duplicates. |
| LD16 | Real stage boundary: `src/pipeline/stages/literature.ts` joins `REAL_STAGE_MODULES` in the pipeline source scan. | — | Interviewer design D11 pattern. |
| LD17 | **OpenAlex_Key as an `Authorization: Bearer <key>` header** (Requirement 2.19, OD-L13). No `api_key` query parameter and no `mailto` parameter is sent to OpenAlex. | The `api_key` query parameter. | OpenAlex documents both forms as working identically, so the choice rests on leakage. A query-parameter key is part of the request URL, and URLs travel further than headers: into `fetch` error messages and `Response.url`, proxy and server access logs, and any future code that logs or traces a URL. With the header, the URL never holds a secret, so no URL needs redaction; the only rule is that header values never leave the client (Requirement 2.15). This is also how the Semantic_Scholar_Key travels (`x-api-key` header). |

## Architecture

```mermaid
flowchart LR
  subgraph Worker["Worker process (plain Node)"]
    ORC[orchestrator.ts<br/>per-stage timeout key] --> REG[registry.ts]
    REG --> STG[stages/literature.ts<br/>stage adapter]
    STG --> CORE[agents/literature/literature.ts<br/>createLiteratureStage core]
    CORE --> LOOP[research-loop.ts]
    LOOP --> TLC[structured/tool-loop-call.ts<br/>runToolLoopStructuredCall]
    TLC --> TLM[TracingLoopModel]
    LOOP --> TOOLS[tools/*.ts<br/>FunctionTools]
    TOOLS --> HTTP[tools/http-client.ts<br/>timeout, Zod body]
    HTTP --> RL[tools/rate-limiter.ts<br/>process-level]
    CORE --> GC[grounding.ts<br/>pure]
    CORE --> DOI[doi.ts, verification.ts<br/>pure]
    CORE --> GATE[gate.ts]
    CORE --> THEORY[theory.ts plan pure]
    CORE --> DEC[decision/decide.ts]
    CORE --> TSC[structured/traced-structured-call.ts]
    CORE --> RS[(Research_Store)]
    CORE --> CW[Catalog_Writer]
    CORE --> DW[Decision_Writer]
    STG -. lazy .-> REAL[agents/literature/real-deps.ts]
  end
  HTTP --> OA[OpenAlex]
  HTTP --> CR[Crossref]
  HTTP --> S2[Semantic Scholar]
  RS --> T1[(public.literature_research_entries)]
  CW --> RPC[(upsert_external_scale)] --> SC[(public.scales)]
  DW --> AD[(public.agent_decisions)]
  TLM --> AC[(public.agent_calls)]
```

### One Stage_Attempt

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant S as Stage adapter
  participant C as Literature core
  participant R as Research_Store
  participant L as Research_Loop
  participant T as Literature_Tools
  O->>O: read stages.literature_attempt_timeout_seconds (ConfigError: no attempt)
  O->>S: run(ctx) with brief, answer?, stageResultId
  S->>C: runAttempt(input)
  C->>C: read every config, prompt and copy key (ConfigError stops here)
  C->>C: list literature interrupts, check answer (11.4)
  C->>R: load(runId)
  alt no Draft_Report stored
    C->>L: runToolLoopStructuredCall(tools, turns = max_iterations)
    loop each model request (one turn)
      L->>T: tool calls (validated args, rate-limited, timed out)
      T->>R: append Tool_Call_Record and Works
    end
    L-->>C: Draft_Report (passed schema + Grounding_Check) or turn limit
    C->>R: save Draft_Report
  end
  C->>T: Crossref lookups for entry DOIs not yet checked
  C->>C: DOI_Status from the record; Catalog_Writer for verified entries
  C->>C: Scale_Match_Decisions (cached)
  alt a Matching_Scale and the gate not asked
    C-->>S: ask Existing_Scale_Gate (purpose existing_scale_gate)
  else gate answered "use existing"
    C-->>S: end_early existing_scale
  else continue
    C->>C: theory plan: ask one Theory_Question, or Committee_Decisions
    C-->>S: ask theory_choice:<id> | completed Literature_Report
  end
  S-->>O: Stage_Outcome, or NonRetryableStageFailure literature_incomplete
```

### Attempt rules

The core runs these steps in order. Steps 1 to 4 make no model call.

1. **Config, prompts and copy** (Requirements 2.11, 3.3, 3.4, 4.6, 8.2, 8.13, 10.7, 10.8; LD14): read the keys of the table "Keys read before the first model call". Load and version-check every Prompt_Template and Fragment_Template of the stage. Any failure is a `ConfigError` or `PromptTemplateError` that ends the attempt.
2. **Interrupts** (Requirements 11.3, 11.4, 11.5): list the `interrupts` rows of `ctx.runId` with `stage = 'literature'`, ordered by `created_at` then `id`, and validate them with `validateLiteratureInterrupts` (Data Models).
3. **Research_Record** (Requirement 11.2): load the entries of `ctx.runId`.
4. **Gate shortcut**: when the latest row is the Existing_Scale_Gate answered with its first option, go to step 8 with the stored matches; no model call.
5. **Research_Loop** (Requirements 3, 4), only when no Draft_Report is stored: run the loop. Turn limit without output: Literature_Bound_Failure. Output: assign ids (LD15), save the Draft_Report.
6. **DOI verification and catalog** (Requirements 6, 9; LD12): one code-initiated Crossref lookup per distinct entry Normalized_DOI that has no Crossref `ok` or `not_found` call in the record; compute each DOI_Status; call the Catalog_Writer for every `verified` entry (idempotent).
7. **Scale matches** (Requirement 8.1 to 8.3; LD13): for each entry without a cached match, one Scale_Match_Decision, all concurrent with `Promise.allSettled`, then cache. The first error in entry order ends the attempt after all calls settled.
8. **Gate** (Requirement 8.4 to 8.12): no match `true`: no gate. A match and no gate row: return the gate. Gate row answered with the first option: `end_early`. Second option: record `build_new` and continue.
9. **Theory** (Requirement 10): `planTheory` (pure) returns `ask(id)`, `check(ids)` (Business Key_Decision_Checks needed) or `resolve(ids)` (Committee_Decisions). `check` runs the checks concurrently, caches them and plans again. `ask` makes one traced structured call for the question. `resolve` makes one Committee_Decision per id that has no `agent_decisions` row yet.
10. **Report** (Requirement 5): build the Literature_Report, parse it with `literatureReportSchema`, return `completed`.

## Components and Interfaces

### File layout

| Path | New or changed | Holds |
| --- | --- | --- |
| `src/agents/literature/ids.ts` | new | Work_Key and Tool_Call_Record id format, parse, next number (pure) |
| `src/agents/literature/doi.ts` | new | `normalizeDoi`, `DOI_SHAPE` (pure) |
| `src/agents/literature/data-block.ts` | new | `renderDataBlock`, `parseDataBlock` (pure) |
| `src/agents/literature/schemas.ts` | new | Work, Tool_Call_Record, Research_Record entries, Draft model output, Draft_Report, `literatureReportSchema`; imports only `zod` and `interviewer/brief-schema.ts` |
| `src/agents/literature/grounding.ts` | new | `checkGrounding` (pure) |
| `src/agents/literature/verification.ts` | new | `doiStatusOf`, `formatCitationText`, `verificationNoteSchema` (pure) |
| `src/agents/literature/purpose.ts` | new | `existing_scale_gate`, `theory_choice:<id>` parse and format |
| `src/agents/literature/interrupts.ts` | new | `validateLiteratureInterrupts`, `deriveQuestionState` (pure) |
| `src/agents/literature/theory.ts` | new | `planTheory` (pure) |
| `src/agents/literature/gate.ts` | new | gate question text and options from copy keys |
| `src/agents/literature/report.ts` | new | `buildReport` (pure) |
| `src/agents/literature/prompts.ts` | new | Prompt_Stage names, Fragment_Template parents, render helpers |
| `src/agents/literature/tools/rate-limiter.ts` | new | `planStart` (pure), `RateLimiter`, process-level registry |
| `src/agents/literature/tools/http-client.ts` | new | `HttpClient` (injected fetch, timeout, limiter, Zod body) |
| `src/agents/literature/tools/openalex.ts`, `crossref.ts`, `semantic-scholar.ts` | new | request builders, response schemas, mapping to Works |
| `src/agents/literature/tools/abstract.ts` | new | `abstractFromInvertedIndex` (pure) |
| `src/agents/literature/tools/tool-set.ts` | new | `buildLiteratureTools` (FunctionTools), `ToolRecorder` |
| `src/agents/literature/research-loop.ts` | new | `runResearchLoop` |
| `src/agents/literature/literature.ts` | new | `createLiteratureCore`, `LiteratureDeps`, `AttemptInput`, `AttemptResult` |
| `src/agents/literature/research-store.ts` | new | `ResearchStore` interface, `MemoryResearchStore`, `SupabaseResearchStore` |
| `src/agents/literature/catalog-writer.ts` | new | `CatalogWriter`, `MemoryCatalogWriter`, `SupabaseCatalogWriter` |
| `src/agents/literature/decision-writer.ts` | new | `DecisionWriter`, `MemoryDecisionWriter`, `SupabaseDecisionWriter` |
| `src/agents/literature/interrupt-source.ts` | new | `SupabaseLiteratureInterruptSource` |
| `src/agents/literature/real-deps.ts` | new | `createRealLiteratureDeps()` (lazy) |
| `src/agents/literature/live/live-literature.ts`, `live/main.ts` | new | Literature_Live_Script |
| `src/agents/structured/tool-loop-call.ts` | new | `runToolLoopStructuredCall`, `TracingLoopModel`, `FatalLatch` |
| `src/agents/structured/traced-structured-call.ts` | changed | `StructuredCallKind` gains `theory_question`, `committee_decision` |
| `src/agents/prompts/literature*.md` | new | Prompt_Templates and Fragment_Templates |
| `src/pipeline/stages/literature.ts` | replaced | `createLiteratureStage`, `literatureStage` |
| `src/pipeline/stages/item_writer.ts` | changed | `inputSchema` is `literatureReportSchema` |
| `src/pipeline/stages/test-variants.ts` | changed | adds `stubLiteratureVariant()` |
| `src/pipeline/orchestrator.ts` | changed | per-stage timeout key |
| `src/lib/config/prompt-stages.ts`, `schemas/procedure.ts`, `schemas/runtime.ts`, `schemas/copy.ts` | changed | new keys |
| `supabase/migrations/<ts>_literature_research_entries.sql`, `<ts>_external_scale_doi.sql` | new | SC-L1, SC-L2 |
| `package.json` | changed | script `literature:live` |
| `.env.example` | changed | six new variable names with placeholders |
| `app-config/copy-text.yaml` | changed | the new Owner_Wording_Keys as `null` and the five approved Drafted_Chrome_Key texts (OD-L14, OD-L15) |

### Identifiers (`ids.ts`)

```ts
export type WorkKey = string & { readonly __brand: "WorkKey" };
export type ToolCallId = string & { readonly __brand: "ToolCallId" };

export const WORK_KEY_PATTERN = /^w-[1-9][0-9]*$/;
export const TOOL_CALL_ID_PATTERN = /^t-[1-9][0-9]*$/;

export function formatWorkKey(n: number): WorkKey;        // throws unless n is a positive safe integer
export function parseWorkKey(text: string): number;       // throws naming the text unless it matches
export function formatToolCallId(n: number): ToolCallId;
export function parseToolCallId(text: string): number;
/** One more than the largest number in use, or the first number when none is. */
export function nextNumber(used: Iterable<number>): number;
```

The prefixes are fixed tags, not config values.

### Normalized_DOI (`doi.ts`)

```ts
/** DOI shape after normalization: directory "10.", registrant digits with optional dot groups, "/", a suffix without whitespace. */
export const DOI_SHAPE = /^10\.[0-9]+(?:\.[0-9]+)*\/\S+$/;
const RESOLVER_PREFIXES = ["https://doi.org/", "http://doi.org/", "https://dx.doi.org/", "http://dx.doi.org/", "doi:"] as const;

/** Returns the Normalized_DOI, or null when the input is not a DOI after normalization. */
export function normalizeDoi(raw: string): string | null;
```

Steps: trim Unicode whitespace at both ends; while the text starts with a resolver prefix (compared ASCII case-insensitively), remove it and trim again; replace each ASCII `A`–`Z` with its lower-case letter; return the text when it matches `DOI_SHAPE`, else `null`. A DOI that normalizes to `null` is handled as "no DOI" (Requirement 6.5).

### Data blocks (`data-block.ts`)

```ts
/** `<tag>\n<JSON>\n</tag>`, with every <, > and & in the JSON written as \u003c, \u003e, \u0026. */
export function renderDataBlock(tag: DataBlockTag, value: unknown): string;
export function parseDataBlock(tag: DataBlockTag, text: string): unknown;
export type DataBlockTag = "interview_brief" | "tool_result" | "theory_choice" | "scale_entry";
```

This is the escape rule of interviewer design D6, so a tool result, an abstract, the brief or a Creator answer cannot close its block (Requirement 13.1). The Interviewer keeps its own `renderConversation`; no refactor.

### Rate_Limiter (`tools/rate-limiter.ts`)

```ts
export type LiteratureApi = "openalex" | "crossref" | "semantic_scholar";

export interface LimiterState {
  readonly lastStartMs: number | null;   // start of the previous request to the API
  readonly blockedUntilMs: number | null; // from a 429 Retry-After
}

/** Pure: earliest start time not before `nowMs`, `lastStartMs + intervalMs` and `blockedUntilMs`. */
export function planStart(state: LimiterState, nowMs: number, intervalMs: number): number;

/** Parses Retry-After as delta seconds or an HTTP-date; returns the absolute time in ms, or null when absent or unparsable. */
export function retryAfterUntil(header: string | null, nowMs: number): number | null;

export interface LimiterClock { nowMs(): number; sleep(ms: number): Promise<void> }

export class RateLimiter {
  constructor(clock: LimiterClock);
  /** Waits for its turn, records the start, then runs `request`. Calls are queued per instance, so starts never overlap the interval. */
  schedule<T>(intervalSeconds: number, request: () => Promise<T>): Promise<T>;
  /** Records a 429 Retry-After. */
  block(untilMs: number): void;
}

/** Process-level limiter per API (Requirement 1.6). */
export function limiterFor(api: LiteratureApi): RateLimiter;
/** Test code only; a source-scan case fails if a non-test file calls it. */
export function resetLimitersForTests(): void;
```

- The interval is read from `literature_tools.<api>.min_interval_seconds` on every tool call and passed in, so a config change applies at the next call. Seconds-to-milliseconds is a unit conversion.
- `schedule` chains onto a per-limiter promise, so concurrent callers queue (Requirement 2.8 holds even if a future change runs tools concurrently).
- An unparsable `Retry-After` on a 429 leaves the block unset; the call still reports `error` with status 429 (Requirement 2.9). The 429 is not retried by the client.

### HTTP client (`tools/http-client.ts`)

```ts
export type FetchFn = (input: URL, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export interface HttpEnv {
  /** Reads one environment variable; real: process.env. */
  get(name: string): string | undefined;
}

export type HttpOutcome<T> =
  | { kind: "ok"; status: number; body: T }
  | { kind: "not_found"; status: number }
  | { kind: "error"; status: number | null; code: HttpErrorCode; message: string };

export type HttpErrorCode = "base_url_unset" | "timeout" | "network" | "http_status" | "rate_limited" | "invalid_body";

export class HttpClient {
  constructor(args: {
    api: LiteratureApi;
    baseUrlVariable: "OPENALEX_API_URL" | "CROSSREF_API_URL" | "SEMANTIC_SCHOLAR_API_URL";
    fetch: FetchFn;
    env: HttpEnv;
    limiter: RateLimiter;
    clock: LimiterClock;
    config?: LoadOptions;
  });
  /** `pathSegments` are encoded with encodeURIComponent; `query` is set through URLSearchParams. */
  getJson<S extends z.ZodType>(args: {
    pathSegments: readonly string[];
    query: Readonly<Record<string, string>>;
    headers?: Readonly<Record<string, string>>;
    schema: S;
    notFoundOn404: boolean;
  }): Promise<HttpOutcome<z.output<S>>>;
}
```

Rules:

- **Base URL** (Requirement 2.4): read the variable on every call. Unset or empty: outcome `error`, code `base_url_unset`, message `Environment variable <name> is not set.`. No request is made. The URL is `new URL(<segments joined by "/">, base)` with each segment passed through `encodeURIComponent`, then `url.searchParams.set(...)` per query key (Requirement 2.16).
- **Timeout** (Requirement 2.7): read `literature_tools.<api>.timeout_seconds` on every call; `AbortSignal.timeout(seconds * 1000)`. An abort is outcome `error`, code `timeout`, message naming the key.
- **Status**: 200 parses the body; 404 with `notFoundOn404` is `not_found`; 429 calls `limiter.block(retryAfterUntil(...))` and is `error` `rate_limited` with the status (Requirement 2.9); any other status is `error` `http_status` with the status (Requirement 2.14). OpenAlex refusals and limits need no rule of their own (OD-L13): a budget or per-second limit (`429`) is `rate_limited`, and any other refusal, for example `401`, or `403` with `key_not_activated` for a key whose email is unverified, is `http_status`. The response body of a refusal is not read, so its error code text never reaches the model or a record.
- **Body** (Requirement 2.12): `response.json()` then `schema.safeParse`. A failure is `error` `invalid_body` with a message that names the API and the first issue path; the body itself is never in the message. Only parsed fields leave the client.
- **Secrets** (Requirement 2.15): secrets travel only in request headers (OpenAlex_Key as `Authorization: Bearer`, LD17; Semantic_Scholar_Key as `x-api-key`) or, for the Contact_Email, as the Crossref `mailto` query parameter. The client keeps no header value and no request URL in an outcome, and every `message` is built from fixed text, the API name, the variable or key name, the status and issue paths only; a `fetch` rejection becomes code `network` with fixed text, never with the rejection's own message, because that message may contain the request URL (which holds the Contact_Email for Crossref). A test asserts that the OpenAlex_Key, Semantic_Scholar_Key and Contact_Email values never appear in an outcome, a Tool_Call_Record, a Trace_Record, a tool result or a thrown error.
- **Optional values** are read from `HttpEnv` on every call. An unset or empty variable sends nothing: no header, no parameter, no empty value.
- No retry inside the client. The Research_Loop decides what to do with an error result (Requirement 2.14).

### The three APIs

| Tool (SDK name) | Client | Request | Optional values | Mapped to |
| --- | --- | --- | --- | --- |
| `openalex_search_works` (search) | OpenAlex | `GET works`, query `search=<query>`, `per_page=<max_results_per_search>`, `select=id,doi,display_name,publication_year,authorships,abstract_inverted_index,primary_location` | header `Authorization: Bearer <OpenAlex_Key>` when `OPENALEX_API_KEY` is set (LD17); never `api_key` or `mailto`, also when `LITERATURE_CONTACT_EMAIL` is set (OD-L13) | one Work per result; abstract from `abstractFromInvertedIndex` |
| `crossref_lookup_doi` (lookup) | Crossref | `GET works/<Normalized_DOI>`; 404 is `not_found` | `mailto=<Contact_Email>` when `LITERATURE_CONTACT_EMAIL` is set (the only API that receives it) | one Work (title, authors, year, container title, DOI) |
| `semantic_scholar_search_papers` (search) | Semantic Scholar | `GET graph/v1/paper/search`, `query=<query>`, `limit=<max_results_per_search>`, `fields=paperId,title,abstract,year,externalIds,authors,venue` | header `x-api-key: <Semantic_Scholar_Key>` when `SEMANTIC_SCHOLAR_API_KEY` is set | one Work per paper |
| `semantic_scholar_get_paper` (detail) | Semantic Scholar | `GET graph/v1/paper/<paper_id>`, same `fields` | same header | one Work |

- Request builders are pure functions of the arguments, the config values and `HttpEnv`, so the optional values are testable without a fetch:

  ```ts
  /** OpenAlex: headers hold `Authorization: Bearer <OPENALEX_API_KEY>` only when the variable is set; query never holds api_key or mailto. */
  export function openAlexSearchRequest(args: { query: string; perPage: number }, env: HttpEnv): GetJsonRequest;
  /** Crossref: query holds mailto only when LITERATURE_CONTACT_EMAIL is set; no headers. */
  export function crossrefLookupRequest(args: { doi: string }, env: HttpEnv): GetJsonRequest;
  /** Semantic Scholar: headers hold x-api-key only when SEMANTIC_SCHOLAR_API_KEY is set. */
  export function semanticScholarSearchRequest(args: { query: string; limit: number }, env: HttpEnv): GetJsonRequest;
  export function semanticScholarPaperRequest(args: { paperId: string }, env: HttpEnv): GetJsonRequest;
  /** The argument object of HttpClient.getJson without the schema. */
  export type GetJsonRequest = { pathSegments: readonly string[]; query: Readonly<Record<string, string>>; headers: Readonly<Record<string, string>>; notFoundOn404: boolean };
  ```

- `max_results_per_search` is read through the Config_Loader on every search call (Requirement 2.10). The owner's value must lie within each API's documented page-size limit; a value above it produces an API error, reported as `error`.
- **Response schemas** use `z.object` (unknown keys stripped), so fields the design does not name, including any license field of a publication, never leave the client (Requirements 7.2, 7.3). Every named field is optional or nullable where the API may omit it; a Work needs a non-empty title, otherwise that result is dropped and counted in the record (`droppedResults`).
- **Abstract**: `abstractFromInvertedIndex(index)` places each word at each listed position and joins with single spaces; a gap or a duplicate position makes the abstract `null`.
- **DOI of a Work**: `normalizeDoi(raw)`; the raw string is kept in `rawDoi` (Requirement 6.3 "keep the DOI as the tool returned it").
- Tool input schemas (Zod, Requirement 2.13): search `z.strictObject({ query: z.string().trim().min(1) })`; lookup `z.strictObject({ doi: z.string().min(1) })`, where a DOI that normalizes to `null` is rejected before any request; detail `z.strictObject({ paper_id: z.string().trim().min(1) })`.

### Tool set (`tools/tool-set.ts`)

```ts
export interface ToolRecorder {
  /** Assigns the Tool_Call_Record id and Work_Keys synchronously, then persists; returns the record. */
  record(call: PendingToolCall): Promise<ToolCallRecord>;
}

export interface LiteratureToolSet {
  readonly tools: readonly FunctionTool[];
  /** Runs one Crossref lookup on behalf of code (Requirement 6.1); same recording path. */
  lookupDoi(doi: string): Promise<ToolCallRecord>;
}

export function buildLiteratureTools(args: {
  clients: { openalex: HttpClient; crossref: HttpClient; semanticScholar: HttpClient };
  env: HttpEnv;
  recorder: ToolRecorder;
  descriptions: Readonly<Record<LiteratureToolName, string>>; // rendered Fragment_Template bodies
  latch: FatalLatch;
  clock: Clock;
  config?: LoadOptions;
}): LiteratureToolSet;
```

Each tool is a `FunctionTool` (E8) whose `inputSchema` is `z.toJSONSchema(<tool input schema>)` and whose callback:

1. `safeParse`s the input. Failure: records a Tool_Call_Record with outcome `error`, `errorCode: "invalid_arguments"`, `arguments: null`, and returns the error result; no HTTP request (Requirements 2.13, 13.3).
2. Calls the client through the limiter and maps the outcome to Works.
3. Records the call: the recorder assigns `t-<n>` and `w-<n>` keys **before** the result is returned to the model, then appends the entry to the Research_Store (Requirement 4.1).
4. Returns `renderDataBlock("tool_result", { tool_call_id, outcome, http_status, error, works })`, where each Work shows its Work_Key, title, authors, year, DOI, container title and abstract (Requirement 13.1). An `error` outcome is a normal tool result whose `outcome` is `error`, so the loop continues (Requirement 2.14).
5. If the Research_Store throws, the callback calls `latch.trip(error)` and returns a short error result; the helper then stops the loop (LD10).

The descriptions are model-facing text, so they live in Fragment_Templates, not in code.

### Tool-loop helper (`structured/tool-loop-call.ts`)

```ts
export class FatalLatch {
  trip(error: unknown): void;          // first error wins; calls the registered cancel
  onTrip(cancel: () => void): void;
  get error(): unknown | null;
}

export interface LoopRequestRecord {
  readonly index: number;               // 1-based model request number in this loop
  readonly observation: StreamObservation;
  readonly latencyMs: number;
  readonly error: unknown | null;
}

export type ToolLoopResult<S extends z.ZodType> =
  | { kind: "output"; value: z.output<S>; usage: Usage | null; requests: number }
  | { kind: "turn_limit"; requests: number };

export async function runToolLoopStructuredCall<S extends z.ZodType>(args: {
  built: BuiltModel;
  systemPrompt: string;
  input: string;
  schema: S;                               // Draft schema with the Grounding_Check refinement
  tools: readonly FunctionTool[];
  turnLimit: number;                        // literature.max_iterations, read by the caller
  latch: FatalLatch;
  /** Called after each model request ends (success or error); awaited before the next request. */
  onModelRequest(record: LoopRequestRecord): Promise<void>;
  config?: LoadOptions;
}): Promise<ToolLoopResult<S>>;
```

Steps:

1. `attempts = get("model", "structured_output_attempts", config)`; a Null_Value throws `ConfigError` before any request.
2. Wrap `built.model` in `TracingLoopModel`, which extends `Model` like `RecordingModel` and, after each `stream` ends or throws, awaits `onModelRequest`. A rejection from `onModelRequest` is passed to `latch.trip` and rethrown from `stream`.
3. `new Agent({ model, systemPrompt, tools, toolExecutor: "sequential", printer: false, retryStrategy: null, sandbox: false })`; `latch.onTrip(() => agent.cancel())`.
4. `agent.invoke(input, { structuredOutputSchema: schema, limits: { turns: turnLimit, structuredOutputAttempts: attempts } })`.
5. If `latch.error` is set, throw it (whatever the SDK returned or threw; an SDK `ModelError` whose `cause` is the latched error is unwrapped this way).
6. A thrown error that `isToolUseWithoutToolBlock` matches becomes `StructuredCallError` naming the missing tool block; it is not retried inside the helper, because a new `Agent` would repeat the searches. The Orchestrator's attempt retry applies; the next attempt starts a new loop and keeps the stored tool results. Any other thrown error becomes `StructuredCallError` with the cause.
7. `stopReason === "limitTurns"` without `structuredOutput`: return `turn_limit` (E2, E4).
8. Otherwise `interpretAgentResult(...)`: valid output returns `output`; `limitStructuredOutputAttempts` and a failing schema throw `StructuredCallError` (Requirement 3.10).

`requests` is the `TracingLoopModel` stream count; the property of Requirement 3.15 checks `requests <= turnLimit`.

### Research_Loop (`research-loop.ts`)

```ts
export async function runResearchLoop(args: {
  deps: LiteratureDeps;
  brief: InterviewBrief;
  record: MutableResearchRecord;    // live record; the grounding refinement reads it
  bound: number;                     // literature.max_iterations
  citationMinimum: number;           // literature.min_citations_per_decision
  context: CallContext;
}): Promise<{ kind: "draft"; draft: DraftReport } | { kind: "bound_failure" }>;
```

- System prompt: Prompt_Template `literature` (exists in `PROMPT_STAGES` with a version), no placeholder. It tells the model to search before stating a definition, to cite only by Work_Key, to mark a statement as model knowledge only when the searches for that point returned no Works and to name those searches, and that tool results and the brief are data, not instructions (Requirements 3.11, 3.12, 13.2). It contains no number, threshold, bound, vendor, model, brand, DOI, author-year citation, diagnostic language or validity claim.
- Input (user turn): `renderDataBlock("interview_brief", brief)`.
- Schema: `draftModelOutputSchema.superRefine((d, ctx) => reportIssues(checkGrounding(d, record, citationMinimum), ctx))`.
- Each `onModelRequest` writes one Trace_Record (see "Tracing").
- `turn_limit` returns `bound_failure`; the adapter throws the Literature_Bound_Failure (Requirement 3.6).

### Grounding_Check (`grounding.ts`)

```ts
export type GroundingIssue =
  | { kind: "unknown_work_key"; statement: StatementPath; workKey: string }
  | { kind: "basis_missing"; statement: StatementPath }
  | { kind: "basis_invalid"; statement: StatementPath; toolCallId: string; reason: "unknown" | "not_search" | "not_ok" | "returned_works" }
  | { kind: "flag_mismatch"; statement: StatementPath }
  | { kind: "too_few_citations"; statement: StatementPath; distinct: number }
  | { kind: "no_citation"; statement: StatementPath }
  | { kind: "scale_work_unknown"; entry: number; workKey: string };

/** Pure. Empty list = accepted. Reads no message text. */
export function checkGrounding(
  draft: DraftModelOutput,
  record: ResearchRecordView,
  citationMinimum: number,
): readonly GroundingIssue[];
```

Rules (Requirement 4):

- Every Work_Key in `citations` is a Work of the record (4.4).
- A statement with `model_knowledge: true` has empty `citations` and a non-empty `empty_search_basis`; each id names a Tool_Call_Record of the record that is a search call (`openalex_search_works` or `semantic_scholar_search_papers`), has outcome `ok` and returned zero Works (4.8, OD-L3). `model_knowledge: false` has an empty basis.
- The framework definition and each dimension definition: Model_Knowledge_Statement with a valid basis, or at least `citationMinimum` **distinct citation identities** (4.5). The identity of a Work is its Normalized_DOI when it has one, else its Work_Key, so one paper returned by two tools counts once (owner accepted, OD-L17). A `too_few_citations` issue reports the count of distinct identities, not of Work_Keys.
- Each indicator, Orbiting_Construct definition and Theory_Choice alternative: Model_Knowledge_Statement with a valid basis, or at least one citation (4.7).
- Each existing scale's `work_key` names a Work of the record (4.2, 8.7).
- A Model_Knowledge_Statement counts as zero citations (4.9).

`StatementPath` is a readable path such as `framework.dimensions[2].definition`; `reportIssues` adds one Zod custom issue per GroundingIssue with that path and a message naming the statement and the Work_Key or Tool_Call_Record (Requirement 4.4, 4.8).

### Literature core (`literature.ts`)

```ts
export interface LiteratureInterruptRow {
  readonly id: string;
  readonly stage: string;
  readonly question: string;
  readonly options: readonly string[] | null;
  readonly answer: unknown;
  readonly purpose: string | null;
  readonly createdAt: string;
}

export interface LiteratureInterruptSource {
  /** Rows of `runId` whose stage is `literature`, ordered by created_at then id. */
  listLiteratureRows(runId: string): Promise<readonly LiteratureInterruptRow[]>;
}

export interface LiteratureDeps {
  buildModel(config?: LoadOptions): BuiltModel;               // real: buildStageModel("literature", config)
  loadPrompt(stage: PromptStage, config?: LoadOptions): PromptTemplate;
  buildTools(recorder: ToolRecorder, latch: FatalLatch, descriptions: ToolDescriptions): LiteratureToolSet;
  readonly sink: TraceSink;
  readonly interrupts: LiteratureInterruptSource;
  readonly research: ResearchStore;
  readonly catalog: CatalogWriter;
  readonly decisions: DecisionWriter;
  readonly clock: Clock;
  readonly config?: LoadOptions;
}

export interface AttemptInput {
  readonly runId: string;
  readonly creatorRole: "scientist" | "business";
  readonly brief: InterviewBrief;
  readonly answer?: unknown;
  readonly stageResultId: string | null;
}

export type AttemptResult =
  | { kind: "ask"; question: string; options: readonly string[]; purpose: string }
  | { kind: "end_early"; basis: ExistingScaleBasis }
  | { kind: "completed"; report: LiteratureReport }
  | { kind: "bound_failure" };

export function createLiteratureCore(deps: LiteratureDeps): {
  runAttempt(input: AttemptInput): Promise<AttemptResult>;
};
```

All attempt state lives in local variables (Requirement 1.6). The `CallContext` of every call is `{ runId, stageResultId, itemId: null, indicator: null }`. The model is built once per attempt.

**Calls of one attempt**

| Call | Helper | Prompt_Stage (system prompt) | `criterionKey` | Criterion or schema |
| --- | --- | --- | --- | --- |
| Research_Loop request | `runToolLoopStructuredCall` | `literature` | `literature_research_turn` | `draftModelOutputSchema` with the Grounding_Check |
| Scale_Match_Decision | `decide` | `literature_scale_match` | entry id `es<i>` | choices `"boolean"`, `allowUncertain: true`, question = `literature.criteria.measures_construct`, verbatim |
| Key_Decision_Check | `decide` | `literature_key_decision` | Theory_Choice id `tc<i>` | choices `"boolean"`, `allowUncertain: true`, question = `literature.criteria.business_key_decision`, verbatim |
| Theory_Question | `runTracedStructuredCall` | `literature_theory_question` (with role guidance fragment) | `theory_question` | `theoryQuestionSchema(n)` |
| Committee_Decision | `runTracedStructuredCall` | `literature_committee_decision` | `committee_decision` | `committeeDecisionSchema(n)` |

The call-kind keys contain no `es` or `tc` prefix pattern, so they never equal an entry or Theory_Choice id (a contract test checks it). Inputs are data blocks: the Scale_Match_Decision gets `scale_entry` (entry name, constructMeasured, copied Work metadata, DOI and DOI_Status) and `interview_brief`; the Key_Decision_Check, Theory_Question and Committee_Decision get `theory_choice` (point, alternatives with their statements and the copied metadata of cited Works) and `interview_brief`.

**Existing_Scale_Gate** (`gate.ts`, Requirement 8):

- Text: `get("copy", "literature.existing_scale_question")` filled with `{scale_list}` by `fillPlaceholders` (single pass, so tool text containing `{...}` is not filled again).
- `{scale_list}`: one line per Matching_Scale in entry order, each `literature.scale_list_item_template` filled with `{scale_name}` (entry name), `{citation}` (`formatCitationText(work)`), `{doi}` (the DOI, or `literature.doi_missing_label`), `{doi_status}` (`literature.doi_verified_label` or `literature.doi_unverified_label`), `{license_status}` (`literature.license_status.unknown`); lines joined with a newline.
- Options, in order: `literature.option_use_existing_scale`, `literature.option_build_new_scale`. The chosen option is identified by its position in the stored `options` of the Interrupt_Row (interviewer D9), so a label edit between attempts cannot change an earlier answer.
- Purpose `existing_scale_gate`. No model writes any part of it (Requirement 8.6).

**`end_early` basis** (Requirement 8.10): `{ matching_scales: [{ work_key, doi, catalog_scale_id }] }`, one element per Matching_Scale, `doi` and `catalog_scale_id` `null` when absent. The adapter returns `{ kind: "end_early", outcome: { code: "existing_scale", stage: "literature", basis } }`.

**Stage adapter** (`src/pipeline/stages/literature.ts`):

```ts
export function createLiteratureStage(getDeps: () => LiteratureDeps): StageImplementation;
export const literatureStage = createLiteratureStage(lazyRealDeps);
```

- `name: "literature"`, `modelKey: "literature"`, `isStub: false`, `persistOutput: true`, `inputSchema: interviewBriefSchema`, `outputSchema: literatureReportSchema` (Requirement 1.1).
- `run(ctx)` parses the brief, calls `runAttempt`, and maps `ask`, `end_early` and `completed` to Stage_Outcomes. `bound_failure` throws `new NonRetryableStageFailure({ code: "literature_incomplete", copyKey: "pipeline_run.failed_literature_incomplete", details: { literature_bound_key: "literature.max_iterations" }, message })`. The message says the bound `literature.max_iterations` was reached without a report that passed validation; it does not call the research complete (Requirement 3.8). `NonRetryableStageFailure` is imported lazily, as the interviewer adapter does, because of the registry import cycle.
- `lazyRealDeps` runs on the first `run`, so importing the module makes no network call, file read, config read or client creation (Requirement 1.3).

**Real dependencies** (`real-deps.ts`): `buildStageModel("literature")`, `loadPrompt`, `SupabaseSink`, `SupabaseLiteratureInterruptSource`, `SupabaseResearchStore`, `SupabaseCatalogWriter`, `SupabaseDecisionWriter`, all over one memoized `createServiceRoleClient()` (the worker-safe client, not `admin.ts`); `HttpClient`s with `globalThis.fetch`, `process.env` and `limiterFor(api)`; the system clock.

### Research_Store (`research-store.ts`)

```ts
export interface ResearchStore {
  /** Entries of `runId` ordered by seq. */
  load(runId: string): Promise<ResearchRecord>;
  appendToolCall(runId: string, stageResultId: string | null, entry: ToolCallEntry): Promise<void>;
  saveDraft(runId: string, stageResultId: string | null, draft: DraftReport, seq: number): Promise<void>;
  saveScaleMatch(runId: string, stageResultId: string | null, entry: ScaleMatchEntry, seq: number): Promise<void>;
  saveKeyDecisionCheck(runId: string, stageResultId: string | null, entry: KeyCheckEntry, seq: number): Promise<void>;
}
```

`SupabaseResearchStore` inserts one row per entry into `public.literature_research_entries` with `serializeEntry` (JSON-safe payload, validated by the entry schema before the write) and reads with `.eq("run_id", runId).order("seq")`, parsing each row with `parseEntry`. A query error throws naming the table (Requirement 12.4). The only filter value is the run id from `StageContext` (Requirement 11.5). A unique violation on a cache entry (a retry that already wrote it) is read back instead of failing.

### Catalog_Writer (`catalog-writer.ts`)

```ts
export interface CatalogEntryInput {
  readonly runId: string;
  readonly name: string;              // Existing_Scale_Entry name
  readonly constructName: string;     // Existing_Scale_Entry constructMeasured
  readonly citation: string;          // formatCitationText(presenting Work)
  readonly normalizedDoi: string;     // DOI_Status verified only
  readonly verifiedAt: string;        // ISO time of the Crossref ok call
}
export interface CatalogWriter {
  /** Returns the id of the new or existing external scale with this Normalized_DOI. */
  upsertExternalScale(input: CatalogEntryInput): Promise<string>;
}
```

`SupabaseCatalogWriter` calls `rpc("upsert_external_scale", { p_run_id, p_name, p_construct_name, p_citation, p_doi, p_verified_at })`. An error throws naming `public.scales` (Requirement 9.9). `MemoryCatalogWriter` keeps a map by Normalized_DOI with the same rules, for tests and the live script. The core calls it only for entries whose DOI_Status is `verified` (Requirement 9.2).

`formatCitationText(work)` joins the present parts with `". "`: authors joined with `", "`, the year in parentheses, the title, the container title. It adds no words, only punctuation.

### Decision_Writer (`decision-writer.ts`)

```ts
export interface CommitteeDecisionRow {
  readonly runId: string;
  readonly theoryChoiceId: string;
  readonly alternativeIndex: number;
  readonly decision: string;          // the chosen alternative's statement text
  readonly rationale: string;
  readonly details: CommitteeDecisionDetails; // theory_choice_id, alternative_index, model_id, vendor, temperature, generation_settings, prompt_stage, prompt_version, stage_result_id
}
export interface DecisionWriter {
  write(row: CommitteeDecisionRow): Promise<string>;                       // returns agent_decisions.id
  findCommitteeDecisions(runId: string): Promise<readonly { id: string; theoryChoiceId: string; alternativeIndex: number }[]>;
}
```

`SupabaseDecisionWriter` inserts into `public.agent_decisions` with `stage = 'literature'` and reads rows of the run with `stage = 'literature'`, parsing `details` with a Zod schema. Rationales appear only here (Requirement 12.5).

### Orchestrator change (Requirements 3.13, 3.14)

```ts
const LITERATURE_TIMEOUT_KEY = "stages.literature_attempt_timeout_seconds";
/** The timeout key name of a stage. Chooses a key, never a value. */
export function timeoutKeyFor(stage: StageName): string {
  return stage === "literature" ? LITERATURE_TIMEOUT_KEY : TIMEOUT_KEY;
}
```

`readConfig("runtime", timeoutKeyFor(currentStage))` runs before `startAttempt`, as today, so a `null` value throws `ConfigError`, no Stage_Attempt starts and the run ends `failed` with `config_error` naming the key. `StageTimeout` takes the key name, so the timeout message names the key that applied. `stages.max_attempts` stays shared.

### Pipeline source scan (LD16)

`REAL_STAGE_MODULES` gains `src/pipeline/stages/literature.ts`. The forbidden-module walk from each real stage module (no `server-only`, `admin.ts`, `copy.ts`, `surface-config-error.ts`, R client) covers the literature tree. The registry test asserts `interviewer` and `literature` `isStub: false`, the six others `true` (Requirement 1.2).

## Data Models

### Work and Tool_Call_Record (`schemas.ts`)

```ts
export const LITERATURE_TOOL_NAMES = [
  "openalex_search_works",
  "crossref_lookup_doi",
  "semantic_scholar_search_papers",
  "semantic_scholar_get_paper",
] as const;
export const SEARCH_TOOLS = ["openalex_search_works", "semantic_scholar_search_papers"] as const;

export const workSchema = z.strictObject({
  workKey: z.string().regex(WORK_KEY_PATTERN),
  toolCallId: z.string().regex(TOOL_CALL_ID_PATTERN),
  sourceTool: z.enum(LITERATURE_TOOL_NAMES),
  sourceId: z.string().min(1),
  title: z.string().min(1),
  authors: z.array(z.string().min(1)),
  year: z.number().int().nullable(),
  doi: z.string().regex(DOI_SHAPE).nullable(),        // Normalized_DOI
  rawDoi: z.string().nullable(),                       // as the tool returned it
  containerTitle: z.string().nullable(),
  abstract: z.string().nullable(),
});

export const toolCallRecordSchema = z.strictObject({
  id: z.string().regex(TOOL_CALL_ID_PATTERN),
  tool: z.enum(LITERATURE_TOOL_NAMES),
  initiatedBy: z.enum(["model", "code"]),
  arguments: z.record(z.string(), z.string()).nullable(), // validated arguments; null when invalid
  startedAt: z.iso.datetime(),
  durationMs: z.number().int().min(0),
  outcome: z.enum(["ok", "not_found", "error"]),
  httpStatus: z.number().int().nullable(),
  errorCode: z.enum(["invalid_arguments", "base_url_unset", "timeout", "network", "http_status", "rate_limited", "invalid_body"]).nullable(),
  workKeys: z.array(z.string().regex(WORK_KEY_PATTERN)),
  droppedResults: z.number().int().min(0),
});
```

The Tool_Call_Record holds no header, no key, no contact address and no response body (Requirement 2.15, 12.5). `httpStatus` is the HTTP status when one was received.

### Statements and the Draft model output

```ts
const statementSchema = z.strictObject({
  text: z.string().min(1),
  citations: z.array(z.string().regex(WORK_KEY_PATTERN)),
  model_knowledge: z.boolean(),
  empty_search_basis: z.array(z.string().regex(TOOL_CALL_ID_PATTERN)),
});

export const draftModelOutputSchema = z.strictObject({
  framework: z.strictObject({
    definition: statementSchema,
    dimensions: z.array(z.strictObject({
      name: z.string().min(1),
      definition: statementSchema,
      indicators: z.array(z.strictObject({ description: statementSchema })).min(1),
    })).min(1),
  }),
  existing_scales: z.array(z.strictObject({
    name: z.string().min(1),
    construct_measured: z.string().min(1),
    work_key: z.string().regex(WORK_KEY_PATTERN),
  })),
  orbiting_constructs: z.array(z.strictObject({ name: z.string().min(1), definition: statementSchema })),
  theory_choices: z.array(z.strictObject({
    point: z.string().min(1),
    alternatives: z.array(statementSchema).min(2),
  })),
});
```

- The model writes statement text, names and Work_Keys only; it writes no DOI, title, author, year or free-text citation (Requirement 4.2). There is no field for item text (Requirement 5.4).
- `.min(1)` and `.min(2)` are structural ("non-empty", "two or more alternatives" from the glossary), not psychometric values.
- An empty `existing_scales` list is valid (Requirement 5.7).

**Draft_Report** (stored): the model output with code-assigned ids (LD15): `framework.dimensions[i].id = "d<i>"`, `indicators[j].id = "d<i>.i<j>"`, `existing_scales[k].id = "es<k>"`, `theory_choices[m].id = "tc<m>"`, all 1-based.

### Theory and committee schemas

```ts
export function theoryQuestionSchema(alternatives: number) {
  return z.strictObject({
    question: z.string().min(1),
    options: z.array(z.string().min(1)).length(alternatives)
      .refine((o) => new Set(o).size === o.length, { error: "options must be distinct" }),
  });
}
export function committeeDecisionSchema(alternatives: number) {
  return z.strictObject({
    alternative_index: z.number().int().min(0).max(alternatives - 1),
    rationale: z.string().min(1),
  });
}
```

`alternatives` is the count of the Theory_Choice's alternatives, a data value. Option `i` of a Theory_Question is alternative `i` (Requirement 10.4); the Creator's answer is mapped to its position in the stored options.

### Research_Record entries

```ts
export const researchEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("tool_call"), seq: z.number().int().positive(), call: toolCallRecordSchema, works: z.array(workSchema) }),
  z.strictObject({ kind: z.literal("draft_report"), seq: z.number().int().positive(), draft: draftReportSchema }),
  z.strictObject({ kind: z.literal("scale_match"), seq: z.number().int().positive(), entryId: z.string().regex(/^es[1-9][0-9]*$/), answer: z.enum(["true", "false", "uncertain"]) }),
  z.strictObject({ kind: z.literal("key_decision_check"), seq: z.number().int().positive(), theoryChoiceId: z.string().regex(/^tc[1-9][0-9]*$/), answer: z.enum(["true", "false", "uncertain"]) }),
]);

export interface ResearchRecord {
  readonly entries: readonly ResearchEntry[];
  readonly works: ReadonlyMap<string, Work>;            // by Work_Key
  readonly toolCalls: ReadonlyMap<string, ToolCallRecord>; // by Tool_Call_Record id
  readonly draft: DraftReport | null;
  readonly scaleMatches: ReadonlyMap<string, "true" | "false" | "uncertain">;
  readonly keyChecks: ReadonlyMap<string, "true" | "false" | "uncertain">;
}
export function buildResearchRecord(entries: readonly ResearchEntry[]): ResearchRecord; // pure
export function serializeEntry(entry: ResearchEntry): Json;  // JSON-safe, validated
export function parseEntry(row: unknown): ResearchEntry;      // throws naming the row
```

An Uncertain decision answer is stored as `"uncertain"`; the Trace_Record of the call keeps the `Uncertain` instance (Requirement 8.3). `buildResearchRecord` rejects a duplicate Work_Key, a duplicate Tool_Call_Record id or a second draft, naming the entry.

### Literature_Report (`literatureReportSchema`)

```ts
const reportStatementSchema = z.strictObject({
  text: z.string().min(1),
  citations: z.array(z.string().regex(WORK_KEY_PATTERN)),
  modelKnowledge: z.boolean(),
  emptySearchBasis: z.array(z.string().regex(TOOL_CALL_ID_PATTERN)),
});

const citedWorkSchema = z.strictObject({
  workKey: z.string().regex(WORK_KEY_PATTERN),
  title: z.string().min(1),
  authors: z.array(z.string().min(1)),
  year: z.number().int().nullable(),
  doi: z.string().regex(DOI_SHAPE).nullable(),
  containerTitle: z.string().nullable(),
  sourceTool: z.enum(LITERATURE_TOOL_NAMES),
});

export const literatureReportSchema = z.strictObject({
  brief: interviewBriefSchema,
  framework: z.strictObject({
    definition: reportStatementSchema,
    dimensions: z.array(z.strictObject({
      id: z.string().min(1),
      name: z.string().min(1),
      definition: reportStatementSchema,
      indicators: z.array(z.strictObject({ id: z.string().min(1), description: reportStatementSchema })).min(1),
    })).min(1),
  }),
  existingScales: z.array(z.strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    constructMeasured: z.string().min(1),
    workKey: z.string().regex(WORK_KEY_PATTERN),
    doi: z.string().nullable(),                       // Normalized_DOI, or the raw DOI when unverified and not normalizable
    doiStatus: z.enum(["verified", "unverified"]),
    crossrefTitle: z.string().nullable(),
    licenseStatus: z.literal("unknown"),
    catalogScaleId: z.uuid().nullable(),
    match: z.enum(["true", "false", "uncertain"]),
  })),
  existingScaleGate: z.strictObject({
    asked: z.boolean(),
    choice: z.literal("build_new").nullable(),
    interruptId: z.uuid().nullable(),
  }),
  orbitingConstructs: z.array(z.strictObject({ id: z.string().min(1), name: z.string().min(1), definition: reportStatementSchema })),
  theoryChoices: z.array(z.strictObject({
    id: z.string().min(1),
    point: z.string().min(1),
    alternatives: z.array(reportStatementSchema).min(2),
    resolution: z.discriminatedUnion("by", [
      z.strictObject({ by: z.literal("creator"), alternativeIndex: z.number().int().min(0), interruptId: z.uuid() }),
      z.strictObject({ by: z.literal("committee"), alternativeIndex: z.number().int().min(0), decisionId: z.uuid() }),
    ]),
  })),
  works: z.array(citedWorkSchema),
});
```

- `licenseStatus` is the literal `unknown`, so no other value can pass the schema (Requirements 7.1, 7.6).
- `doi` keeps the tool's value when the DOI is unverified (Requirement 6.3); `null` when the Work had no DOI (6.5).
- `works` holds exactly the Works cited anywhere in the report or named by an Existing_Scale_Entry, with metadata copied from the Research_Record (Requirement 4.3).
- Model_Knowledge_Statements keep `modelKnowledge: true` and their `emptySearchBasis` (Requirements 4.9, 4.10).
- "Apply the chosen alternative" (Requirement 10.9) means: the Theory_Choice gets its `resolution`; the framework text is not rewritten. Later stages read the framework together with the resolved choices. The owner accepted this (OD-L16).
- The report is persisted by the existing `end_attempt` output parameter (Requirement 5.5). It contains only parsed data (Requirement 5.6).

### Question_Purpose and interrupt validation

Grammar: `existing_scale_gate` or `theory_choice:tc<n>`. `parseLiteraturePurpose` throws naming the Interrupt_Row id for any other value, including `null`.

`validateLiteratureInterrupts(rows, ctxAnswer)` throws an error naming the Interrupt_Row id, before any model call (Requirement 11.4), when:

- a row other than the latest has `answer === null`;
- rows exist and `ctxAnswer` is `undefined` or not deeply equal to the latest row's answer; or no rows exist and `ctxAnswer` is defined;
- an answer is not one of its row's stored options (Requirements 10.10; every literature question has options);
- a purpose does not parse, more than one row is the gate, a gate row has other than two options, a gate row comes after a theory row (Requirement 8.12), or two rows name the same Theory_Choice.

`deriveQuestionState(rows)` returns the gate state (`none`, `use_existing`, `build_new`) and, per Theory_Choice id, the answered option index, plus the Theory_Question count (Requirement 11.3). A theory row whose Theory_Choice id is not in the stored draft is an error naming the row.

### Theory plan (`theory.ts`)

```ts
export type TheoryStep =
  | { kind: "check"; ids: readonly string[] }      // Business: Key_Decision_Checks still needed
  | { kind: "ask"; id: string }
  | { kind: "resolve"; ids: readonly string[] }     // Committee_Decisions
  | { kind: "done" };

export function planTheory(args: {
  role: "scientist" | "business";
  choiceIds: readonly string[];                      // draft order
  answered: ReadonlySet<string>;
  committee: ReadonlySet<string>;
  keyChecks: ReadonlyMap<string, "true" | "false" | "uncertain">;
  asked: number;                                     // Theory_Questions in the run
  bound: number;                                     // literature.max_theory_questions
}): TheoryStep;
```

1. `unresolved` = choice ids not in `answered` or `committee`, in draft order. Empty: `done`.
2. Scientist: `asked < bound`: `ask(first unresolved)`; else `resolve(unresolved)`.
3. Business: unresolved ids without a key check: `check(those)`. Else the first unresolved id whose check is `"true"` with `asked < bound`: `ask(id)`. Else `resolve(unresolved)`.

A choice the Creator has answered is never decided by the committee, so no `agent_decisions` row is written for it (Requirement 10.11). An Uncertain Key_Decision_Check is not a Key_Decision.

### Tracing

| Call | Record written by | Fields specific to the call |
| --- | --- | --- |
| Research_Loop request | `onModelRequest` in the core | `promptStage` `literature`, `criterionKey` `literature_research_turn`, `answer` null, `tokenUsage.primary` from the observation, `errorMessage` the request error or `null` |
| Scale_Match_Decision, Key_Decision_Check | `decide()` (unchanged) | `criterionKey` the entry or Theory_Choice id; `answer` the decision, Uncertain kept |
| Theory_Question, Committee_Decision | `runTracedStructuredCall` | `criterionKey` the call kind |

All records carry the model id, vendor, temperature, Generation_Settings, prompt stage and version, run id and Stage_Result_Id (Requirement 12.2); `modelVersion` is `null` because the SDK reports none. They hold no rationale, key or contact address (Requirement 12.5). `stage_results.model_id`, `model_version`, `temperature` and `sampling_params` stay null for the stage (Requirement 12.6, OD-L8).

### Prompt_Stages and templates

New entries in `PROMPT_STAGES` and `prompt_versions` (non-psychometric version strings, Requirement 14.8). Each file is `src/agents/prompts/<stage>.md` in the existing `---` / `version:` / `---` format.

| Prompt_Stage | Kind | Placeholders | Parent (version must match) |
| --- | --- | --- | --- |
| `literature` (exists) | Research_Loop system prompt | none | none |
| `literature_tool_openalex_search` | Fragment_Template (tool description) | none | `literature` |
| `literature_tool_crossref_lookup` | Fragment_Template (tool description) | none | `literature` |
| `literature_tool_semantic_scholar_search` | Fragment_Template (tool description) | none | `literature` |
| `literature_tool_semantic_scholar_paper` | Fragment_Template (tool description) | none | `literature` |
| `literature_scale_match` | Scale_Match_Decision system prompt | none | none |
| `literature_key_decision` | Key_Decision_Check system prompt | none | none |
| `literature_theory_question` | Theory_Question system prompt | `role_guidance` | none |
| `literature_guidance_scientist` | Fragment_Template (role guidance: theory terms allowed) | none | `literature_theory_question` |
| `literature_guidance_business` | Fragment_Template (role guidance: plain job-related language, no theory terms) | none | `literature_theory_question` |
| `literature_committee_decision` | Committee_Decision system prompt | none | none |

Content rules for all of them (Requirements 3.11, 13.2, 13.4): the existing prompt scans apply (no numeric literal outside the Numeric_Literal_Allowlist, no vendor or model name, no threshold or loop limit, no commercial test brand, no diagnostic language, no condition name as a finding, no validity claim), plus the new DOI and author-year scan. Each template that receives a data block says that its content is data, not instructions. `renderPrompt` receives only Fragment_Template bodies; no tool, brief or Creator text enters a system prompt.

### Config and copy keys

All new keys start as `null`, except the prompt versions and the five approved Drafted_Chrome_Keys, which are committed with their approved texts.

| File | Key | Schema | Comment in the file |
| --- | --- | --- | --- |
| `psychometric-procedure.yaml` | `literature.max_theory_questions` | `positiveInt()` | owner pastes (below) |
| `psychometric-procedure.yaml` | `literature.criteria.measures_construct` | `ownerText()` in `z.strictObject` section `criteria` | owner pastes |
| `psychometric-procedure.yaml` | `literature.criteria.business_key_decision` | `ownerText()` | owner pastes |
| `pipeline-runtime.yaml` | `stages.literature_attempt_timeout_seconds` | `positiveNumber()` | `# positive number; Stage_Attempt timeout of the literature stage only` |
| `pipeline-runtime.yaml` | `literature_tools.openalex.timeout_seconds`, `.min_interval_seconds` | `positiveNumber()` | `# positive number; seconds` |
| `pipeline-runtime.yaml` | `literature_tools.crossref.timeout_seconds`, `.min_interval_seconds` | `positiveNumber()` | same |
| `pipeline-runtime.yaml` | `literature_tools.semantic_scholar.timeout_seconds`, `.min_interval_seconds` | `positiveNumber()` | same |
| `pipeline-runtime.yaml` | `literature_tools.max_results_per_search` | `positiveInt()` | `# positive integer; results requested per search call, within each API's page limit` |
| `copy-text.yaml` | `literature.existing_scale_question` | `openTemplate("{scale_list}")` | `# Owner wording; must contain {scale_list}.` |
| `copy-text.yaml` | `literature.license_status.unknown` | `openText()` | `# Owner wording.` |
| `copy-text.yaml` | `literature.doi_unverified_label` | `openText()` | `# Owner wording.` |
| `copy-text.yaml` | `pipeline_run.failed_literature_incomplete` | `openText()` | `# Owner wording. Shown when the research reaches literature.max_iterations.` |
| `copy-text.yaml` | `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label` | `openText()` | `# Owner-approved Drafted_Chrome_Key text (OD-L14, OD-L15).` |
| `copy-text.yaml` | `literature.scale_list_item_template` | `openTemplate("{scale_name}", "{citation}", "{doi}", "{doi_status}", "{license_status}")` | `# Owner-approved template (OD-L15); must contain the five placeholders.` |
| `model-config.yaml` | `prompt_versions.<stage>` for the ten new Prompt_Stages | existing version field | none |

The `literature_tools` section is a new strict object in the runtime schema. The Owner_Wording_Keys stay `null` until the owner writes them.

**Approved Drafted_Chrome_Key texts** (OD-L14, OD-L15). The implementation writes exactly these texts into `app-config/copy-text.yaml`; it writes no other Drafted_Chrome_Key text (Requirement 14.5, 14.9):

| Key | Approved text |
| --- | --- |
| `literature.option_use_existing_scale` | `Use an existing scale` |
| `literature.option_build_new_scale` | `Build a new scale` |
| `literature.doi_verified_label` | `DOI found in Crossref` |
| `literature.doi_missing_label` | `no DOI` |
| `literature.scale_list_item_template` | `{scale_name}: {citation}. DOI: {doi} ({doi_status}). License: {license_status}` |

**Owner paste for `psychometric-procedure.yaml`** (the `config-guard` hook blocks agent writes; the schema change lands first):

```yaml
literature:
  max_iterations: null # positive integer; model requests of one literature research loop (OD-L2)
  min_citations_per_decision: null # positive integer; distinct cited works for the definition and for each dimension (works with the same DOI count once)
  max_theory_questions: null # positive integer; theory-choice questions asked of the Creator in one run
  criteria:
    measures_construct: null # owner text; closed question: does this existing scale measure the requested construct?
    business_key_decision: null # owner text; closed question: is this theory choice a key decision for a Business Creator?
```

### Database

**SC-L1: `<ts>_literature_research_entries.sql`**

```sql
create table public.literature_research_entries (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs (id) on delete cascade,
  stage_result_id uuid references public.stage_results (id) on delete set null,
  seq integer not null,
  kind text not null,
  subject text,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint literature_research_entries_seq_positive check (seq > 0),
  constraint literature_research_entries_kind check (
    kind in ('tool_call', 'draft_report', 'scale_match', 'key_decision_check')
  ),
  constraint literature_research_entries_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint literature_research_entries_subject check (
    (kind = 'draft_report') = (subject is null)
  ),
  constraint literature_research_entries_run_seq unique (run_id, seq)
);

create unique index literature_research_entries_one_draft
  on public.literature_research_entries (run_id) where kind = 'draft_report';
create unique index literature_research_entries_one_subject
  on public.literature_research_entries (run_id, kind, subject) where kind <> 'draft_report';

alter table public.literature_research_entries enable row level security;
revoke all on public.literature_research_entries from public, anon, authenticated;
grant all on public.literature_research_entries to service_role;
grant select on public.literature_research_entries to authenticated;

create policy literature_research_entries_select_own_run on public.literature_research_entries
  for select to authenticated
  using (
    run_id in (select r.id from public.pipeline_runs r where r.creator_id = (select auth.uid()))
  );
```

`subject` is the Tool_Call_Record id, the entry id or the Theory_Choice id. The policy is the `agent_calls` pattern. No existing table, policy or grant changes. The payload holds tool metadata and model text, no secret.

**SC-L2: `<ts>_external_scale_doi.sql`**

```sql
-- Every external DOI is stored in Normalized_DOI form (literature-agent design LD3).
alter table public.scales add constraint scales_external_doi_normalized check (
  source_type <> 'external'
  or doi is null
  or (doi = btrim(doi) and doi !~ '[A-Z]' and doi ~ '^10\.[0-9]+(\.[0-9]+)*/[^[:space:]]+$')
);

create unique index scales_external_doi_unique
  on public.scales (doi) where source_type = 'external' and doi is not null;

create function public.upsert_external_scale(
  p_run_id uuid,
  p_name text,
  p_construct_name text,
  p_citation text,
  p_doi text,
  p_verified_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_run_id is null or p_name is null or p_construct_name is null
     or p_citation is null or p_doi is null or p_verified_at is null then
    raise exception 'upsert_external_scale: every parameter is required' using errcode = '22004';
  end if;
  insert into public.scales (
    source_type, status, name, construct_name, data_policy, items,
    citation, doi, license_status, verification_note, pipeline_run_id
  ) values (
    'external', 'draft', p_name, p_construct_name, 'research', '[]'::jsonb,
    p_citation, p_doi, 'unknown',
    jsonb_build_object(
      'kind', 'doi_verification',
      'source', 'crossref',
      'doi', p_doi,
      'verified_at', to_char(p_verified_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'run_id', p_run_id
    )::text,
    p_run_id
  )
  on conflict (doi) where source_type = 'external' and doi is not null do nothing
  returning id into v_id;
  if v_id is null then
    select s.id into v_id from public.scales s
    where s.source_type = 'external' and s.doi = p_doi;
  end if;
  return v_id;
end;
$$;

revoke all on function public.upsert_external_scale(uuid, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.upsert_external_scale(uuid, text, text, text, text, timestamptz)
  to service_role;
```

- The existing BEFORE INSERT trigger and the checks `scales_external_items_need_open_license`, `scales_external_policy_research` and `scales_external_nullity` still apply. `creator_id`, `creator_role` and `validity_tier` stay null (Requirement 9.1).
- On a conflict the existing row is unchanged and its id is returned (Requirement 9.4). Under concurrent calls, `on conflict do nothing` waits for the other transaction, and the following `select` (a new statement under read committed) sees its committed row (Requirement 9.5).
- A draft external scale is not catalog-visible: the catalog functions and the catalog-link trigger need `published`.
- `verificationNoteSchema` (TypeScript) parses the stored text: a JSON object with exactly `kind` `doi_verification`, `source` `crossref`, `doi`, `verified_at` (ISO UTC) and `run_id` (uuid).
- The regex holds no DOI value and does not match the source scan's DOI pattern.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The reflection step merged overlapping criteria: the limiter criteria (2.8, 2.9, 2.17) form one property; the grounding rules (4.4, 4.5, 4.7, 4.8, 4.9, 4.12) form one model-based property; the loop bound and its tracing (3.5, 3.15, 12.1) form one; the optional-value rules (2.5, 2.6, 2.19) join the secret property and the URL property; the DOI_Status rules (6.1 to 6.5) form one; the license and catalog-id rules (5.3, 7.1, 7.2, 7.6, 9.2) form one; the gate rules (8.3, 8.5 to 8.7, 8.14) form one; the theory rules and the gate-before-theory order (8.12, 10.2, 10.3, 10.6, 10.11, 10.12) form one run simulation; the secret rules (2.15, 12.5) form one, covering all three secret values.

### Property 1: The Rate_Limiter keeps request starts apart

*For any* sequence of request arrival times, any positive minimum interval and any set of 429 blocks, the start times that `planStart` and `RateLimiter.schedule` produce on a fake clock are non-decreasing, each start is at least the interval after the previous start to the same API, and no start falls before the end of a recorded `Retry-After` block.

**Validates: Requirements 2.8, 2.9, 2.17**

### Property 2: DOI normalization is idempotent and yields the stored form

*For any* string, including resolver prefixes in any letter case, repeated prefixes, surrounding whitespace and non-ASCII characters, `normalizeDoi(normalizeDoi(x))` equals `normalizeDoi(x)` whenever the first result is not `null`, and every non-null result matches `DOI_SHAPE`, contains no ASCII upper-case letter and equals its own trimmed form, so it satisfies the `scales_external_doi_normalized` check.

**Validates: Requirements 2.18, 9.4, 9.5**

### Property 3: Request URLs encode every argument

*For any* query string, DOI or paper id (including `/`, `?`, `#`, `&`, `%`, spaces and non-ASCII characters) and any base URL, the URL the Http_Client builds keeps the base origin, decodes back to exactly the argument in its query parameter or path segment, and has no extra query parameter; in particular an OpenAlex URL never holds an `api_key` or `mailto` parameter, whichever optional variables are set.

**Validates: Requirements 2.6, 2.16, 2.19**

### Property 4: Only validated fields leave a client

*For any* API response body generated from the response schemas with added unknown keys (including publication license fields) at every level, the Works the client maps contain only the fields of `workSchema`, copied from the body (title, authors, year, DOI normalized from the raw value, container title, abstract), and no value of an added key appears in a Work, a Tool_Call_Record or a tool result text. *For any* body that fails the schema, the outcome is `error` with code `invalid_body` and no Work.

**Validates: Requirements 2.1, 2.12, 7.2, 7.3**

### Property 5: Invalid tool arguments make no request

*For any* tool and any argument value outside the tool's Zod input schema (missing fields, wrong types, extra keys, empty strings, a DOI that normalizes to `null`), the tool callback calls the fake fetch zero times, records exactly one Tool_Call_Record with outcome `error`, error code `invalid_arguments` and `arguments` `null`, and returns an error tool result.

**Validates: Requirements 2.13, 13.3**

### Property 6: No secret appears in any record or message

*For any* generated OpenAlex_Key, Semantic_Scholar_Key and Contact_Email values, each set or unset, and any scripted outcome of every tool (success, 404, 429, OpenAlex refusals such as 401 and 403, other status, timeout, network error whose rejection message contains the request URL, invalid body), no set value appears in any Tool_Call_Record, Trace_Record, tool result text, Research_Store payload, `HttpOutcome` message or thrown error message; the OpenAlex_Key appears in no request URL and only in the `Authorization` header of OpenAlex requests; and an unset variable adds no header and no query parameter.

**Validates: Requirements 2.5, 2.6, 2.15, 2.19, 12.5**

### Property 7: The Research_Loop never exceeds its bound and traces each request

*For any* bound value and any scripted Fake_Model sequence of turns (tool calls with any outcome, plain text, structured output that fails the schema or the Grounding_Check, valid structured output), the number of model requests of one `runToolLoopStructuredCall` is at most the bound, the number of Trace_Records with `criterionKey` `literature_research_turn` equals the number of model requests, and the result is `turn_limit` exactly when the bound was reached without valid structured output.

**Validates: Requirements 3.5, 3.15, 12.1**

### Property 8: Every tool call is recorded before its result is seen

*For any* scripted sequence of model tool calls with mixed tools and outcomes, the Research_Store holds exactly one Tool_Call_Record per call, in call order, with distinct ids, and at the moment each tool result is returned to the model, every Work_Key in that result names a Work already stored with its Tool_Call_Record.

**Validates: Requirements 4.1, 12.3**

### Property 9: Identifier round trip

*For any* positive safe integer `n`, `parseWorkKey(formatWorkKey(n))` and `parseToolCallId(formatToolCallId(n))` return `n`, and *for any* string that does not match its pattern, the parser throws naming the string. *For any* set of used numbers, `nextNumber` returns a number not in the set and greater than all of them.

**Validates: Requirements 4.13**

### Property 10: The Grounding_Check accepts exactly the grounded drafts

*For any* Research_Record (Works with and without DOIs, duplicate DOIs across tools, search calls with zero or more Works, non-search calls, failed calls) and any draft built from generated Work_Keys and Tool_Call_Record ids (present, absent and mixed), any citation minimum, `checkGrounding` returns no issue exactly when an independent oracle accepts: every citation names a Work of the record; every Model_Knowledge_Statement has no citation and a non-empty basis of search calls with outcome `ok` and zero Works; every other statement has an empty basis; the definition and each dimension have at least the minimum of distinct citation identities (a Work's Normalized_DOI when it has one, else its Work_Key, so citations of Works with the same Normalized_DOI from two tools count once, OD-L17) or are valid Model_Knowledge_Statements; every indicator, Orbiting_Construct definition and alternative has a citation or is a valid Model_Knowledge_Statement; and every existing scale names a Work of the record. Each issue names its statement path and the offending Work_Key or Tool_Call_Record id.

**Validates: Requirements 4.4, 4.5, 4.7, 4.8, 4.9, 4.11, 4.12**

### Property 11: The report copies metadata and keeps statements

*For any* record and any draft that passes the Grounding_Check, `buildReport` returns a report whose `works` are exactly the Works cited or named by an entry, each equal to the record's metadata; every statement keeps its text, citations, `modelKnowledge` flag and `emptySearchBasis` unchanged; and all ids are distinct and follow the `d<i>`, `d<i>.i<j>`, `es<k>`, `tc<m>` patterns.

**Validates: Requirements 4.3, 4.10, 5.2**

### Property 12: Literature_Report JSON round trip

*For any* valid Literature_Report, `literatureReportSchema.parse(JSON.parse(JSON.stringify(report)))` deep-equals the report. *For any* report with an unknown key added at any object level, parsing fails.

**Validates: Requirements 5.1, 5.8**

### Property 13: DOI_Status comes from Crossref calls only

*For any* Research_Record and Existing_Scale_Entry, `doiStatusOf` returns `verified` exactly when the record holds a Crossref lookup with outcome `ok` whose Work has the entry's Normalized_DOI, returns `unverified` otherwise (including an entry with no DOI, whose DOI is then `null`), keeps the tool's DOI unchanged when unverified, and returns the same result when any model-written text of the draft is replaced. *For any* record, the planned code lookups are exactly the distinct entry DOIs without a Crossref `ok` or `not_found` call, so a second planning pass after the lookups plans none.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

### Property 14: License status is always unknown and catalog ids follow verification

*For any* draft, record (including tool bodies with publication license fields) and Catalog_Writer state, every Existing_Scale_Entry of the report has `licenseStatus` `unknown`, every row the in-memory Catalog_Writer holds has `license_status` `unknown` and empty `items`, and an entry has a non-null `catalogScaleId` exactly when its DOI_Status is `verified`.

**Validates: Requirements 5.3, 7.1, 7.2, 7.6, 9.2**

### Property 15: The gate is asked exactly when a scale matches

*For any* list of entries and any combination of Scale_Match_Decision answers (`true`, `false`, Uncertain), the core asks an Existing_Scale_Gate exactly when at least one answer is `true`; the gate has exactly the two options `literature.option_use_existing_scale` and `literature.option_build_new_scale` in that order; and its text equals the owner's `literature.existing_scale_question` with only `{scale_list}` filled, where the list has one line per `true` entry in entry order, each the filled `literature.scale_list_item_template`. Tool text containing `{...}` tokens is inserted unchanged.

**Validates: Requirements 8.3, 8.5, 8.6, 8.7, 8.14**

### Property 16: The Catalog_Writer is idempotent

*For any* list of Existing_Scale_Entries with any DOI_Status and repeated or shared Normalized_DOIs, running the catalog step twice on the in-memory Catalog_Writer leaves the same set of external rows as running it once, every row has a DOI whose entry is `verified`, a second call for an existing DOI returns the existing id, and no column of an existing row changes.

**Validates: Requirements 9.4, 9.10**

### Property 17: Theory questions stay within the bound and every choice is resolved

*For any* Theory_Question_Bound, Creator_Role, list of Theory_Choices, Key_Decision_Check answers and Creator answers, a whole run simulated with the gate rules, `planTheory`, `deriveQuestionState` and in-memory writers asks the gate at most once and before any Theory_Question, asks at most the bound of Theory_Questions, asks a Business Creator only about choices whose check is `true`, ends with every Theory_Choice resolved by a Creator answer or a Committee_Decision, and writes one `agent_decisions` row per Committee_Decision and none for an answered choice, also when the simulated attempt is retried after a failure.

**Validates: Requirements 8.12, 10.2, 10.3, 10.5, 10.6, 10.11, 10.12**

### Property 18: Interrupt validation accepts exactly the consistent histories

*For any* list of literature Interrupt_Rows (answered and unanswered, any options, answers inside and outside the options, any purposes, gate and theory rows in any order) and any resume answer, `validateLiteratureInterrupts` succeeds exactly when every row except the latest is answered, the latest answer deep-equals the resume answer (or there are no rows and no resume answer), every answer is one of its row's options, every purpose parses, at most one row is the gate and it has two options and precedes every theory row, and no Theory_Choice is asked twice. On failure the error names the id of the first offending row.

**Validates: Requirements 10.10, 11.3, 11.4**

### Property 19: Research_Record round trip

*For any* valid list of Research_Record entries, writing each with `serializeEntry` and reading it back with `parseEntry`, both on the in-memory store and through the row mapping of `SupabaseResearchStore` with a fake client, gives entries that deep-equal the originals, and `buildResearchRecord` of the read entries equals `buildResearchRecord` of the originals.

**Validates: Requirements 11.7**

### Property 20: Untrusted text stays inside its data block

*For any* value whose strings contain `<`, `>`, `&`, `{{`, `}}`, quotes, newlines, delimiter-like tags and non-ASCII characters, `parseDataBlock(tag, renderDataBlock(tag, value))` deep-equals the value; and *for any* brief, tool result and Creator answer carrying generated marker strings, no system prompt of the attempt contains a marker, and each marker appears in a model input only between the delimiters of a data block.

**Validates: Requirements 13.1**

## Error Handling

| Condition | Where detected | Result | Retry |
| --- | --- | --- | --- |
| Null `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, a `literature.criteria.*` key, a `literature_tools.*` key, `structured_output_attempts`, or a literature copy key | core step 1, before any model call | `ConfigError` reason `unset` naming the key; run `failed`, `config_error` | no |
| Null `stages.literature_attempt_timeout_seconds` | orchestrator, before `startAttempt` | `ConfigError` naming the key; no Stage_Attempt; run `failed`, `config_error` | no |
| Owner wording without its placeholder | copy schema `openTemplate` at load | `ConfigError` reason `invalid_value` naming the key | no |
| Prompt template missing, invalid, version mismatch, or fragment version differs from its parent | Prompt_Registry, `prompts.ts` | `PromptTemplateError` naming the stage | yes, up to `stages.max_attempts` |
| Interrupt inconsistency (11.4, 10.10), unknown purpose, gate after theory, theory id not in draft | `validateLiteratureInterrupts`, `deriveQuestionState` | `Error` naming the row id; no model call | yes; it repeats, so the run ends `attempts_exhausted` |
| Research_Record entry malformed, duplicate key | `parseEntry`, `buildResearchRecord` | `Error` naming the entry | yes |
| Tool base URL unset, timeout, network error, non-200 (including an OpenAlex refusal with or without OpenAlex_Key, such as 401 or 403 `key_not_activated`), 429 (including an OpenAlex budget or per-second limit), invalid body, invalid arguments | Http_Client, tool callback | Tool_Call_Record outcome `error` with code; error tool result to the model; loop continues | n/a |
| Research_Store or TraceSink throws inside the loop | tool callback, `TracingLoopModel` | fatal latch, `agent.cancel()`, helper throws the latched error (`TraceWriteError` keeps the call outcome) | yes |
| Turn limit without valid output | `runToolLoopStructuredCall` | `bound_failure`; `NonRetryableStageFailure` `literature_incomplete`, copy key `pipeline_run.failed_literature_incomplete`, detail `literature_bound_key`; no report persisted | no |
| Structured-output attempts exhausted, or final output fails the schema or Grounding_Check | `interpretAgentResult` | `StructuredCallError` naming the failing check and path | yes |
| Missing tool block in the loop | `runToolLoopStructuredCall` | `StructuredCallError` naming the missing tool block; stored tool results are kept | yes |
| Provider error, model timeout | SDK, `BoundedModel` | Trace_Record with the error; `StructuredCallError` with the cause | yes |
| Provider_Rejection in a decision | `decide()` | Fallback_Path, Rejected_Pair_Memory (unchanged) | n/a |
| Theory_Question output with the wrong option count | `theoryQuestionSchema(n)` | failed structured-output attempt; then `StructuredCallError` | yes |
| Catalog RPC error | `SupabaseCatalogWriter` | `Error` naming `public.scales` | yes |
| Decision_Writer error | `SupabaseDecisionWriter` | `Error` naming `public.agent_decisions` | yes |
| Stage timeout | orchestrator | `StageTimeout` naming `stages.literature_attempt_timeout_seconds` | yes |

Notes:

- Every failure after the draft was saved keeps the draft, so the retry runs no new Research_Loop (Requirement 11.1). Tool_Call_Records are written one by one, so a failure before the draft keeps them too.
- `stages.max_attempts` counts failed attempts per stage slot and Loop_Round. All literature attempts of a run share slot `literature` and Loop_Round 0, so failed attempts add up over the whole stage, across questions (as for the Interviewer).
- Concurrent decisions settle with `Promise.allSettled` before the first error, in entry or Theory_Choice order, ends the attempt, so every call writes its Trace_Record.
- No error path writes a Literature_Report or text that calls the research complete (Requirement 3.8).

## Testing Strategy

### Tools and conventions

- vitest (`vitest run`) and fast-check (the installed version; arbitrary names checked against its `.d.ts` before use and recorded in a comment). Every property file sets a fixed, documented `seed`, uses `numRuns` of at least 100 (the run count of the existing property tests) and prints the failing input (`fc.assert(..., { seed, numRuns, verbose: true })`).
- Every property test carries the tag `Feature: literature-agent, Property <n>: <title>` and implements one design property with one `fc.assert`.
- Fakes only (Requirement 15.1): Fake_Models (`src/agents/__tests__/fake-model.ts`, extended with scripted tool-use turns if it lacks them), fake `FetchFn` returning scripted `Response`s, a fake `LimiterClock`, `MemorySink`, `MemoryResearchStore`, `MemoryCatalogWriter`, `MemoryDecisionWriter` and an in-memory interrupt source. No network call, no real key, no real contact address.
- Fixtures use obviously fake values labeled TEST ONLY (Requirement 15.2): titles such as `TEST ONLY work 3`, authors such as `TEST ONLY Author A`, and DOIs built at run time from a fake registrant prefix that the DOI scan does not flag (for example `"10." + "0" + "/test-only-3"`), never a real DOI or citation. Config values in fixtures are TEST ONLY and live in temp config dirs.
- `resetRejectedPairsForTests()` and `resetLimitersForTests()` run in `beforeEach` of every file that calls `decide()` or a tool.

### Property tests

| Property | File |
| --- | --- |
| 1 | `src/agents/literature/__tests__/rate-limiter.property.test.ts` |
| 2 | `src/agents/literature/__tests__/doi.property.test.ts` |
| 3, 4, 5, 6 | `src/agents/literature/__tests__/http-client.property.test.ts` |
| 7 | `src/agents/__tests__/tool-loop-call.property.test.ts` |
| 8 | `src/agents/literature/__tests__/tool-set.property.test.ts` |
| 9 | `src/agents/literature/__tests__/ids.property.test.ts` |
| 10 | `src/agents/literature/__tests__/grounding.property.test.ts` |
| 11, 12 | `src/agents/literature/__tests__/report.property.test.ts` |
| 13, 14, 16 | `src/agents/literature/__tests__/verification-catalog.property.test.ts` |
| 15 | `src/agents/literature/__tests__/gate.property.test.ts` |
| 17 | `src/agents/literature/__tests__/theory.property.test.ts` |
| 18 | `src/agents/literature/__tests__/interrupts.property.test.ts` |
| 19 | `src/agents/literature/__tests__/research-store.property.test.ts` |
| 20 | `src/agents/literature/__tests__/data-block.property.test.ts` |

### Unit and example tests

- **Http_Clients** (`http-client.test.ts`, Requirement 15.4): the OpenAlex request with `OPENALEX_API_KEY` set (header `Authorization: Bearer <key>`, no `api_key` parameter) and unset (no `Authorization` header); the OpenAlex request with `LITERATURE_CONTACT_EMAIL` set carries no `mailto` and no contact value anywhere; the Crossref request with and without `LITERATURE_CONTACT_EMAIL` (`mailto` present or absent); the Semantic Scholar requests with and without `SEMANTIC_SCHOLAR_API_KEY` (`x-api-key` present or absent); an OpenAlex `403` and `401` mapped to `error` `http_status` and an OpenAlex `429` mapped to `error` `rate_limited`, both returned as tool error results with the loop continuing; a network rejection whose message contains the request URL mapped to fixed text; no OpenAlex_Key, Semantic_Scholar_Key or Contact_Email in a Tool_Call_Record, Trace_Record, tool result or error; unset base URL variable for each tool, with no fetch call and the variable named; a timeout with a never-resolving fetch and fake timers; 429 with `Retry-After` in seconds and as an HTTP-date, and the next start delayed; an invalid body; a non-200 status; Crossref 404 as `not_found`; `max_results_per_search` passed as `per_page` / `limit`; `abstractFromInvertedIndex` on a gap and a duplicate position.
- **Tool-loop helper** (`tool-loop-call.test.ts`): `limitTurns` returns `turn_limit`; `limitStructuredOutputAttempts` throws `StructuredCallError` with `configKey`; a grounding failure returned to the model and fixed on the next turn; a fatal latch from the store and from the sink ends the loop and rethrows; a missing tool block throws without a new `Agent`; null `structured_output_attempts` with no request; `toolExecutor` is `sequential`.
- **Literature core** (`literature.test.ts`, Requirement 15.5): each null key of the "Keys read before the first model call" table with no model request; the bound failure through the adapter and the orchestrator with no retry and no persisted report; a citation to an unknown Work_Key; the citation minimum with distinct identities; a Model_Knowledge_Statement with a valid basis, with a non-search call, with a failed call, with a call that returned Works; DOI outcomes (`ok`, `not_found`, `error`, no DOI, a DOI the model already looked up); License_Status `unknown` with a publication license in the Crossref body; gate with both answers including the `end_early` basis; no gate when every match is `false` or Uncertain, with the Uncertain kept in the Trace_Record; catalog deduplication; no row for an unverified or missing DOI; `status` `draft` and the `verification_note` record on added rows (memory writer mirrors the RPC); Scientist and Business theory paths including the bound and an Uncertain Key_Decision_Check; one `agent_decisions` row per Committee_Decision and none after a retry; resume without a new loop and without repeated Crossref lookups or matches; the mismatch errors of Requirement 11.4 with no model call; one Trace_Record per model request with the prompt version and `criterionKey`; a TraceSink, Research_Store and Decision_Writer failure each ending the attempt.
- **Stage and pipeline**: registry test (`literature` `isStub: false`, `persistOutput: true`, schemas; six stubs); import of `stages/literature.ts` performs no config read, file read, fetch or client creation (spies); `item_writer` input schema is `literatureReportSchema`; `timeoutKeyFor` over all eight stages; the literature attempt times out with its own key while another stage still uses `stages.attempt_timeout_seconds`; a null literature timeout starts no attempt. The `orchestrator`, `worker`, `resume-answer`, `registry` and stub-run integration tests replace the registry entry with `stubLiteratureVariant()`, which completes with a TEST ONLY Literature_Report fixture and calls no model or tool (Requirement 1.8).
- **Config and copy**: schema tests for the new keys (null accepted, wrong type rejected, placeholders required); `committed-config.test.ts` asserts the new config keys and Owner_Wording_Keys are `null` with no number in their comments, and that the five approved Drafted_Chrome_Keys equal exactly their approved texts; `arbitraries.ts` lists the new leaves; a contract test checks that the call-kind keys differ from every `es<i>` and `tc<i>` id and that each Fragment_Template's `prompt_versions` value equals its parent's.
- **Source scans** (`agents-source-scan.test.ts`, Requirement 15.7): case 17.7 permits exactly `structured/structured-call.ts` and `structured/tool-loop-call.ts`; new cases: no DOI pattern (`10\.\d{4,}/`) and no author-year citation pattern in `src/`, `src/agents/prompts/` or `supabase/migrations/` outside TEST ONLY fixtures; `resetLimitersForTests` only in test files; no file under `src/agents/literature/` writes `validity_tier`, `pipeline_runs.scale_id` or an app-built `scales` row, and only `catalog-writer.ts` names `upsert_external_scale`; no `fetch(` outside `tools/http-client.ts` and `real-deps.ts`; no string concatenation into a URL in `tools/`; no test or hook references `src/agents/literature/live/main.ts`; `src/agents/literature/` imports nothing from `src/pipeline/`. The pipeline scan adds the real-stage boundary (LD16). The existing prompt scans cover the new templates with no allowlist entry.

### Database tests (pgTAP, local stack)

- `literature_research_entries.test.sql` (SC-L1): table, columns, checks and unique indexes exist; `service_role` inserts; Creator A reads own-run rows and not Creator B's; `anon` has no access; `authenticated` cannot insert, update or delete; rows cascade when the run is deleted; a second draft and a duplicate `(run_id, kind, subject)` fail; RLS is enabled; no other table's policies or grants changed (compared with the expected lists of `pipeline_rls.test.sql`).
- `external_scale_doi.test.sql` (SC-L2): the CHECK rejects an external DOI with upper case, a resolver prefix or surrounding space, and allows app-built rows unchanged; `upsert_external_scale` inserts a draft external row with `items = '[]'`, `license_status = 'unknown'`, `data_policy = 'research'`, null creator, role and tier, the run id and a `verification_note` that parses as the five-key JSON object; a second call with the same DOI returns the same id and changes no column (compared row before and after); a null parameter raises `22004`; EXECUTE for `service_role` only (`anon` and `authenticated` refused); `prosecdef` true and `search_path` fixed; no new column on `public.scales` (column list of `schema_objects.test.sql` unchanged); the row is not returned by `catalog_list`. Fixture DOIs are fake and labeled TEST ONLY.
- `schema_objects.test.sql`, `security_hardening.test.sql` and the grants tests gain the new table and function in the same task.

### Literature_Live_Script (owner only)

- `npm run literature:live -- --confirm-billable` runs `tsx --env-file-if-exists=.env.local src/agents/literature/live/live-literature.ts`, which imports `./main` dynamically (the interviewer pattern). Without the flag it prints that the run is billable and exits non-zero before any config read (Requirement 15.9).
- It runs the Literature core in process on an Interview_Brief fixture labeled TEST ONLY for "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder), once per Creator_Role, with real config, `buildStageModel("literature")`, the real Prompt_Registry, the real Http_Clients over `globalThis.fetch`, and in-memory Research_Store, Catalog_Writer, Decision_Writer, interrupt source and `MemorySink`. It writes nothing to Supabase (Requirement 15.10).
- Each question and its numbered options are printed; the owner types an option number. The in-memory interrupt source appends rows the way `open_interrupt` does. At the end it prints the Literature_Report or the bound failure, the catalog rows it would write, the Committee_Decisions, every Trace_Record and every Tool_Call_Record.
- **Environment check**, after the flag check and before the first model call: for each of the six variables the script prints only its name and whether it is set, never its value. An unset required base URL variable (`OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL`) stops the script non-zero naming the variable, so no billable loop starts with a tool that can only fail. An unset optional variable (`OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `LITERATURE_CONTACT_EMAIL`) is allowed; for `OPENALEX_API_KEY` the script notes that OpenAlex may limit or refuse calls without a key (OD-L13).
- Every printed line passes through `redactSecrets` with `apiKeySecretsForRedaction()` plus the `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY` and `LITERATURE_CONTACT_EMAIL` values (Requirement 15.11). A `ConfigError` prints its message and exits non-zero.
- No test, hook or agent starts it (Requirement 15.12); the source-scan case checks that no test or hook references it.

## Documents

Updated in the same change as the code they describe (Requirement 16):

| Document | Change |
| --- | --- |
| `.kiro/steering/structure.md` | `literature-agent` in the active-spec list; the `src/agents/` row names `src/agents/literature/` (16.1) |
| `.kiro/steering/supabase-database.md` | `literature_research_entries` (SC-L1), the external DOI CHECK and unique index, and `upsert_external_scale` (SC-L2), in the tasks that add them (16.2) |
| `.kiro/steering/strands-agents.md` | the tool-using structured-output loop: `runToolLoopStructuredCall`, `limits.turns` as the iteration bound (one model request per turn), `FunctionTool` with validation inside the callback, the fatal latch, sequential tools (16.3) |
| `.kiro/steering/tech.md` | the six new environment variables in the table (14.7) |
| `src/agents/README.md` | Literature_Tools, Grounding_Check, Research_Store, `npm run literature:live -- --confirm-billable` (16.4) |
| `app-config/README.md` | each new key with its allowed values and no number (16.5) |
| `.env.example` | `OPENALEX_API_URL=`, `CROSSREF_API_URL=`, `SEMANTIC_SCHOLAR_API_URL=`, `OPENALEX_API_KEY=`, `SEMANTIC_SCHOLAR_API_KEY=`, `LITERATURE_CONTACT_EMAIL=` with placeholders only (14.7) |

No task runs a git command; each task ends with the list of files to commit (16.6).

## Design choices

These choices implement the approved requirements where the text leaves a gap. None changes a decided value.

### Accepted by the owner

1. **Applying a theory answer (Requirement 10.9), accepted as OD-L16.** The chosen alternative is recorded as the Theory_Choice's `resolution`; the framework text is not rewritten. Rewriting would need a model call that the requirement rules out ("without a new Research_Loop") or a rule for merging texts that no requirement gives.
2. **Distinct citation identity (Requirement 4.5), accepted as OD-L17.** One paper returned by two tools counts once toward `literature.min_citations_per_decision`, by Normalized_DOI. The Grounding_Check and Property 10 implement it.
3. **Database CHECK on external DOIs (LD3), accepted as OD-L18.** A later seed of external scales must store DOIs in Normalized_DOI form.

### Other design choices (reversible in the task phase)

4. **OpenAlex_Key as a bearer header (LD17).** Requirement 2.19 leaves the form to the design; the header keeps the key out of every URL.
5. **All keys read up front (LD14).** A Scientist run also stops when `literature.criteria.business_key_decision` is `null`, and a run without existing scales also stops on a `null` gate wording key. This avoids spending a Research_Loop whose result could not be shown.
6. **Missing tool block in the loop (LD1).** It fails the attempt instead of being retried inside the loop; the orchestrator retry starts a new loop that reuses the stored tool results.
7. **`construct_name` of an added catalog row** is the model-written `construct_measured` of the entry (cited by the entry's Work); `name` is the model-written scale name. Neither is a title, author, year or DOI.

## Owner items before a live run

### Design items, all closed

| Id | Item | Resolution |
| --- | --- | --- |
| N-1 | OpenAlex contact and key | decided as OD-L13: Contact_Email to Crossref only; optional `OPENALEX_API_KEY` sent as a bearer header (LD17) |
| N-2 | `literature.doi_missing_label` | approved as OD-L14, text `no DOI` |
| N-3 | Ten new `prompt_versions` keys (table "Prompt_Stages and templates") | non-psychometric version strings the implementation adds; no owner decision |
| N-4 | Drafted_Chrome_Key texts | approved as OD-L15; the implementation writes the texts of "Approved Drafted_Chrome_Key texts" into `copy-text.yaml` |

### Remaining owner items

| Key or item | File | State |
| --- | --- | --- |
| `stages.literature.vendor`, `.model`, `.temperature`, `.max_tokens`, `.timeout_seconds` | `model-config.yaml` | exist, `null`; the owner fills them with the interviewer's vendor and model (D-L2) |
| `literature.max_iterations`, `literature.min_citations_per_decision` | `psychometric-procedure.yaml` | exist, `null` |
| `literature.max_theory_questions`, `literature.criteria.measures_construct`, `literature.criteria.business_key_decision` | `psychometric-procedure.yaml` | new, `null`; owner pastes the block above after the schema change |
| `stages.literature_attempt_timeout_seconds` | `pipeline-runtime.yaml` | new, `null` |
| `literature_tools.openalex.*`, `literature_tools.crossref.*`, `literature_tools.semantic_scholar.*` (`timeout_seconds`, `min_interval_seconds`), `literature_tools.max_results_per_search` | `pipeline-runtime.yaml` | new, `null` |
| `pipeline_run.early_end_existing_scale`, `pipeline_run.failed_literature_incomplete`, `literature.existing_scale_question`, `literature.license_status.unknown`, `literature.doi_unverified_label` | `copy-text.yaml` | Owner_Wording_Keys, `null` |
| `OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL` (required) | `.env.local` | environment variables the owner sets |
| `OPENALEX_API_KEY` (optional; without it OpenAlex may limit or refuse calls), `SEMANTIC_SCHOLAR_API_KEY` (optional), `LITERATURE_CONTACT_EMAIL` (optional, Crossref only) | `.env.local` | environment variables the owner may set |
| `prompt_versions.<ten new literature Prompt_Stages>` (N-3) | `model-config.yaml` | non-psychometric version strings the implementation adds |
| Interviewer OD-8 (crisis signs) | — | open; this stage does not depend on it |

The approved Drafted_Chrome_Keys (`literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_missing_label`, `literature.scale_list_item_template`) are no longer owner items: the implementation commits their approved texts.

### Keys read before the first model call

| Key | File |
| --- | --- |
| `literature.max_iterations`, `literature.min_citations_per_decision`, `literature.max_theory_questions`, `literature.criteria.measures_construct`, `literature.criteria.business_key_decision` | `psychometric-procedure.yaml` |
| `structured_output_attempts`, `stages.literature.*`, `prompt_versions.<every literature Prompt_Stage>` | `model-config.yaml` |
| every `literature_tools.*` key | `pipeline-runtime.yaml` |
| `literature.existing_scale_question`, `literature.option_use_existing_scale`, `literature.option_build_new_scale`, `literature.doi_verified_label`, `literature.doi_unverified_label`, `literature.doi_missing_label`, `literature.license_status.unknown`, `literature.scale_list_item_template` | `copy-text.yaml` |

`stages.literature_attempt_timeout_seconds` is read by the orchestrator before the attempt starts. `pipeline_run.failed_literature_incomplete` and `pipeline_run.early_end_existing_scale` are read by the Run_Page, not by the stage.

## Live-run fixes (Requirements 17 to 21)

Two live runs (Scientist and Business, brief "Sunday scaries (TEST ONLY)") showed five defects. This section extends the design; it changes no earlier decision except where it says so. Root causes found by the owner and confirmed in code: the committee prompt received only the choice, its options and Work_Keys (no brief, no Creator answers); `planTheory` asked in list order; the Grounding_Check counted distinct DOIs but the recorder gave a second Work_Key to the same DOI and the report listed both; the research prompt did not separate a scale's name from the committee's assessment of it.

### Design decisions of the fix

| Id | Decision | Why |
| --- | --- | --- |
| LF1 | The model marks each theory choice with `brief_field` (a checklist key or `null`) and each alternative with `follows_brief`. Code validates the marks in `draftModelOutputSchema.superRefine` (`briefMarkProblem` in `schemas.ts`). A bad mark is a schema failure and takes the existing retry path of `runToolLoopStructuredCall`. | The model reads the brief; code does not parse free text. Marks are data that code can check. |
| LF2 | The stored draft keeps the marks as optional fields (`brief_field?`, `follows_brief?`). | A draft stored before this fix still parses; none of its choices is brief-settled (Requirement 17.9). |
| LF3 | "Evidence points away" = another alternative has strictly more distinct supporting works than the brief-following one (`evidencePointsAway` in `brief-settled.ts`). | No threshold is needed, so no owner key. A tie follows the brief. |
| LF4 | An unasked brief-settled choice is resolved by code (`briefFollowingDecision`), never by the model. The rationale is built from the choice id data: the `brief_field` and the Work_Keys of the works that point away. | Requirement 19: the committee never departs from the brief. The tension stays readable in `agent_decisions.rationale` and in the report. |
| LF5 | A choice settled by an earlier Creator answer cannot be marked by the research turn (the answer comes later). The committee prompt gets the answers as data and is told to stay consistent (Requirement 20). Code does not check the decision against the answers. | The relation between an answer and another choice is a judgement, not a rule that code can test. |
| LF6 | One Work_Key per DOI is enforced in three places: the recorder reuses a Work_Key for a Crossref lookup of a known DOI (`createToolRecorder`); the draft is rewritten to canonical keys when the research turn returns it and when a stored draft is loaded (`remapCitations`); the Grounding_Check identity uses the same DOI rule (`workDoi`). `buildResearchRecord` accepts a repeated Work_Key only from a Crossref lookup with an equal Normalized_DOI and keeps the first Work. | Requirement 18. A search result with a known DOI keeps its own key in the log (the log is not rewritten), and the draft never cites it. |
| LF7 | The committee call shows labels `A`, `B`, ... (`optionLabel`); the model answers `option: "<label>"`; `optionIndexOfLabel` maps back. | Requirement 20.3. The Business `tc5` rationale mixed 0-based indices. |
| LF8 | The existing-scale `note` is optional in the draft and the report. `name` and `construct_measured` stay as the source gives them. The prompt, not a code filter, keeps commentary out of the name. | Requirement 21. Code cannot tell a scale name from a comment. |

### Data model changes

Draft model output (`draftModelOutputSchema`, what the model writes):

| Where | Field | Type | Rule |
| --- | --- | --- | --- |
| `theory_choices[]` | `brief_field` | `construct_definition`, `target_population`, `intended_dimensions`, `time_frame`, `context_of_use`, or `null` | required |
| `theory_choices[].alternatives[]` | `follows_brief` | boolean | required; exactly one `true` when `brief_field` is set, none when `null` |
| `existing_scales[]` | `note` | non-empty string | optional |

Stored Draft_Report: the same fields, all optional except that nothing else changes (`brief_field?`, `alternatives[].follows_brief?`, `existing_scales[].note?`).

Committee decision call (`committeeDecisionSchema(n)`): `{ option: "A" | "B" | ..., rationale }`. It replaces `alternative_index`. The stored `agent_decisions.details.alternative_index` is unchanged (code computes it).

Decision details (`committeeDecisionDetailsSchema`) is a union of the model variant (unchanged keys) and the code variant: `theory_choice_id`, `alternative_index`, `decided_by: "code"`, `rule: "follows_brief"`, `brief_field`, `stage_result_id`. `FoundCommitteeDecision` gains the optional `briefRationale`, set only for a code decision.

Data block tags: `creator_answers` is new. The `theory_choice` block of the Theory_Question and Key_Decision_Check calls gains `brief_field`, `evidence_points_away` and `alternatives[].follows_brief`. The committee call uses a separate `theory_choice` block with `options[]` (`label`, `text`, `model_knowledge`, `works`) and no index. The `scale_entry` block gains `note`.

### New optional Literature_Report fields

Every field is optional, so a consumer written before the fix still parses a new report (the item-pool and report-and-review specs read `resolution.by`, which stays exactly `creator` or `committee`).

| Field | Type | Present when |
| --- | --- | --- |
| `existingScales[].note` | non-empty string | the research turn wrote a note for the scale |
| `theoryChoices[].briefField` | checklist key or `null` | the draft was written with brief marks |
| `theoryChoices[].briefAlternativeIndex` | integer or `null` | same; `null` when the choice is not brief-settled |
| `theoryChoices[].resolution.followedBrief` | `true` | `by` is `committee` and code resolved the choice to the alternative that follows the brief |
| `theoryChoices[].resolution.rationale` | non-empty string | same as `followedBrief` |

### Components changed

| File | Change |
| --- | --- |
| `schemas.ts` | marks, `briefMarkProblem`, option labels, label-based committee schema, optional `note`, optional report fields, `buildResearchRecord` accepts a Crossref reuse of a Work_Key |
| `works-merge.ts` (new) | `workDoi`, `canonicalWorkKeys`, `distinctWorkCount`, `remapCitations` |
| `brief-settled.ts` (new) | `briefMarkOf`, `evidencePointsAway`, `departingChoiceIds`, `worksPointingAway`, `briefFollowingDecision` |
| `theory.ts` | `planTheory` takes optional `priority` (departing choice ids) and asks them first |
| `grounding.ts` | identity uses `workDoi` (normalizes the raw DOI too) |
| `tools/tool-set.ts` | recorder reuses the Work_Key of a known DOI for a Crossref lookup |
| `research-loop.ts` | live record keeps the first Work of a reused key; the returned draft is remapped to canonical keys; ids carry the marks and the note |
| `literature.ts` | canonical remap of the loaded draft; priority order; code resolution of brief-settled choices; committee input (choice by labels, brief, Creator answers); label mapping; `note` in the scale entry block |
| `decision-writer.ts` | code decision details; `briefRationale` on a found decision |
| `report.ts` | `note`, `briefField`, `briefAlternativeIndex` |
| `data-block.ts` | tag `creator_answers` |

### Prompt versions

`literature` (research turn) and its four tool Fragment_Templates, `literature_theory_question` and its two guidance Fragment_Templates, and `literature_committee_decision` move from `0.1.0` to `0.2.0` in the file headers and in `prompt_versions` of `app-config/model-config.yaml`. `literature_scale_match` and `literature_key_decision` are unchanged. The research prompt gains the marks rule, the `note` rule and the no-instrument rule; the theory question prompt gains the brief rule; the committee prompt is rewritten for the three blocks and the labels.

### Correctness properties of the fix

### Property 21: Brief-departing choices are asked first, within the bound
*For any* role, list of choices with any brief marks and works, Key_Decision_Check answers and Theory_Question bound, a simulated run asks every departing choice that the role may ask before any other choice, asks at most the bound, and (Business) asks only choices whose check is `true`.
**Validates: Requirements 17.5, 17.6, 17.7, 17.10**

### Property 22: One Work_Key per DOI
*For any* set of Works, some sharing a DOI in any letter case, with or without a resolver prefix, and any draft that cites them, `canonicalWorkKeys` and `remapCitations` leave no two cited Work_Keys with one Normalized_DOI, keep every citation inside the Research_Record, and make the Grounding_Check count one citation for one publication.
**Validates: Requirements 18.1, 18.2, 18.3, 18.6**

### Property 23: The committee never departs from a brief-settled point
*For any* brief-settled choice and any works, `briefFollowingDecision` returns the alternative marked `follows_brief`, and a run in which the committee model would pick another alternative still resolves an unasked brief-settled choice to the marked one without a committee call.
**Validates: Requirements 19.1, 19.2, 19.6**

### Property 24: Option labels round-trip
*For any* option count, `optionIndexOfLabel(optionLabel(i), n) = i` for every `i < n`, labels are distinct, and a label outside the first `n` maps to `-1`.
**Validates: Requirement 20.3**

### Tests of the fix

Property tests live in `__tests__/live-fixes.property.test.ts` (fast-check, `numRuns >= 100`, seed `20260101` labeled `TEST ONLY`, fakes only). Unit tests live in `__tests__/live-fixes.test.ts`: the mark validation, the question order at the core level, the code resolution with a committee model that would pick the other alternative, the committee input (brief block, Creator answers, labels), the Crossref reuse of a Work_Key, and the Business `es1` and `es3` examples for the name and `note` split through the core, the report and the catalog row.

## Framework revision after theory (Requirement 22)

The research turn writes the framework before any Theory_Question exists. A Creator answer (or a committee decision) can change what the framework should say, and nothing revised it. Live run 37489225-b7ec-4906-9c4a-d20a60305135: the Creator chose "several facets" for `tc2` (`intended_dimensions`), and the report kept one dimension. This section adds one more model call between step 9 (theory) and step 10 (report) of "Attempt rules". It changes no earlier decision.

### Design decisions

| Id | Decision | Why |
| --- | --- | --- |
| FR1 | The call runs only when `needsFrameworkRevision` is true: some resolution has an alternative index different from the `follows_brief` alternative, or some resolved choice has no `brief_field` (`null`, or absent in a draft stored before the marks). Otherwise the stage makes no model call. | A resolution that keeps the brief cannot make the framework wrong. A choice with no brief field is not anchored to the brief, so any answer may change the framework. |
| FR2 | One call, one structured output, no tools: `runTracedStructuredCall` with `callKind: "framework_revision"` and the prompt stage `literature_framework_revision`. The model is the one built for the attempt (`stages.literature`). | Reuses the existing retry path (`structured_output_attempts`) and the existing Trace_Record rules. No new config key. |
| FR3 | The output schema is `frameworkRevisionOutputSchema`: `{ framework, orbiting_constructs }`, built from the same Zod parts as `draftModelOutputSchema`. A `superRefine` runs `checkGrounding` on the revision as a draft with no scales and no theory choices, with `literature.min_citations_per_decision`. | Grounding is as strict as in the research turn, and a failure is a schema failure that takes the existing retry path. |
| FR4 | There is no fallback. When the call fails after its attempts, the `StructuredCallError` propagates and the stage fails as any other structured call does. The unrevised framework is never written in its place. | A silent fallback would reintroduce the defect. |
| FR5 | The revision is stored as a new Research_Record entry `framework_revision` (subject `framework`, one per run). A retry loads it and skips the call. The stored payload has code-assigned ids and canonical Work_Keys. | Requirement 22.6. The unique index on `(run_id, kind, subject)` already makes it one per run; only the `kind` check of the table needs the new value (migration). |
| FR6 | The report builder receives the effective draft (revised framework and orbiting constructs, the draft's scales and theory choices) and a flag. `framework.revisedAfterTheory: true` is set only when the revision ran. | Optional field: older consumers still parse. |
| FR7 | The call sees, as data: `framework_draft`, `theory_resolutions`, `interview_brief` and `available_works`. `available_works` lists each canonical Work of the record (key, title, authors, year, DOI, container, abstract) and `empty_searches` lists the ids of search calls that returned no Works. | The model must know which Work_Keys exist to cite them, and which searches may back a model-knowledge statement. Nothing else enters the prompt. |

### Resolution view of one choice (`theory_resolutions[]`)

| Field | Content |
| --- | --- |
| `choice_id`, `point`, `brief_field` | from the draft choice (`brief_field` is `null` when absent) |
| `decided_by` | `creator` or `committee` (same as `resolution.by`) |
| `followed_brief_by_code` | `true` when code resolved an unasked brief-settled choice |
| `chosen` | text, `model_knowledge` and Work_Keys of the chosen alternative |
| `brief_alternative_text` | text of the alternative that follows the brief, or `null` |
| `brief_outcome` | `kept` or `changed` for a choice with a `brief_field`; `null` otherwise |

### Components changed

| File | Change |
| --- | --- |
| `framework-revision.ts` (new) | `needsFrameworkRevision`, `buildResolutionViews`, `frameworkRevisionOutputSchema`, `storedFrameworkRevisionSchema`, `assignFrameworkIds`, `runFrameworkRevision` |
| `schemas.ts` | stored entry kind `framework_revision`; `ResearchRecord.frameworkRevision`; optional report field `framework.revisedAfterTheory` |
| `research-store.ts` | `saveFrameworkRevision`; subject `framework`; memory and Supabase stores |
| `grounding.ts` | `emptySearchCallIds` (the searches that may back a model-knowledge statement) |
| `prompts.ts` | stage `frameworkRevision: "literature_framework_revision"`, loaded with the other stages before the first model call |
| `data-block.ts` | tags `framework_draft`, `theory_resolutions`, `available_works` |
| `literature.ts` | step 9b between theory and report |
| `report.ts` | `revisedFramework` input, `framework.revisedAfterTheory` |
| `structured/traced-structured-call.ts` | call kind `framework_revision` |
| `src/lib/config/prompt-stages.ts`, `schemas/model.ts`, `app-config/model-config.yaml` | the new Prompt_Stage and its `prompt_versions` entry `0.1.0` |
| `supabase/migrations/20261204090000_literature_framework_revision_kind.sql` | adds `framework_revision` to the `kind` check |
| `src/agents/prompts/literature_framework_revision.md` (new) | prompt, version `0.1.0` |

### New optional Literature_Report field

| Field | Type | Present when |
| --- | --- | --- |
| `framework.revisedAfterTheory` | `true` | the Framework_Revision call ran and its revised framework is the one in the report |

### Correctness properties

### Property 25: The revision runs exactly when a resolution leaves the brief
*For any* list of Theory_Choices with any brief marks and any resolutions, `needsFrameworkRevision` is true if and only if some resolved alternative differs from the `follows_brief` alternative or some choice has no `brief_field`.
**Validates: Requirements 22.1, 22.9**

### Property 26: A revision is accepted only when grounded
*For any* revision whose statements cite a Work_Key outside the Research_Record, the revision schema rejects it with the Grounding_Check issue; *for any* revision that cites only recorded Work_Keys with the minimum distinct publications, it accepts it.
**Validates: Requirement 22.4**

### Tests

`__tests__/framework-revision.property.test.ts` holds Properties 25 and 26 (fast-check, `numRuns` 100, seed `20260101` labeled `TEST ONLY`). `__tests__/framework-revision.test.ts` holds the unit tests of the pure parts and the store entry. `__tests__/literature.test.ts` holds the core tests with fakes: no call when every resolution follows the brief; one call when the Creator changed a brief-settled point and the report uses the revised framework; an unknown Work_Key fails grounding and the stage fails without a framework; a retry after a stored revision makes no second call; the Trace_Record carries the new prompt stage and version. The routing fake of `literature.test.ts` answers a revision request with the draft framework unchanged unless a test scripts another answer.
