---
inclusion: fileMatch
fileMatchPattern: ["app-config/**", "src/lib/config/**"]
---

# Runtime Configuration (`app-config/`)

Rules for editing the runtime YAML files and the loader in `src/lib/config/`. The approved design is `.kiro/specs/config-structure/` (requirements.md, design.md). The files themselves are the source of truth for values; this steering file never repeats them.

Files (planned by config-structure, named here by plain path until they exist):

- `app-config/psychometric-procedure.yaml`: thresholds, loop bounds, multipliers, language-review flag lists, panel option lists, structural screening (`/ega`) fields, simulation parameters, feedback tiers.
- `app-config/model-config.yaml`: vendor, model and generation settings per stage, panel judges, embedding model, prompt versions.
- `app-config/copy-text.yaml`: all user-facing text (see `user-facing-copy.md`).
- `app-config/pipeline-runtime.yaml`: operational intervals, timeouts, attempt and run limits. All values are owner decisions and `null` until set.
- `app-config/README.md`: how the owner decides values.

## Null means undecided

**Rule:** `null`, an absent key and `""` all mean "the owner has not decided". A null is valid when the file is parsed and becomes a `ConfigError` (reason `unset`, naming the key) only when code reads it.

**Why:** the pipeline can start and run every stage whose values are decided, and stops exactly at the first missing decision, with a message the owner can act on.

```ts
// Pattern
const iCvi = get("procedure", "content_panel.i_cvi_threshold"); // throws ConfigError if null

// Anti-patterns
const iCvi = get("procedure", "content_panel.i_cvi_threshold") ?? DEFAULT_I_CVI;
const iCvi = isSet("procedure", "content_panel.i_cvi_threshold") ? get(...) : FALLBACK;
const prompt = `Drop items with I-CVI below ${HARDCODED}`; // threshold inside a prompt string
```

Use `isSet` only to decide whether to ask the owner or skip an optional feature, never to substitute a value.

## No defaults in the loader

**Rule:** the loader supplies no default for any psychometric field and has no default-value parameter. Schemas accept `null` for every psychometric, model and generation field.

**Why:** a default would turn a missing decision into a silent one, and the report would cite a value nobody chose.

## Literature reference values

**Rule:** literature reference values appear only in YAML comments on the corresponding key, in the reference format the config-structure design shows (value range, reference value, source). They are never a field value and never appear in code, prompts or steering.

**Why:** the owner sees the reference point while deciding, but the decision stays explicit.

## Owner edits only

**Rule:** do not change a `null` to a number, or name a vendor or model, unless the owner has given that value in the conversation. When the owner does, change only that key and say which key changed.

**`psychometric-procedure.yaml` is edited by the owner by hand.** The `config-guard` hook (`.kiro/hooks/config-guard.json`, script `.kiro/hooks/scripts/config-guard.mjs`) blocks every agent write, edit, append and delete on that file once it exists, whatever the key or value. Creating the file when it does not exist is allowed, so the config-structure spec can write its Initial_Content. When a value needs to change, name the key and the value for the owner instead of retrying; do not work around the hook through the shell or another tool. `model-config.yaml` and `copy-text.yaml` are not guarded, and the owner-edit rule above still applies to them.

## Model and vendor names

**Rule:** vendor and model names appear only as values of `vendor`, `model` and `provider` keys in `model-config.yaml`. Never in comments, example entries, code, prompts or steering. The model factory module (one file) may import provider classes from their SDK subpaths and map a vendor key to its class; model ids are never in code, including in the factory.

**Why:** the vendors are decided, but the mapping to stages is not, and a name in a comment or example reads as a recommendation that the committed-text test would reject.

## `/ega` fields

The `structural_screening` section holds exactly the `/ega` config fields of `r-service/CONTRACT.md`, typed by `EGA_CONTRACT_FIELDS`. Add a contract field in the contract, the constant and the YAML in the same change; the contract test compares them.

## Hashing

Reports cite the config version as a SHA-256 over the file text with line endings normalized to LF. Keep `app-config/** text eol=lf` in `.gitattributes`.
