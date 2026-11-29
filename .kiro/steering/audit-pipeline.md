---
inclusion: manual
---

# Pipeline Audit (`/audit-pipeline`)

A repeatable, read-only audit of the codebase against the project's honesty and traceability rules. The output is a checklist report in chat.

## Rules for the audit

- **Read-only.** Do not fix anything during the audit, and write no file. List fixes as follow-ups in the report.
- **Evidence or no PASS.** A check passes only with file:line evidence for the code that enforces it. "I found nothing wrong" without evidence of the enforcing code is not a PASS.
- **N/A when the code does not exist yet,** with the reason (for example "no `src/agents/` yet; owned by the agent specs"). Do not assume planned code will be correct.
- **FAIL with the offending location,** quoted briefly, and the rule it breaks.
- Search with the grep tool across `src/`, `supabase/`, `r-service/`, `app-config/` and `src/agents/prompts/`. Exclude `notes/`, `node_modules/` and `.kiro/`, except where a check names a `.kiro/` file.
- Values inside `TEST ONLY` / `PROBE ONLY` labeled fixtures and tests are allowed and are not findings.

## Checks

### 1. Ethical labels come from copy-text keys

- Search: user-facing strings in components, report builders, API responses and prompts for ladder, stage and disclaimer wording; compare with `app-config/copy-text.yaml` keys.
- PASS: every such label is read through the copy-text accessor; no forbidden phrase from the `copy-text.test.ts` list (config-structure design) appears outside that test.
- FAIL: inline label text, or a forbidden phrase in code, SQL messages or prompts.

### 2. Null config stops the run

- Search: reads of psychometric fields; `??`, `||`, default parameters or `isSet(...) ? ... : <literal>` near them; catches of `ConfigError`.
- PASS: psychometric values are read through `get()` or `buildEgaConfig`; no fallback; `ConfigError` stops the pipeline and is logged with `key` and `file`.
- FAIL: any fallback value, a swallowed `ConfigError`, or a psychometric value read from somewhere other than the loader.

### 3. Traceability fields are written

- Search: writes to `agent_decisions`, `stage_results`, `dropped_items`, `interrupts`, `item_edits`, `pipeline_runs`.
- PASS: each agent call and decision records model id and version, provider, temperature and sampling parameters, prompt version, decision, rationale (when the agent decided without asking), timestamp and context; each dropped item records stage, reason, metric value, threshold and config hash.
- FAIL: an agent call or decision path with no write, or a write missing any listed field.

### 4. Simulated data never reaches human tables or reports as human data

- Search: every read and write of `sim_personas`, `sim_responses`, `sim_cfa_rehearsals`; queries, views, triggers and RPCs touching `human_responses`, `response_count`, aggregates and catalog functions.
- PASS: no path moves `sim_*` data into human tables, counts or aggregates; reports label simulated results as a technical rehearsal (smoke test).
- FAIL: a join, union, view, trigger or code path linking simulated and human data, or a report showing simulated results as responses, norms or validation.

### 5. No invented numbers, citations or DOIs

- Search: numeric literals that look like thresholds, cut-offs, loop limits or tiers in `src/`, `supabase/`, `r-service/` (outside TEST ONLY / PROBE ONLY) and prompts; DOI patterns (`10.\d{4,}/`) and author-year citations in code, migrations, seeds and prompts.
- PASS: thresholds come only from `app-config/`; literature values appear only in YAML comments; DOIs and citations come only from literature-tool results or owner-verified seed sources.
- FAIL: a hardcoded threshold, a citation or DOI typed into code, a migration, a seed or a prompt.

### 6. No model names outside `model-config.yaml`

- Search: vendor and model identifiers in code, prompts, comments and docs outside the `vendor`, `model` and `provider` values of `app-config/model-config.yaml`.
- PASS: models are built only from config values through one model factory. The model factory module (one file) may import provider classes from their SDK subpaths and map a vendor key to its class; model ids are never in code, including in the factory.
- FAIL: any hardcoded model id or vendor name, including in comments and examples.

## Report format

```markdown
# Pipeline audit — YYYY-MM-DD

| #   | Check                                    | Result            | Evidence (file:line) | Note |
| --- | ---------------------------------------- | ----------------- | -------------------- | ---- |
| 1   | Ethical labels from copy-text keys       | PASS / FAIL / N/A | `src/...:42`         | …    |
| 2   | Null config stops the run                | …                 | …                    | …    |
| 3   | Traceability fields written              | …                 | …                    | …    |
| 4   | Simulated data separated from human data | …                 | …                    | …    |
| 5   | No invented numbers, citations or DOIs   | …                 | …                    | …    |
| 6   | No model names outside model-config.yaml | …                 | …                    | …    |

## FAIL items

1. <check #> — `file:line`: <quoted snippet>. Breaks: <rule>. Suggested fix: <one line>.

## Not yet auditable

- <check #>: <reason, owning spec>
```

A check may have several evidence rows; use one row per location. End with the FAIL list even when it is empty ("None").
