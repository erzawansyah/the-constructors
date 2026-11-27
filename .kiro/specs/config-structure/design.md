# Design Document: config-structure

## Overview

This feature adds the runtime configuration layer of The Constructors:

1. A minimal, hand-written Next.js (App Router, TypeScript strict) scaffold at the repository root, with vitest and fast-check for tests.
2. Three YAML files in `app-config/` (`psychometric-procedure.yaml`, `model-config.yaml`, `copy-text.yaml`) plus `app-config/README.md`.
3. A lazy, zod-validated loader in `src/lib/config/` with a `get()` accessor that throws `ConfigError` naming the dotted key when a value is unset or unknown.
4. A builder for the `config` object of the R service `/ega` request, driven by one exported constant listing the eight contract fields.
5. Config hashing over content with LF line endings, a `.gitattributes` file, an `.env.example` file, and tests.

The central rule comes from `00-project-rules`: undecided values are `null` in the file. A `null` is valid when the file is parsed and becomes an error only when code reads it. The loader never supplies a default for a psychometric field. Exactly three numbers are owner decisions in this spec: `item_generation.target_items_per_dimension = 5`, `content_panel.min_items_per_dimension = 3` and `feedback_tiers.tier3_min = 1000`.

### Design goals

| Goal                                | Mechanism                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| No guessed values                   | `null` in YAML; `get()` throws `ConfigError` with "Owner decision required"                                              |
| Wrong values fail early             | One strict zod schema per file, with number rules per field category                                                     |
| No side effects at import           | All file reads happen inside accessor functions; no module-level singletons                                              |
| YAML and R contract cannot drift    | `EGA_CONTRACT_FIELDS` types the schema section and drives the builder; a test compares it to `03-statistics-contract.md` |
| Reports can cite the config version | SHA-256 over file text with CRLF converted to LF                                                                         |
| Honest labels                       | Copy text contains only approved labels; a test scans for forbidden phrases                                              |

### Key design decisions

| #   | Decision                                                                                                                                                                    | Rationale                                                                                                                                                                              | Alternative considered                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| D1  | Write the scaffold files by hand instead of running `create-next-app`                                                                                                       | `create-next-app` refuses a directory that already holds `README.md`, `.kiro/`, `notes/` and `r-service/`, and it would replace `.gitignore`. The needed files are few and reviewable. | Generate in a temp directory and copy                                                        |
| D2  | YAML parser: the `yaml` package (eemeli/yaml)                                                                                                                               | Bundled TypeScript types; YAML 1.2 core schema by default, so `yes`/`no` stay strings; duplicate keys are errors (`uniqueKeys: true`); `stringify` supports the round-trip test        | `js-yaml` (needs `@types/js-yaml`, YAML 1.1 quirks)                                          |
| D3  | Pure core plus thin I/O shell                                                                                                                                               | `parseConfigText`, `resolveKey`, `hashConfigText`, `buildEgaConfigFrom` and `resolveConfigDir` are pure, so fast-check runs them in memory. Only `loader.ts` touches the file system.  | Testing everything through temp directories (slow, and 100 runs per property becomes costly) |
| D4  | Synchronous file reads (`readFileSync`) inside accessors                                                                                                                    | Config files are small and read once per directory; a synchronous `get()` is simpler for every agent.                                                                                  | Async `get()`, which forces `await` on every threshold read                                  |
| D5  | Schema fields for undecided values use `.nullish()` with an empty-string-to-`null` preprocess                                                                               | Requirement 10.7 treats `null`, absent and `""` as Null_Value; the schema accepts all three and normalises `""` to `null`                                                              | Requiring every key to be present (would contradict 10.7)                                    |
| D6  | `get()` tells "unknown key" from "unset key" by walking the zod schema shape, not the data                                                                                  | An absent schema-defined key and a key that does not exist look the same in parsed data                                                                                                | A hand-maintained key list (could drift)                                                     |
| D7  | `ConfigError` messages are built in code; the `errors.*` templates in `copy-text.yaml` are for UI display only                                                              | The loader must still report errors when `copy-text.yaml` itself is broken or missing                                                                                                  | Loading message templates from copy text (circular dependency)                               |
| D8  | Array elements are not addressable by `get()`; lists are returned whole                                                                                                     | Lists in these files (flags, checklist items, judges) are consumed as a whole                                                                                                          | Index paths such as `interview.checklist_items.0`                                            |
| D9  | Error key paths for list elements use a dot and the index, for example `stages.content_panel.judges.0.vendor`                                                               | One consistent dotted format, matching zod issue paths joined with `.`                                                                                                                 | Bracket notation `judges[0].vendor`                                                          |
| D10 | `model-config.yaml` ships two judge entries (`judge_1`, `judge_2`)                                                                                                          | Two is the minimum that can satisfy FR-PANEL-3 (at least two vendors). The panel size is the owner's choice and is not fixed by this spec.                                             | Four entries as in the superseded draft (an unrequested number)                              |
| D11 | Prompt version strings start at `"0.1.0"`                                                                                                                                   | Requirement 6.10 needs strings; no prompts exist yet. Prompt versions are not psychometric values.                                                                                     | `null` (contradicts 6.10)                                                                    |
| D12 | Number rules for non-psychometric generation fields: `max_tokens` and `embedding.dimensions` positive integers, `timeout_seconds` positive number, `temperature` number ≥ 0 | Rejects obvious typos without fixing any vendor-specific range                                                                                                                         | No constraint                                                                                |
| D13 | Simulation trait rules: `latent_trait_sd` > 0, `latent_factor_correlation` in [−1, 1], `latent_trait_mean` any finite number                                                | These are mathematical limits, not chosen thresholds                                                                                                                                   | No constraint                                                                                |
| D14 | Language flag `negation` is split into `negation_multiple` (defect) and `negation_single` (attribute)                                                                       | FR-LANG-2 makes only `negation=multiple` a defect; a flat string list needs two names                                                                                                  | A structured flag object with a `defect_when` list                                           |

## Architecture

The loader is a library module used on the server side by agents, the pipeline and API routes. It has no UI.

```mermaid
flowchart LR
  subgraph Files["app-config/ (or APP_CONFIG_DIR)"]
    P[psychometric-procedure.yaml]
    M[model-config.yaml]
    C[copy-text.yaml]
  end

  subgraph Lib["src/lib/config/"]
    paths[paths.ts<br/>resolveConfigDir]
    loader[loader.ts<br/>loadConfig + cache]
    parse[parse.ts<br/>parseConfigText]
    schemas[schemas/*.ts<br/>zod schemas]
    access[access.ts<br/>resolveKey, isNullValue]
    api[get.ts<br/>get, getByPath, isSet]
    hash[hash.ts<br/>hashConfigText, getConfigHash]
    ega[ega.ts<br/>EGA_CONTRACT_FIELDS, buildEgaConfig]
    models[models.ts<br/>getJudges, getPromptVersion]
    err[errors.ts<br/>ConfigError]
  end

  Files --> loader
  paths --> loader
  loader --> parse --> schemas
  api --> loader
  api --> access
  ega --> api
  models --> api
  hash --> paths
  parse --> err
  access --> err

  Agents[Agents / pipeline / API routes] --> api
  Agents --> ega
  Agents --> models
  Agents --> hash
  ega -.config object.-> RClient["R service client<br/>(later spec)"]
```

### Read flow for `get()`

```mermaid
sequenceDiagram
  participant A as Caller
  participant G as get()
  participant L as loadConfig()
  participant FS as node:fs
  participant Z as parseConfigText()
  A->>G: get("procedure", "content_panel.i_cvi_threshold")
  G->>L: loadConfig("procedure", options)
  alt cache hit for (resolvedDir, file)
    L-->>G: validated data
  else first call
    L->>FS: readFileSync(path, "utf8")
    FS-->>L: text (or ENOENT -> ConfigError naming path)
    L->>Z: parseConfigText("procedure", text, path)
    Z-->>L: validated data (or ConfigError naming key)
    L-->>G: validated data (stored in cache)
  end
  G->>G: resolveKey(schema, data, keyPath)
  alt key not in schema
    G-->>A: throw ConfigError (unknown key)
  else value is null, absent or ""
    G-->>A: throw ConfigError ("Owner decision required")
  else
    G-->>A: value
  end
```

### Directory layout

```
.
├── .env.example                  # APP_CONFIG_DIR, R_SERVICE_URL (no secrets)
├── .gitattributes                # app-config/** text eol=lf
├── package.json
├── tsconfig.json                 # "strict": true
├── next.config.ts
├── vitest.config.ts
├── app-config/
│   ├── psychometric-procedure.yaml
│   ├── model-config.yaml
│   ├── copy-text.yaml
│   └── README.md
└── src/
    ├── app/
    │   ├── layout.tsx            # default layout only
    │   └── page.tsx              # default page only
    └── lib/config/
        ├── index.ts              # public API (re-exports only, no side effects)
        ├── errors.ts
        ├── files.ts              # ConfigFileId -> file name, schema
        ├── paths.ts
        ├── loader.ts
        ├── parse.ts
        ├── access.ts
        ├── get.ts
        ├── hash.ts
        ├── ega.ts
        ├── models.ts
        ├── schemas/
        │   ├── fields.ts         # field-category builders
        │   ├── procedure.ts
        │   ├── model.ts
        │   └── copy.ts
        └── __tests__/
            ├── arbitraries.ts    # fast-check generators
            ├── fixtures.ts       # temp-dir helpers
            └── *.test.ts
```

### Scaffold (Requirement 1)

No `package.json` exists, so the scaffold is created by hand (D1):

- `package.json`: `name: "the-constructors"`, `private: true`, `type` left at the Next.js default. Scripts: `dev` (`next dev`), `build` (`next build`), `start` (`next start`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`).
- `dependencies`: `next`, `react`, `react-dom`, `zod`, `yaml`. `devDependencies`: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `vitest`, `fast-check`. Versions are the current stable releases at implementation time, fixed by `package-lock.json`. The design uses zod 4 APIs (`z.strictObject`, issue codes `invalid_type`, `unrecognized_keys`, `too_small`, `too_big`).
- `tsconfig.json`: the Next.js App Router defaults with `"strict": true` and the `@/*` → `./src/*` path alias. `exclude` lists `node_modules`, `r-service`, `notes` and `.kiro`.
- `next.config.ts`: an empty `NextConfig` export.
- `src/app/layout.tsx` and `src/app/page.tsx`: the minimal default layout and a page with the project name. No other UI.
- `vitest.config.ts`: `environment: "node"`, `include: ["src/**/*.test.ts"]`, the `@` alias resolved to `src`, and no watch mode in the `test` script.
- `.gitignore` already ignores `node_modules`, `.next`, `.env*` (with `!.env.example`) and `notes/`. It stays unchanged (Requirement 1.8).

If a `package.json` exists when the task runs (Requirement 1.7), the implementer adds only the missing dependencies and scripts.

## Components and Interfaces

All signatures are TypeScript. No `any` appears in source (Requirement 8.1); dynamic values are `unknown`.

### `errors.ts`

```ts
export type ConfigErrorReason =
  | "unset" // Null_Value read through get()
  | "unknown_key" // key path not defined in the schema
  | "invalid_type" // schema type mismatch
  | "invalid_value" // number rule, enum or refinement failed
  | "file_missing" // file not found or unreadable
  | "yaml_syntax" // YAML parse error, duplicate key
  | "contract"; // /ega contract or FR-PANEL-3 rule

export class ConfigError extends Error {
  readonly name = "ConfigError";
  constructor(
    readonly key: string, // dotted key path; file path for file-level errors
    readonly reason: ConfigErrorReason,
    message: string,
    readonly file?: string, // absolute path of the config file, when known
  ) {
    super(message);
  }
}
```

Message formats (each contains the dotted key path, Requirement 10.1, 10.2, 8.3):

| Reason          | Message                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------- |
| `unset`         | `Configuration value '<key>' in <file> has not been set. Owner decision required.`             |
| `unknown_key`   | `Configuration key '<key>' does not exist in <file>.`                                          |
| `invalid_type`  | `Configuration value '<key>' in <file> is invalid: expected <type>.`                           |
| `invalid_value` | `Configuration value '<key>' in <file> is invalid: <rule text>.`                               |
| `file_missing`  | `Configuration file <path> could not be read: <system message>.`                               |
| `yaml_syntax`   | `Configuration file <path> contains invalid YAML: <parser message>.`                           |
| `contract`      | Rule-specific text, for example `... at least two distinct vendors are required (FR-PANEL-3).` |

### `files.ts`

```ts
export type ConfigFileId = "procedure" | "model" | "copy";
export const CONFIG_FILES = {
  procedure: {
    fileName: "psychometric-procedure.yaml",
    schema: procedureSchema,
  },
  model: { fileName: "model-config.yaml", schema: modelSchema },
  copy: { fileName: "copy-text.yaml", schema: copySchema },
} as const;
export type ConfigData<F extends ConfigFileId> = z.infer<
  (typeof CONFIG_FILES)[F]["schema"]
>;
```

### `paths.ts`

```ts
export interface LoadOptions {
  configDir?: string;
}
export function resolveConfigDir(
  options?: LoadOptions,
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string;
```

Precedence (Requirement 12): `options.configDir` → `env.APP_CONFIG_DIR` (when non-empty) → `path.resolve(cwd, "app-config")`. A relative value is resolved against `cwd`. No absolute path is hard-coded. The function is pure given its arguments, which makes it testable with fast-check.

### `parse.ts` (pure)

```ts
export function parseConfigText<F extends ConfigFileId>(
  file: F,
  text: string,
  sourcePath: string,
): ConfigData<F>;
```

1. `YAML.parse(text, { uniqueKeys: true, prettyErrors: true })`. A `YAMLParseError` or a multi-document input becomes `ConfigError(reason: "yaml_syntax", key: sourcePath)`.
2. `schema.safeParse(raw)`. On failure, the first issue becomes a `ConfigError`:
   - `invalid_type` → key = `issue.path.join(".")`, text `expected <issue.expected>`.
   - `unrecognized_keys` → key = `[...issue.path, issue.keys[0]].join(".")`, reason `unknown_key`.
   - `too_small`, `too_big`, `invalid_value`, custom → `invalid_value` with the rule text from the field builder.
3. The full zod issue list is attached as `cause` for debugging.

### `schemas/fields.ts` — field categories

Each builder wraps its base type with `emptyToNull` (`z.preprocess(v => v === "" ? null : v, ...)`) and `.nullish()` (D5).

| Builder               | Base rule                                | Used for                                                                                                                                           |
| --------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unitInterval()`      | finite number, 0 ≤ x ≤ 1                 | `i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `structural_screening.wto_threshold`, `structural_screening.stability_threshold` |
| `unboundedNumber()`   | finite number                            | `definitional_correspondence_threshold`, `distinctiveness_threshold` (Requirement 8.11), `latent_trait_mean`                                       |
| `positiveInt()`       | integer > 0                              | counts, iterations, rounds, `boot_iterations`, tier minimums, `max_pool_size`, `min_citations_per_decision`, `max_tokens`, `embedding.dimensions`  |
| `positiveNumber()`    | number > 0                               | `pool_multiplier`, `persona_multiplier`, `latent_trait_sd`, `timeout_seconds`                                                                      |
| `seed()`              | integer ≥ 0                              | `structural_screening.random_seed`, `simulation.sampling_seed`                                                                                     |
| `correlation()`       | −1 ≤ x ≤ 1                               | `latent_factor_correlation`                                                                                                                        |
| `nonNegativeNumber()` | number ≥ 0                               | `temperature`                                                                                                                                      |
| `methodName()`        | non-empty string                         | `network_method`, `community_algorithm`, `uva_method`, `bootstrap_type`, `latent_trait_distribution`, `vendor`, `model`, `provider`                |
| `optionList()`        | array of non-empty strings, min length 1 | `relevance_options`, `distinctiveness_options`                                                                                                     |
| `enumOf([...])`       | literal union                            | `uncertain_handling: "disabled" \| "missing"`                                                                                                      |

Zod 4 rejects `Infinity` and `NaN` in `z.number()`, so YAML `.inf` and `.nan` are rejected for every numeric field.

Every section is a `z.strictObject` (Requirement 8.4). Sections themselves are never nullable, which keeps the shape walk in D6 simple.

### `access.ts` (pure)

```ts
export function isNullValue(v: unknown): boolean; // null | undefined | ""
export function schemaHasPath(schema: z.ZodObject, keyPath: string): boolean;
export function listLeafPaths(schema: z.ZodObject): string[]; // every non-section key, dotted
export function resolveKey(
  schema: z.ZodObject,
  data: unknown,
  keyPath: string,
  sourcePath: string,
): unknown; // throws ConfigError unknown_key | unset
```

`schemaHasPath` walks `schema.shape`; a segment that is a `ZodObject` is a section, any other schema is a leaf. A path that ends at a section, passes through a leaf, or names a key missing from the shape is `unknown_key`. `0`, `false` and `[]` are set values (Requirement 10.7).

### `loader.ts`

```ts
export function loadConfig<F extends ConfigFileId>(
  file: F,
  options?: LoadOptions,
): ConfigData<F>;
export function clearConfigCache(): void;
```

- Reads nothing at import time (Requirement 9.1). `node:fs` and `yaml` are imported statically, but they are only called inside `loadConfig`.
- Cache: `Map<string, unknown>` keyed by `` `${resolvedDir}\u0000${file}` ``. The same directory reuses the cached value without reading again (Requirement 9.3). A different `APP_CONFIG_DIR` or explicit directory gives a different cache key.
- A failed load is not cached, so a fixed file is picked up on the next call.
- `index.ts` exports functions only. No instance is created at module scope (Requirement 9.5).

### `get.ts`

```ts
// Typed access: P is checked at compile time against the schema.
export function get<F extends ConfigFileId, P extends KeyPath<ConfigData<F>>>(
  file: F,
  keyPath: P,
  options?: LoadOptions,
): NonNullable<PathValue<ConfigData<F>, P>>;

// Dynamic access for tests and generic tooling.
export function getByPath(
  file: ConfigFileId,
  keyPath: string,
  options?: LoadOptions,
): unknown;

export function isSet(
  file: ConfigFileId,
  keyPath: string,
  options?: LoadOptions,
): boolean;
```

- `KeyPath<T>` is a recursive template-literal type that produces dotted paths through nested objects and stops at arrays and primitives (D8).
- There is no default-value parameter (Requirement 10.5) and no `getOptional`.
- `isSet` returns `false` for a Null_Value and `true` otherwise. It never throws for an unset or unknown key (an unknown key returns `false`). It does propagate file-level errors, because a broken file is not a decision the owner skipped.

Example use in an agent:

```ts
import { get, ConfigError } from "@/lib/config";

try {
  const iCvi = get("procedure", "content_panel.i_cvi_threshold"); // number
  // ... screen items with iCvi
} catch (e) {
  if (e instanceof ConfigError && e.reason === "unset") {
    // stop the pipeline and surface e.key to the owner
  }
  throw e;
}
```

### `ega.ts`

```ts
export const EGA_CONTRACT_FIELDS = [
  "wto_threshold",
  "stability_threshold",
  "boot_iterations",
  "network_method",
  "community_algorithm",
  "random_seed",
  "uva_method",
  "bootstrap_type",
] as const;
export type EgaContractField = (typeof EGA_CONTRACT_FIELDS)[number];

export interface EgaRequestConfig {
  wto_threshold: number;
  stability_threshold: number;
  boot_iterations: number;
  network_method: string;
  community_algorithm: string;
  random_seed: number;
  uva_method: string;
  bootstrap_type: string;
}

export function buildEgaConfigFrom(
  section: StructuralScreening,
): EgaRequestConfig; // pure
export function buildEgaConfig(options?: LoadOptions): EgaRequestConfig; // loads, then calls the pure version
```

- The `structural_screening` schema shape is declared with `satisfies Record<EgaContractField, z.ZodType>`, so a missing contract field fails the type check.
- The builder iterates `EGA_CONTRACT_FIELDS` in order. The first Null_Value throws `ConfigError(key: "structural_screening.<field>", reason: "unset")` before any object is built (Requirement 11.3).
- After all fields are set, `uva_method.toLowerCase() !== "mbr"` throws `ConfigError(key: "structural_screening.uva_method", reason: "contract")`, citing the R service rule (Requirement 11.4).
- The output holds exactly the eight keys with values copied unchanged, including the original case of `uva_method` (Requirement 11.2). Extra `structural_screening` keys are never copied (Requirement 4.3).
- The module does not read `R_SERVICE_URL` (Requirement 11.6).

### `models.ts`

```ts
export interface Judge {
  id: string;
  vendor: string;
  model: string;
  temperature: number;
}
export const PROMPT_STAGES = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel_relevance",
  "content_panel_distinctiveness",
  "persona_simulator",
  "reporter",
] as const;
export function getJudgesFrom(judges: readonly RawJudge[]): Judge[]; // pure
export function getJudges(options?: LoadOptions): Judge[];
export function getPromptVersion(stage: string, options?: LoadOptions): string;
```

- `getJudgesFrom` checks judges in list order and fields in the order `vendor`, `model`, `temperature`. The first Null_Value throws `ConfigError(key: "stages.content_panel.judges.<i>.<field>", reason: "unset")` (Requirement 6.11).
- It then counts distinct vendors, compared case-insensitively after trimming. Fewer than two throws `ConfigError(key: "stages.content_panel.judges", reason: "contract")` with a message citing FR-PANEL-3 (Requirement 6.12). The vendor count is checked after the null check, so with all-`null` judges the error names a null field.
- `getPromptVersion` throws `ConfigError(key: "prompt_versions.<stage>", reason: "unknown_key")` for a stage not in the schema (Requirement 13.4).

### `hash.ts`

```ts
export function normalizeLineEndings(text: string): string; // "\r\n" -> "\n"
export function hashConfigText(text: string): string; // sha256 hex of normalized UTF-8
export function getConfigHash(
  file: ConfigFileId,
  options?: LoadOptions,
): string;
export function getConfigHashes(
  options?: LoadOptions,
): Record<ConfigFileId, string>;
```

The hash is taken over the file text, not the parsed object, so comment edits also change the version (FR-REP-1 cites "config version"). `getConfigHash` reads the file but does not validate it. `.gitattributes` adds `app-config/** text eol=lf`, so checkouts on Windows and Linux produce the same bytes. The normalisation also covers files edited locally with CRLF (Requirement 13.1).

## Data Models

### `app-config/psychometric-procedure.yaml`

Comments carry literature reference values only for undecided fields. Field values never hold them (Requirements 3.16, 3.17).

```yaml
# Psychometric procedure configuration — The Constructors
# Every null is an undecided owner value. Reading it throws ConfigError.
# Literature reference values appear in comments only and are never defaults.

item_generation:
  # Owner decision. A reference length, not a quota (PRD FR-ITEM-4).
  target_items_per_dimension: 5
  pool_multiplier: null # positive number; PRD FR-ITEM-4 mentions about 3x the reference
  max_pool_size: null # positive integer

language_review: # PRD FR-LANG-2
  defect_flags: # remove or revise the item
    - double_barreled
    - negation_multiple
    - ambiguous_reference
    - jargon
    - identity_bias
    - format_mismatch
  attribute_flags: # recorded only
    - negation_single
    - direction
    - absolute_term
    - endorsement_extreme
    - colloquial_or_dated
    - wordy
    - reading_load
    - time_frame
    - negative_affect_term
    - evaluative_loading
    - affect_without_object
    - hypothetical
    - indicator_fit
    - surface_redundancy # scale level
    - direction_mixed # scale level
    - published_item_similarity

# LLM content screening (not content validity). An "Uncertain" rating is
# recorded as "Uncertain" and is never coerced to another option (PRD FR-PANEL-4).
content_panel:
  i_cvi_threshold: null # 0..1; reference: I-CVI >= .78 (Polit & Beck 2006)
  s_cvi_ave_threshold: null # 0..1; reference: S-CVI/Ave >= .90 (Polit & Beck 2006)
  kappa_star_threshold: null # 0..1; reference: k* > .74 (Polit & Beck 2006)
  definitional_correspondence_threshold: null # reference: c > .88 (Colquitt et al. 2019; formula pending owner verification)
  distinctiveness_threshold: null # reference: d > .35 (Colquitt et al. 2019; formula pending owner verification)
  max_revision_rounds: null # positive integer
  # Owner decision (PRD FR-ITEM-9).
  min_items_per_dimension: 3
  # Reference format: the 4-point relevance scale used for I-CVI (Polit & Beck 2006).
  relevance_options: null
  # Reference format: the Colquitt et al. (2019) rating format for c and d, pending owner verification.
  distinctiveness_options: null

# Structural semantic screening (AI-GENIE). Keys are exactly the /ega config
# fields in .kiro/steering/03-statistics-contract.md. Any extra key added here
# is never sent to the R service.
structural_screening:
  wto_threshold: null # 0..1
  stability_threshold: null # 0..1
  boot_iterations: null # positive integer
  network_method: null
  community_algorithm: null
  random_seed: null # integer >= 0
  uva_method: null # the R service accepts only "mbr"
  bootstrap_type: null

# Technical rehearsal (smoke test) — not validation.
# Personas are sampled by code from these latent-trait parameters (PRD FR-SIM-2).
simulation:
  persona_multiplier: null # positive number
  latent_trait_distribution: null
  latent_trait_mean: null
  latent_trait_sd: null # > 0
  latent_factor_correlation: null # -1..1
  sampling_seed: null # integer >= 0
  uncertain_handling: null # allowed: disabled | missing (PRD FR-SIM-3)

feedback_tiers: # PRD FR-RESP-3
  tier2_min: null # positive integer
  # Owner decision: norms tier at 1000 respondents.
  tier3_min: 1000

rewrite: # PRD FR-ITEM-9
  max_rounds_business: null
  max_rounds_scientist: null

interview:
  max_iterations: null
  # Provisional; to be finalized in the interviewer-agent spec.
  checklist_items:
    - construct_definition
    - target_population
    - intended_dimensions
    - response_format
    - context_of_use

literature:
  max_iterations: null
  min_citations_per_decision: null
```

The file contains no `cfa_reference_fit` key, no CFI/TLI/RMSEA/SRMR text, no persona demographics and no `sampling_strategy` (Requirements 3.18, 5.3). The only non-null values are the three Owner_Decided_Values and the three lists `defect_flags`, `attribute_flags` and `checklist_items`.

Schema refinement on `language_review`: the two flag lists are disjoint and contain no duplicates.

### `app-config/model-config.yaml`

No example vendor or model names appear in comments or example entries (Requirement 6.7). Once the owner chooses providers, the `vendor`, `model` and `provider` fields hold real names; that is an expected Owner_Edit, not a defect.

```yaml
# Model configuration per pipeline stage. Provider choice is open (PRD §14 #1).
stages:
  interviewer:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }
  literature:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }
  item_writer:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }
  language_reviewer:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }
  content_panel:
    # Judges must come from at least two distinct vendors (PRD FR-PANEL-3).
    judges:
      - { id: judge_1, vendor: null, model: null, temperature: null }
      - { id: judge_2, vendor: null, model: null, temperature: null }
  persona_simulator:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }
  reporter:
    {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    }

embedding:
  provider: null
  model: null
  dimensions: null

prompt_versions:
  interviewer: "0.1.0"
  literature: "0.1.0"
  item_writer: "0.1.0"
  language_reviewer: "0.1.0"
  content_panel_relevance: "0.1.0"
  content_panel_distinctiveness: "0.1.0"
  persona_simulator: "0.1.0"
  reporter: "0.1.0"
```

The committed file uses block style; flow style above is for brevity. Schema notes: a stage entry is a strict object of the five fields; `judges` is an array (min length 1) of strict `{ id: non-empty string, vendor, model, temperature }` with unique `id`; `prompt_versions` is a strict object of non-empty strings keyed by `PROMPT_STAGES`.

### `app-config/copy-text.yaml`

```yaml
informed_consent:
  title: "Informed consent"
  body: null # open question, PRD §14 #6
  agree_button: "I agree"
  decline_button: "No thanks"
  placeholders: ["{data_policy}"]

clinical_warning:
  scientist:
    title: "Clinical construct warning"
    body: null # open question, PRD §14 #6
    proceed_button: "Proceed"
    cancel_button: "Revise request"
    placeholders: ["{construct_name}"]
  business:
    redirect_message: null # open question, PRD §14 #6
    accept_button: "Use the suggested construct"
    revise_button: "Revise request"
    placeholders: ["{construct_name}", "{alternative_construct}"]

validity_ladder:
  content_screening: "Passed LLM content screening"
  structural_screening: "Passed structural semantic screening"
  technical_rehearsal: "Passed technical rehearsal (smoke test)"
  human_data: "Human data"
  norms: "Norms"

labels:
  llm_content_screening: "LLM content screening"
  structural_screening: "Structural semantic screening"
  simulation: "technical rehearsal (smoke test) — not validation"

statements:
  llm_judges: "LLM judges were used for relevance and distinctiveness screening. These are not independent human experts."
  structural_screening: "Items were screened for semantic redundancy and instability using embedding-based network analysis. This is not equivalent to factor analysis of human responses."

result_phrasing:
  allowed:
    - "Your score on {dimension} is higher than {percentile}% of respondents so far"

business_disclaimer: "This output is a draft for review by a qualified professional. It is not a selection-ready hiring test."

errors:
  config_null: "Configuration value '{key}' has not been set. Owner decision required."
  config_invalid: "Configuration value '{key}' is invalid: {reason}"
```

Schema notes: the three open-question texts use a nullable string builder; every other text is a required non-empty string. Refinements check that each `placeholders` entry matches `^\{[a-z_]+\}$`, that `errors.config_null` contains `{key}`, and that `errors.config_invalid` contains `{key}` and `{reason}` (Requirement 7.11).

### `.env.example`

```dotenv
# Directory holding the app-config YAML files. Default: ./app-config
APP_CONFIG_DIR=
# R statistics service (plumber). Default from 03-statistics-contract.
R_SERVICE_URL=http://localhost:8000
```

### `.gitattributes`

```
app-config/** text eol=lf
```

### `app-config/README.md`

Sections, following Requirement 15:

1. Purpose of each file.
2. Owner decision process: find the `null` key (the `ConfigError` message names it), decide the value, edit the YAML, record the decision in the journal (`notes/kiro-journal.md`), and re-run `npm test`.
3. Current Owner_Decided_Values: `item_generation.target_items_per_dimension` (5), `content_panel.min_items_per_dimension` (3), `feedback_tiers.tier3_min` (1000).
4. Reading a `null` value throws `ConfigError` and stops the pipeline.
5. Literature reference values appear in comments only and are never defaults; sources: Polit & Beck (2006), Almanasreh et al. (2019), Colquitt et al. (2019) for c and d, with formulas pending owner verification.
6. The TypeScript example from the `get.ts` section.
7. `APP_CONFIG_DIR` and `buildEgaConfig()`, including the rule that only `mbr` is accepted for `uva_method`.

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

The properties target the pure core (D3): `parseConfigText`, `resolveKey`/`isNullValue`, `buildEgaConfigFrom`, `getJudgesFrom`, `resolveConfigDir` and `hashConfigText`. Generators live in `__tests__/arbitraries.ts`. Each one builds a valid config object field by field from the same category rules as `schemas/fields.ts`, and each nullable leaf is independently `null`, absent, `""` or a valid value.

Overlapping criteria were merged during reflection: 10.1, 10.4 and 14.5 share the first property; 10.3, 10.6 and 10.7 share the second; 8.5 is covered by the null-including generator of the round-trip property; 8.7 to 8.11 form one model-based number-rule property; 4.3, 11.1, 11.2 and 14.6 form the exact-keys builder property. Requirements about file contents, scaffold files and README text are example or smoke tests (see Testing Strategy), not properties.

All property tests run on configurations the generators build in memory, or on fixture YAML written to temporary directories (`fs.mkdtempSync`). No property test reads a committed `app-config/` file, so the null-handling properties (Properties 1, 9, 11 and the others below) keep verifying the owner-decision behaviour even after the owner replaces committed `null` values with real ones.

### Property 1: Unset keys fail with the key path

_For any_ valid configuration of any Config*File and \_for any* leaf key path whose value is a Null_Value (`null`, absent or `""`), reading that path throws a `ConfigError` whose `key` equals the path, whose `reason` is `unset`, and whose message contains the full dotted path and the text "Owner decision required".

**Validates: Requirements 10.1, 10.4, 10.7, 14.2, 14.5**

### Property 2: Set values are returned unchanged and `isSet` agrees

_For any_ valid configuration and _for any_ leaf key path, `isSet` never throws and returns `false` exactly when the value is a Null_Value; when it returns `true`, `resolveKey` returns a value deep-equal to the validated value. The values `0`, `false` and `[]` count as set.

**Validates: Requirements 10.3, 10.6, 10.7**

### Property 3: Unknown key paths fail with the key path

_For any_ dotted string that is not a leaf path of the file's schema (including paths that stop at a section or continue past a leaf), reading it throws a `ConfigError` with `reason` `unknown_key` whose message contains that string.

**Validates: Requirements 10.2, 14.3**

### Property 4: YAML round trip

_For any_ valid configuration object `x` of any Config_File, including objects with `null` leaves, `parseConfigText(file, YAML.stringify(x))` succeeds and returns an object deep-equal to `parseConfigText` applied to `x` once (absent and `""` leaves normalise to the same result on both sides).

**Validates: Requirements 8.2, 8.5, 14.8**

### Property 5: Wrong types are rejected with key and expected type

_For any_ valid configuration and _for any_ leaf, replacing that leaf with a non-null value of a different JSON type (string for a number, number for a string, object for a list, and so on) makes `parseConfigText` throw a `ConfigError` with `reason` `invalid_type` (or `invalid_value` for enum and list-element mismatches) whose `key` is the leaf path and whose message names the expected type.

**Validates: Requirements 8.3, 14.4**

### Property 6: Unknown keys in a file are rejected

_For any_ valid configuration, _for any_ section (including the root) and _for any_ key name not defined in that section's schema, inserting that key with any value makes `parseConfigText` throw a `ConfigError` with `reason` `unknown_key` whose `key` is the section path joined with the inserted name.

**Validates: Requirements 8.4, 14.4**

### Property 7: Number rules match the field category

_For any_ numeric field and _for any_ finite number `n`, `parseConfigText` accepts a configuration with that field set to `n` exactly when `n` satisfies the field's category rule: positive integer for counts, iterations and rounds (including `boot_iterations`); greater than 0 for `pool_multiplier` and `persona_multiplier`; integer ≥ 0 for `random_seed` and `sampling_seed`; within [0, 1] for `i_cvi_threshold`, `s_cvi_ave_threshold`, `kappa_star_threshold`, `wto_threshold` and `stability_threshold`; and any finite number for `definitional_correspondence_threshold` and `distinctiveness_threshold`. On rejection the `ConfigError` key is the field path.

**Validates: Requirements 8.7, 8.8, 8.9, 8.10, 8.11, 14.4**

### Property 8: The /ega builder returns exactly the contract fields

_For any_ `structural_screening` section in which all eight Ega*Contract_Fields hold valid non-null values (`uva_method` being `mbr` in any letter case), and \_for any* set of extra keys with any values, `buildEgaConfigFrom` returns an object whose key set equals `EGA_CONTRACT_FIELDS` and whose value for each key is identical to the input value.

**Validates: Requirements 4.3, 11.1, 11.2, 14.6**

### Property 9: The /ega builder rejects any null contract field

_For any_ `structural_screening` section and _for any_ non-empty subset of Ega_Contract_Fields set to a Null_Value, `buildEgaConfigFrom` throws a `ConfigError` whose key is `structural_screening.<f>`, where `f` is the first field of the subset in `EGA_CONTRACT_FIELDS` order, and returns no object.

**Validates: Requirements 11.3, 14.7**

### Property 10: The /ega builder accepts only `mbr` for `uva_method`

_For any_ otherwise valid `structural_screening` section and _for any_ non-empty string `s` as `uva_method`, `buildEgaConfigFrom` succeeds exactly when `s.toLowerCase() === "mbr"`, and otherwise throws a `ConfigError` with key `structural_screening.uva_method`.

**Validates: Requirements 11.4**

### Property 11: Judges with a null field name the first null field

_For any_ non-empty judge list in which at least one `vendor`, `model` or `temperature` is a Null_Value, `getJudgesFrom` throws a `ConfigError` whose key is `stages.content_panel.judges.<i>.<field>` for the first null field in list order, then field order `vendor`, `model`, `temperature`.

**Validates: Requirements 6.11**

### Property 12: Judges need at least two distinct vendors

_For any_ non-empty judge list with every field set, `getJudgesFrom` succeeds exactly when the number of distinct vendors (trimmed, case-insensitive) is at least two; otherwise it throws a `ConfigError` with key `stages.content_panel.judges` whose message cites FR-PANEL-3.

**Validates: Requirements 6.12**

### Property 13: Prompt versions resolve only for known stages

_For any_ string `s`, `getPromptVersion(s)` returns the configured string when `s` is in `PROMPT_STAGES`, and otherwise throws a `ConfigError` whose key is `prompt_versions.<s>`.

**Validates: Requirements 13.4**

### Property 14: Config directory precedence

_For any_ explicit directory value, _for any_ `APP_CONFIG_DIR` value (unset, empty or a path) and _for any_ working directory, `resolveConfigDir` returns the explicit directory when given, otherwise the non-empty `APP_CONFIG_DIR`, otherwise `<cwd>/app-config`, each resolved against the working directory when relative.

**Validates: Requirements 12.1, 12.2, 12.3, 12.4**

### Property 15: Hash ignores line-ending style

_For any_ string `t` without `\r`, `hashConfigText(t)` equals `hashConfigText(t.replaceAll("\n", "\r\n"))`, and both equal the SHA-256 hex digest of `t` encoded as UTF-8.

**Validates: Requirements 13.1, 14.13**

### Property 16: Hash changes when content changes

_For any_ two strings whose LF-normalised forms differ, `hashConfigText` returns different values.

**Validates: Requirements 13.2**

## Error Handling

Every failure is a `ConfigError`. No function returns `undefined`, a fallback value or a partial object for a config problem.

| Situation                                      | Where detected              | `reason`        | `key`                             | Caller action                              |
| ---------------------------------------------- | --------------------------- | --------------- | --------------------------------- | ------------------------------------------ |
| File missing or unreadable                     | `loader.ts`                 | `file_missing`  | file path                         | Fix deployment or `APP_CONFIG_DIR`         |
| Invalid YAML, duplicate key, several documents | `parse.ts`                  | `yaml_syntax`   | file path                         | Fix the YAML                               |
| Unknown key in a file                          | `parse.ts`                  | `unknown_key`   | dotted path                       | Remove or rename the key                   |
| Wrong type                                     | `parse.ts`                  | `invalid_type`  | dotted path                       | Fix the value                              |
| Number rule, enum or refinement failure        | `parse.ts`                  | `invalid_value` | dotted path                       | Fix the value                              |
| Read of a Null_Value                           | `get()`, builders           | `unset`         | dotted path                       | Stop the pipeline; owner decides the value |
| Read of an undefined path                      | `get()`, `getPromptVersion` | `unknown_key`   | dotted path                       | Programming error; fix the caller          |
| `uva_method` other than `mbr`                  | `buildEgaConfigFrom`        | `contract`      | `structural_screening.uva_method` | Owner sets `mbr`                           |
| Fewer than two judge vendors                   | `getJudgesFrom`             | `contract`      | `stages.content_panel.judges`     | Owner adds a judge from another vendor     |

Rules:

- Validation reports the first zod issue in the message, so the owner fixes one key at a time; the full issue list is kept in `cause`.
- Failed loads are not cached, so a fixed file is used on the next call without a restart.
- `isSet` catches only `unset` and `unknown_key` conditions. File-level and schema errors still throw.
- The `/ega` builder runs before any HTTP request, so a `null` contract value never reaches the R service (`03-statistics-contract`, client rule 4).
- Messages contain no secrets: config files hold none (Requirement 2.2), and errors never include environment variable values except the resolved config directory path.
- Pipeline code that catches `ConfigError` with `reason === "unset"` logs `key` and `file` for traceability (NFR-1) and surfaces the copy-text template `errors.config_null` with `{key}` filled in.

## Testing Strategy

### Tools and configuration

- **vitest** in single-run mode: `npm test` runs `vitest run` (Requirement 14.1). The environment is `node`.
- **fast-check** for every Correctness Property. Each property is implemented by exactly one `fc.assert(fc.property(...), { numRuns: 100 })` test, or a higher `numRuns`; none runs fewer than 100.
- Each property test carries a tag comment in this format:
  `// Feature: config-structure, Property 7: Number rules match the field category`
- Property tests call the pure functions in memory. Only the loader, cache, import and committed-file tests touch the disk, using `fs.mkdtempSync(os.tmpdir())` directories with fixture YAML (Requirement 14.12). No test writes to `app-config/`.

### Property-based tests (`*.property.test.ts`)

| Test file                 | Properties |
| ------------------------- | ---------- |
| `access.property.test.ts` | 1, 2, 3    |
| `parse.property.test.ts`  | 4, 5, 6, 7 |
| `ega.property.test.ts`    | 8, 9, 10   |
| `models.property.test.ts` | 11, 12, 13 |
| `paths.property.test.ts`  | 14         |
| `hash.property.test.ts`   | 15, 16     |

Generator notes:

- Leaf values include the edge cases from Requirement 10.7: `0`, `[]`, `""`, absent and `null`.
- Property 7 uses `fc.double({ noNaN: true, noDefaultInfinity: true })` mixed with `fc.integer()` and boundary constants (`0`, `1`, `-1`, `0.5`, `Number.MIN_VALUE`, `-0`) so each rule is tested on both sides of its boundary.
- Property 5 builds wrong-typed values with `fc.oneof` over strings, numbers, booleans, arrays and objects, filtered to exclude the leaf's own type.
- Property 16 uses `fc.tuple(fc.string(), fc.string())` filtered to different normalised forms.

### Example and edge-case tests

| Test file                  | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `loader.test.ts`           | Missing file and invalid YAML name the file path (8.6); duplicate key rejected; first call reads, second call does not, `clearConfigCache` forces a new read (9.2 to 9.4), checked with a spy on `readFileSync`; `APP_CONFIG_DIR` and explicit directory select different temp dirs (12.1, 12.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `import.test.ts`           | `vi.mock("node:fs")` and `vi.mock("yaml")` with spy functions, then `await import("@/lib/config")`; asserts zero calls (9.1, 14.9) and that every export is a function, class or frozen constant (9.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `get.test.ts`              | Temp-dir fixture: `get` on a `null` key and on a missing key throws `ConfigError` with the key (14.2, 14.3); returns typed values for set keys                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `committed-config.test.ts` | Permanent structural invariants only, all of which survive any Owner_Edit (14.10): the committed files parse and validate against the schemas (14.10); `structural_screening` keys equal `EGA_CONTRACT_FIELDS` (4.1); the Procedure_Config required keys exist (3.2, 3.4, 3.6, 3.8, 3.10, 3.12, 3.14), `content_panel.relevance_options` and `content_panel.distinctiveness_options` exist (3.20), the `simulation` latent-trait keys, `uncertain_handling` and `persona_multiplier` exist (5.1, 5.4, 5.6); every Model_Config stage section other than `content_panel` has the generation keys, the `embedding` section has its keys, and every judge entry has `id`, `vendor`, `model` and `temperature` keys (6.2, 6.5, 6.8); the Copy_Config consent and clinical body keys exist (7.1); the `language_review` defect and attribute flag lists equal the PRD FR-LANG-2 split (`negation_multiple` a defect, `negation_single` an attribute) and are disjoint (3.19). The test asserts no Initial_Content value: it does not check that only the three Owner_Decided_Values are non-null, does not require any model/judge/embedding field to be `null`, and does not call `getJudges()` on the committed file. |
| `committed-text.test.ts`   | Text scans of the committed files, all permanent: no `cfa_reference_fit`, CFI, TLI, RMSEA or SRMR in the procedure file (3.18); the required reference-format and policy comments are present (3.2, 3.8, 3.16, 3.22, 3.23, 3.24, 3.25, 4.4, 5.4, 5.8); no persona demographics or `sampling_strategy` (5.3); no example vendor or model names in `model-config.yaml` comments or example entries, checked against a name blocklist applied only to comment lines and non-value tokens, never to `vendor`/`model`/`provider` values (6.7); no secret-like patterns (`api_key`, `secret`, `token`, `sk-`, `password`) in any file (2.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `copy-text.test.ts`        | Required labels and statements present (7.1, 7.3 to 7.8, 7.11); forbidden phrases absent (7.9, 14.11): `content validity`, `expert panel validation`, `pilot study`, `preliminary evidence`, `factor structure`, and the word `validation` unless preceded by `not `; diagnostic language absent (7.10): `high risk`, `low risk`, `at risk`, `you have`, and a blocklist of condition names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ega-contract.test.ts`     | Reads `.kiro/steering/03-statistics-contract.md`, extracts the `"config": { ... }` block of the `/ega` request schema, and compares its keys to `EGA_CONTRACT_FIELDS` as an ordered list of eight (11.5); `ega.ts` source does not reference `R_SERVICE_URL` (11.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `hash.test.ts`             | Temp-dir fixture written once with CRLF and once with LF gives the same `getConfigHash` (14.13); `.gitattributes` contains `app-config/** text eol=lf` (13.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `scaffold.test.ts`         | `tsconfig.json` has `strict: true` (1.2); `package.json` lists `vitest`, `fast-check` as devDependencies and `zod`, `yaml` as dependencies, and `scripts.test` is `vitest run` (1.4 to 1.6); `src/app` contains only `layout.tsx`, `page.tsx` and optional `globals.css` (1.3); `.env.example` lists `APP_CONFIG_DIR` and `R_SERVICE_URL` (12.5); `.gitignore` still contains `notes/` (1.8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `no-any.test.ts`           | Scans `src/lib/config/**/*.ts` for `: any`, `as any`, `<any>` and `any[]` (8.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Checks outside vitest

- `npm run typecheck` (`tsc --noEmit`) confirms the derived types (8.2), the `satisfies Record<EgaContractField, ...>` check, and that `get()` has no default-value parameter (10.5).
- Review items: Requirement 1.7 (only relevant if a `package.json` appears before implementation), 2.3 (`.kiro/` holds no copies of config values), and README content (Requirement 15).

### Initial_Content and Owner_Edit

The Initial_Content criteria (for example 3.3, 3.5, 3.7, 4.2, 5.2, 6.3, 6.4, 6.6, 6.9, 7.2 — the "set to `null`" and "set to 5/3/1000" statements) describe the files only as this feature first creates them. They are satisfied by the committed YAML shown in the Data Models section and confirmed by a one-time creation-time review, **not** by any permanent test. No committed-file test asserts an Initial_Content value, because the owner is expected to replace `null` values with real thresholds, vendors and models as early as the next day.

Owner_Edit conformance (Requirements 2.4, 3.26, 4.5, 5.9, 6.13, 7.12): every assertion in `committed-config.test.ts` and `committed-text.test.ts` is a permanent structural invariant, so an Owner_Edit that replaces a `null` with a value passing schema validation — a decided threshold, a chosen `vendor`/`model`/`provider`, approved consent or clinical body text — keeps all committed-file tests green. The null-decision behaviour those edits change is covered only by the property tests on generated and temp-dir fixtures, which do not read the committed files.

### Why not more property tests

The YAML files, README, scaffold and copy-text wording are fixed artifacts. Their requirements do not vary with input, so example tests and text scans check them in one run. Property tests are limited to the loader logic, where input variation finds bugs.

## References

- zod 4 documentation: [zod.dev](https://zod.dev) (`z.strictObject`, issue codes, number rules)
- `yaml` package: [eemeli.org/yaml](https://eemeli.org/yaml/) (`parse` options `uniqueKeys`, `prettyErrors`; `stringify`)
- fast-check: [fast-check.dev](https://fast-check.dev)
- vitest: [vitest.dev](https://vitest.dev) (`vitest run`, `vi.mock`)
- Next.js App Router: [nextjs.org/docs/app](https://nextjs.org/docs/app)
- Project sources: `requirements.md` (this folder), `notes/PRD.md` §7, §9, §10, §14, `.kiro/steering/00-project-rules.md`, `01-psychometric-standards.md`, `02-strands-agents-guide.md`, `03-statistics-contract.md`
