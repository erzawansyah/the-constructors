# Design Document: catalog-respondent

## Overview

This design adds four small pieces to the working app and one to the R service. It implements requirements.md (FR-CAT-01 to FR-CAT-30, FR-RESP-01 to FR-RESP-08, FR-RAUTH-01 to FR-RAUTH-10). It needs no migration and writes no content. Every number and text is read through the Config_Loader and stops the page with `ConfigError` while `null`.

| Part | Where | Requirements |
| --- | --- | --- |
| Seed core (schema, plan) | `src/catalog-seed/` | FR-CAT-01 to 06 |
| Seed writer and CLI | `src/catalog-seed/` | FR-CAT-07 to 14 |
| Search form and page wiring | `src/app/page.tsx`, `src/components/molecules/CatalogSearch.tsx` | FR-CAT-15 to 20 |
| Citation line | `src/components/molecules/CatalogCard.tsx` | FR-CAT-21 to 26 |
| Scale intro | `src/app/s/[token]/page.tsx`, `ConsentScreen.tsx`, `resolved-link.ts` | FR-RESP-01 to 04 |
| Config and copy keys | `app-config/*.yaml`, `src/lib/config/schemas/*.ts` | FR-CAT-27 to 30 |
| Tier 2 check | no code | FR-RESP-05 to 08 |
| R token auth | `r-service/api.R`, `src/lib/r-service/client.ts` | FR-RAUTH-01 to 10 |

## Verified facts

The draft guidance marked these as unverified. Each was checked in the repo on 3 Dec 2026.

| Claim | Where | Result |
| --- | --- | --- |
| A service-role insert with `status = 'published'` passes the lifecycle trigger | `20261130031306_trigger_functions.sql`, `enforce_scale_lifecycle` | True. The trigger is `BEFORE UPDATE` only and compares `old.status`. An insert is not checked for a status path. |
| A service-role update can fix items of a published scale | same function | True. The item, dimension, `response_format` and `hide_results` lock applies only when `current_user = 'authenticated'`. `data_policy` and `creator_role` are frozen for every role once published, so the loader never changes `data_policy` (always `research`). |
| `create_catalog_link` fires on insert and on update | same file, trigger `scales_50_create_catalog_link` | True. It inserts the link `on conflict (scale_id) where purpose = 'catalog' do nothing`, so a second run makes no second link. |
| External scales with items need `license_status = 'open'` | `scales_external_items_need_open_license` | True. The loader sets the license and the items in one statement. |
| External rows are nullity-checked | `scales_external_nullity` | True: `creator_id`, `creator_role` and `validity_tier` must be null. The loader sends none of them. |
| DOI rule | `20261203100000_external_scale_doi.sql` | `scales_external_doi_normalized` check and unique index `scales_external_doi_unique`. `src/agents/literature/doi.ts` exports `normalizeDoi`. Both exist in the working tree (literature-agent work, delivered in commits `e97b333` and `576dd39` or earlier); the integration test resets the local stack, which also applies the later migrations `20261204090000` to `20261204120000`. |
| A literature-found draft for the same DOI exists as `draft`, no items, `license_status = 'unknown'` | `upsert_external_scale` | True. The loader updates that row to `published`. A draft to published transition is allowed. Its `verification_note` (a Crossref JSON text) is replaced by the owner's note. |
| `catalog_list` returns the citation columns | `20261130031605_rpc_functions.sql` | True: `citation`, `doi`, `license_status`, `verification_note` (the page must not render the last one). |
| Search matches `name` and `construct_name` only | `search_vector` generated column | True. See OD-CR-8. |
| `resolve_share_link` returns the scale name and items | same file | True (`name`, `items`). `parseResolvedLink` drops the name today. No migration needed. |
| The result flow stops while `tier2_min` is null | `src/lib/respondent/submit-flow.tsx` line 176, test "null tier2_min throws ConfigError naming the key before any RPC" | True. `src/lib/respondent/feedback.ts` also rejects `tier2_min > tier3_min`. |
| `tier3_min` is already set to 1000 | `app-config/psychometric-procedure.yaml` | True. `tier2_min` is `null`. |
| The only license copy key today is `literature.license_status.unknown` | `app-config/copy-text.yaml` | True, and it is `null`. The catalog needs its own three status keys. |
| `scripts/` does not exist; tsx scripts live under `src/` | `package.json` (`worker`, `interview:live`, `smoke:models`) | True. The loader goes under `src/catalog-seed/`. |
| `pipeline-runtime.yaml` has a `ui` section | `app-config/pipeline-runtime.yaml` | True (`ui.poll_interval_seconds`). The search cap joins it. |
| The R router has a CORS filter and no auth | `r-service/api.R` | True. `build_router(cors)` adds `cors_filter` first. `/health`, `/ega` and `/cfa` are plain routes. |
| `/ega` and `/cfa` serialize errors as `{status, message, request_id}` | `r-service/api.R`, `CONTRACT.md` | True. The 401 body reuses this shape and `new_request_id()`. |
| The R_Client exists | `src/lib/r-service/` | **Not today, but it will when this spec runs.** The folder is absent now. The structural-and-rehearsal spec (task 5.1) creates `buildHeaders()` in `src/lib/r-service/client.ts` ("the deploy spec adds the token here") and runs before this spec in the execution order. Task 11 checks and stops with a report if the file is missing. |
| plumber's `forward()` can be tested outside a server | installed `plumber` package | **Not verified.** Task 10 reads the installed package source before choosing the filter test style (see "R tests"). |
| `get("runtime", ...)` is the call for `pipeline-runtime.yaml` | `src/app/actions/pipeline-run.ts` | True. |

Not verifiable now: the license of any scale. The owner checks it at the source.

## Design decisions

- **D-CR1: a loader of its own, not `upsert_external_scale`.** That RPC inserts drafts with no items. Publishing needs items, dimensions, a response format and a status. One service-role select, then insert or update, in `src/catalog-seed/writer.ts`. A unique index on `doi` protects against a double insert.
- **D-CR2: dry run by default.** The same command targets local and cloud. Without `--confirm-write` it only validates and prints.
- **D-CR3: the Seed_Plan is pure.** Validation and planning take parsed JSON and a set of existing DOIs and return a result. Only `runSeed` touches files and the database, so tests need no database for the logic.
- **D-CR4: the search form is a plain GET form.** No client component. The landing page is a server component and already awaits `catalog_list`.
- **D-CR5: the search cap is a config key.** The cut is by characters of the string (`Array.from(q).slice(0, n).join("")`), so a surrogate pair is never split.
- **D-CR6: card props stay a discriminated union.** The external branch gains `citation`, `doi`, `licenseStatus` and the resolved label texts. App-built cards do not change.
- **D-CR7: the intro is one prop.** `ConsentScreen` gains `intro: string`. The page builds it. No new client state.
- **D-CR8: auth lives in a plumber filter built by `make_auth_filter(token)`.** `build_router` takes `token = Sys.getenv("R_SERVICE_TOKEN")` as a parameter, so tests pass a value without touching the environment.
- **D-CR9: comparison with base R.** Both strings become raw vectors, are padded with zero bytes to the longer length, and are compared by `bitwXor` over every position. The result is a mismatch if the sum is not zero or the lengths differ. No early exit. `shortcut: the loop length depends on the longer value, so the length of the token can be inferred from timing; acceptable on a loopback bind, upgrade to a keyed hash if the service is ever exposed.`

## Seed core

Files: `src/catalog-seed/schema.ts`, `src/catalog-seed/plan.ts`. Both import only `zod` and `src/agents/literature/doi.ts`.

```ts
// src/catalog-seed/schema.ts
import { z } from "zod";
import { normalizeDoi } from "@/agents/literature/doi";

const text = () => z.string().trim().min(1);

export const seedFileSchema = z.strictObject({
  name: text(),
  construct_name: text(),
  citation: text(),
  doi: text().refine((v) => normalizeDoi(v) !== null, { message: "not a DOI" }),
  license: z.literal("open"),
  verification_note: text(),
  dimensions: z.array(z.strictObject({ name: text(), definition: text() })).min(1),
  response_format: z.strictObject({
    min_option: z.number().int(),
    max_option: z.number().int(),
    options: z.array(z.strictObject({ value: z.number().int(), label: text() })).min(2),
  }),
  items: z
    .array(z.strictObject({ id: text(), text: text(), dimension: text(), reverse_keyed: z.boolean().optional() }))
    .min(1),
}).superRefine(/* FR-CAT-03: dimension names unique, item ids unique, item.dimension exists,
                  option values unique, min/max equal smallest/largest option value */);

export type SeedFile = z.infer<typeof seedFileSchema>;
```

`superRefine` adds one issue per defect with a precise `path` (for example `["items", 3, "dimension"]`). Dimension `definition` is required because `scales.dimensions` holds `{name, definition, indicators}` and the framework text must come from the owner. `indicators` is not accepted (external scales have none).

```ts
// src/catalog-seed/plan.ts
export interface SeedInput { readonly file: string; readonly raw: unknown }
export type SeedFailure = { file: string; path: string; message: string };
export type SeedAction = { action: "insert" | "update"; file: string; doi: string; name: string; row: SeedRow };
export type PlanResult =
  | { ok: true; actions: SeedAction[] }
  | { ok: false; failures: SeedFailure[] };

/** existingDois: normalized DOIs of external scales that already exist. */
export function planSeed(inputs: SeedInput[], existingDois: ReadonlySet<string>, opts: { local: boolean }): PlanResult;
```

`planSeed` runs `seedFileSchema` on each input, normalizes the DOI, checks duplicate DOIs across files (FR-CAT-05), applies the `TEST ONLY` refusal when `opts.local` is false (FR-CAT-12; it scans every string value of the parsed file), and builds `SeedRow`. It returns every failure of every file, never just the first. `SeedRow` is the column object of `scales`:

```ts
export interface SeedRow {
  readonly source_type: "external";
  readonly status: "published";
  readonly data_policy: "research";
  readonly license_status: "open";
  readonly name: string; readonly construct_name: string;
  readonly citation: string; readonly doi: string;          // Normalized_DOI
  readonly verification_note: string;
  readonly dimensions: { name: string; definition: string }[];
  readonly response_format: SeedFile["response_format"];
  readonly items: { id: string; text: string; dimension: string; reverse_keyed: boolean }[];
}
```

Text is passed through as parsed (the schema trims, nothing else changes). The loader never rewords, reorders or deduplicates an item.

## Seed writer and CLI

Files: `src/catalog-seed/writer.ts`, `src/catalog-seed/run.ts`, `src/catalog-seed/cli.ts`.

```ts
// writer.ts
export interface SeedWriter {
  /** Normalized DOIs of every external scale. */
  existingDois(): Promise<ReadonlySet<string>>;
  insert(row: SeedRow): Promise<void>;
  updateByDoi(row: SeedRow): Promise<void>;
}
export class SupabaseSeedWriter implements SeedWriter { constructor(client: Pick<SupabaseClient, "from">) }
export class MemorySeedWriter implements SeedWriter { /* rows(): SeedRow[] , for tests */ }
```

`SupabaseSeedWriter` uses `client.from("scales")`:

- `existingDois`: `select("doi").eq("source_type", "external").not("doi", "is", null)`.
- `insert`: `insert(row)`.
- `updateByDoi`: `update(rowWithoutImmutableColumns).eq("source_type", "external").eq("doi", row.doi)`. The update sends every `SeedRow` column. It sends `data_policy` unchanged (`research`), which the freeze trigger accepts because the value does not change.
- A Supabase `error` becomes an `Error` that names the DOI and the table.

```ts
// run.ts
export interface RunOptions { dir: string; confirmWrite: boolean; host: string }
export interface RunReport { printed: string[]; written: string[]; failures: SeedFailure[]; exitCode: 0 | 1 }
export async function runSeed(opts: RunOptions, deps: { readFiles(dir: string): SeedInput[]; writer: SeedWriter; log(line: string): void }): Promise<RunReport>;
```

Flow: read files (`catalog-seed/*.json`, sorted by name, subfolders ignored) → `existingDois` → `planSeed(..., { local })` → on failure print each as `<file>: <path>: <message>`, return exit 1, write nothing → print host and the plan → if `!confirmWrite` return exit 0 → for each action in file order call `insert` or `updateByDoi`; on error stop, print the DOI, the error and the scales already written, return exit 1. `local` is true when the host is `127.0.0.1` or `localhost`.

`cli.ts` is the only file with side effects: it parses `--confirm-write` and an optional `--dir` (default `catalog-seed`), reads `NEXT_PUBLIC_SUPABASE_URL` through `checkPublicEnv()` for the host (host only, never the key), builds the client with `createServiceRoleClient()` and calls `runSeed`. `package.json` gets one script:

```json
"catalog:seed": "tsx --env-file-if-exists=.env.local src/catalog-seed/cli.ts"
```

The `.env.local` file is read by `tsx` at run time. No task reads it.

`catalog-seed/README.md` holds the owner steps: where to get the verbatim items, how to check the license at the source, the file format with one `TEST ONLY` example, the dry-run command `npm run catalog:seed`, and the write command `npm run catalog:seed -- --confirm-write`. It states that `catalog-seed/*.json` is loaded and `catalog-seed/examples/` is not. The repo does not ignore `catalog-seed/*.json` (the owner commits the files, since the PRD wants the seed reproducible); the README says so.

## Search and citation (landing page)

`src/app/page.tsx` changes:

```ts
type Search = Promise<{ q?: string | string[] }>;
export default async function LandingPage({ searchParams }: { searchParams: Search }) { ... }
```

- `searchTerm(q, max)` is a pure helper in `src/lib/catalog/search-term.ts`: first value if an array; `trim`; `Array.from(...).slice(0, max).join("")`; returns `""` for undefined. `max` comes from `get("runtime", "ui.catalog_search_max_chars")` (a `ConfigError` stops the page, as the existing keys do).
- `loadCatalog(term)` calls `supabase.rpc("catalog_list", { search_term: term === "" ? null : term })`.
- `CatalogRow` gains `citation: string | null`, `doi: string | null`, `license_status: "open" | "closed" | "unknown" | null`.
- The empty text is `term === "" ? copy("catalog.empty") : copy("catalog.search_empty")`.
- The page renders `<CatalogSearch />` above `CatalogSection` with `defaultValue={term}` and the three texts.

`src/components/molecules/CatalogSearch.tsx` (server-safe, no hooks):

```tsx
export type CatalogSearchProps = { label: string; placeholder: string; buttonLabel: string; defaultValue: string; maxLength: number };
// <form method="get" action="/" role="search" data-slot="catalog-search">
//   <label htmlFor="catalog-q">{label}</label>
//   <input id="catalog-q" name="q" type="search" defaultValue maxLength placeholder />
//   <button type="submit">{buttonLabel}</button>
// </form>
```

It uses the existing `Button` and `Input` from `src/components/ui/` when present, and plain elements otherwise. It adds `maxLength` so the browser also limits the input.

`CatalogCard.tsx` external branch:

```ts
{
  sourceType: "external";
  externalLabel: string;
  citation: string | null;
  doi: string | null;
  licenseText: string | null;   // resolved catalog.license_status.<status>, or null when status null
  citationLabel: string;        // catalog.citation_label
  doiLabel: string;             // catalog.doi_label
  licenseLabel: string;         // catalog.license_label
}
```

Render: below `externalLabel`, a `<dl data-slot="citation-line">` with one `<dt>/<dd>` pair per non-null part. The DOI `<dd>` is `<a href={"https://doi.org/" + encodeURI(doi)} target="_blank" rel="noopener noreferrer">{doi}</a>` when `doi` matches `DOI_SHAPE` (imported from `src/agents/literature/doi.ts`, a plain module with no server-only import), else plain text. The card never reads `verification_note`; the page does not pass it. The page maps `license_status` to `catalog.license_status.<status>` for the three values and passes `null` for a null status. The text of `catalog.license_label` is a label ("License"); the status text is the value.

Because `copy("catalog.license_status.open")` throws while `null`, the page resolves only the keys it needs: it calls `copy` for a status once per distinct status among the returned external rows. An empty catalog reads no license key.

## Scale intro (respondent)

- `src/lib/respondent/resolved-link.ts`: `ResolvedLink` gains `scaleName: string`; `parseResolvedLink` reads `row.name` and throws `resolve_share_link returned a row without a name` when it is not a string.
- `src/components/organisms/ConsentScreen.tsx`: `ConsentScreenProps` gains `intro: string`, rendered as `<p data-slot="consent-intro" className="text-sm text-muted-foreground">` between the title and the body. `RespondentFlow` needs no change (it spreads `consent`).
- `src/app/s/[token]/page.tsx`: `intro: copy("respondent.intro_template", { scale_name: link.scaleName, item_count: String(link.items.length) })`. Check `PlaceholderValues` in `src/lib/copy/interpolate.ts` for the accepted value type and pass a number or string as it requires. The scale name goes in as text; React escapes it.

## Config and copy keys

| File | Key | Schema |
| --- | --- | --- |
| `app-config/copy-text.yaml`, `src/lib/config/schemas/copy.ts` | `catalog.search_label`, `search_placeholder`, `search_button`, `search_empty`, `citation_label`, `doi_label`, `license_label` | `openText()`, committed `null` |
| same | `catalog.license_status.open`, `.closed`, `.unknown` | `openText()`, committed `null` |
| same | `respondent.intro_template` | `openTemplate("{scale_name}", "{item_count}")` (check `src/lib/config/schemas/fields.ts` for the exact helper name), committed `null` |
| `app-config/pipeline-runtime.yaml`, `src/lib/config/schemas/runtime.ts` | `ui.catalog_search_max_chars` | `positiveInt()`, committed `null` |

The `catalog` section of the copy schema changes from required `text()` fields to include the new owner-wording fields beside them. Existing keys keep their schema. The committed-config and copy tests in `src/lib/config/__tests__/` (`committed-config.test.ts`, `copy-text.test.ts`, `arbitraries.ts`, `src/lib/copy/__tests__/owner-texts.test.ts`) gain the new keys.

## R token auth

`r-service/api.R` gains three small functions and one filter registration. No new package.

```r
# Constant-pass comparison with base R only (D-CR9).
tokens_equal <- function(a, b) {
  ra <- charToRaw(enc2utf8(a)); rb <- charToRaw(enc2utf8(b))
  n <- max(length(ra), length(rb))
  pa <- as.integer(c(ra, raw(n - length(ra))))
  pb <- as.integer(c(rb, raw(n - length(rb))))
  diff <- sum(bitwXor(pa, pb)) + abs(length(ra) - length(rb))
  diff == 0
}

# TRUE when the request carries "Authorization: Bearer <token>".
is_authorized <- function(req, token) {
  header <- req$HTTP_AUTHORIZATION
  if (is.null(header) || length(header) != 1L || is.na(header)) return(FALSE)
  prefix <- "Bearer "
  if (!startsWith(header, prefix)) return(FALSE)
  tokens_equal(substring(header, nchar(prefix) + 1L), token)
}

make_auth_filter <- function(token) {
  force(token)
  function(req, res) {
    if (identical(req$PATH_INFO, "/health") || is_authorized(req, token)) {
      return(plumber::forward())
    }
    res$status <- 401L
    res$setHeader("WWW-Authenticate", "Bearer")
    list(status = "error", message = "Unauthorized", request_id = new_request_id())
  }
}
```

`build_router(cors = ..., token = Sys.getenv("R_SERVICE_TOKEN"))`: after the optional CORS filter, `if (nzchar(token)) pr <- plumber::pr_filter(pr, "auth", make_auth_filter(token))`. `cors_filter` changes `Access-Control-Allow-Headers` to `"Content-Type, Authorization"`. In the start block, when the token is empty, print one `to_json(list(timestamp = iso_timestamp(), level = "warn", event = "auth_disabled"))` line. The startup line gains `auth = nzchar(token)` and never the token. The `Sys.getenv` default `""` makes an unset variable equal an empty one (FR-RAUTH-03). The header comment of `api.R` lists `R_SERVICE_TOKEN` and the 401 status in its "HTTP status" block.

`req$HTTP_AUTHORIZATION` is plumber's name for the `Authorization` header (rook convention). Task 10 confirms it against the installed plumber with one real request in a manual `curl` check that the owner can repeat.

**R tests** (`r-service/tests/test_auth.R`, picked up by `run_all.R` automatically): pure tests of `tokens_equal` (equal, different, different length, empty vs non-empty, multibyte) and `is_authorized` (no header, `Basic x`, `Bearer`, wrong, right, header with extra spaces rejected). Filter tests call `make_auth_filter("TEST ONLY token")(req, res)` with mock `req` (list) and `res` (environment with `status` and `setHeader`), as `test_errors.R` does for handlers. For the forward path, the test wraps the call in `withRestarts(..., forward = function() "FORWARDED")` if plumber's `forward()` is implemented with `invokeRestart("forward")`; Task 10 checks the installed source first. If it is not, the forward case is covered by `is_authorized` plus a router-level test that builds `build_router(token = ...)` and checks the registered filter names. The token text `TEST ONLY token` is checked to be absent from captured stdout and stderr.

## R_Client header

`src/lib/r-service/client.ts` (assumed interface): `buildHeaders()` today returns the content type. Change to:

```ts
export function buildHeaders(env: Readonly<Record<string, string | undefined>> = process.env): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = env.R_SERVICE_TOKEN;
  if (token !== undefined && token !== "") headers.Authorization = `Bearer ${token}`;
  return headers;
}
```

`R_SERVICE_TOKEN` is a deploy secret, not an owner value, so reading an environment variable here is not a config-default violation (it is the same kind as `R_SERVICE_URL`). The `env` parameter is for tests. The client's error path and logger SHALL NOT include headers. Tests: `src/lib/r-service/__tests__/client-auth.test.ts`.

## Error handling

| Case | Behavior |
| --- | --- |
| Any invalid Seed_File | Nothing written, every failure printed, exit 1 |
| DB error on a write | Stop, print DOI and error, list scales written so far, exit 1, delete nothing |
| `catalog_list` error with or without `q` | `catalog.error`, as today |
| A null new copy key on the landing page | `ConfigError` through `withConfigErrorSurfaced`, naming the key |
| A scale name or citation with markup | Rendered as text by React |
| Missing or wrong token | 401 with a fixed body, no hint, no token in any log |

## Correctness properties

1. **Plan purity (FR-CAT-04).** For any list of inputs, `planSeed` either returns `ok: true` and every action's row passes `seedFileSchema`, or returns at least one failure. It never throws.
2. **Verbatim items (FR-CAT-09).** For any valid file, the planned row's `items[i].text` equals the parsed text of input item `i`, with the same order and count.
3. **Idempotent plan (FR-CAT-10).** Running `runSeed` twice with a `MemorySeedWriter` leaves one row per DOI; the second run reports only `update` actions.
4. **Search term (FR-CAT-16).** For any string and any positive `max`, `searchTerm` has no leading or trailing whitespace and at most `max` code points.
5. **Token comparison (FR-RAUTH-01, 04).** In R, `tokens_equal(a, b)` is TRUE exactly when `identical(a, b)` for generated strings (testthat with hedgehog, as `test_properties.R` does, or a fixed table when that package is not used for a new file).

## Testing strategy

- **Unit (vitest):** `src/catalog-seed/__tests__/schema.test.ts`, `plan.test.ts`, `run.test.ts` (with `MemorySeedWriter`), `writer.test.ts` (with a fake client), `src/lib/catalog/__tests__/search-term.test.ts`, `src/components/molecules/__tests__/catalog-search.test.tsx`, `catalog-card-citation.test.tsx`, `src/lib/respondent/__tests__/resolved-link.test.ts` (extended), `src/components/organisms/__tests__/consent-intro.test.tsx`, `src/app/__tests__/landing-search.test.tsx`, `src/app/s/__tests__/respondent-intro.test.tsx`, `src/lib/config/__tests__/catalog-respondent-config.test.ts`, `src/lib/r-service/__tests__/client-auth.test.ts`.
- **Property (fast-check, `numRuns >= 100`, fixed seed labeled `TEST ONLY`):** properties 1 to 4, in `src/catalog-seed/__tests__/plan.property.test.ts` and `src/lib/catalog/__tests__/search-term.property.test.ts`.
- **Integration:** `src/catalog-seed/__tests__/seed.integration.test.ts` against the local Supabase stack (`npm run test:integration`): insert, update by DOI, update of a literature draft, refusal of a non-open file at the schema, catalog token created once, `catalog_list(null)` and `catalog_list('<word>')` find the row, the row has the citation columns. Fixtures are built at runtime from `TEST ONLY` text and removed in `afterAll` by id.
- **R:** `r-service/tests/test_auth.R`.
- **Fixtures** use obviously fake text labeled `TEST ONLY` and never an item of a published scale. Config tests write their values into a temporary config directory with the helpers in `src/lib/config/__tests__/fixtures.ts` and never edit a committed file in `app-config/`.
- No test asserts the value of `feedback_tiers.tier2_min`; the owner sets it.
