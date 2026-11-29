---
inclusion: always
---

# Core Rules

Hard rules for all work on The Constructors. Each rule says why, so edge cases can be judged by the reason.

## Owner decisions

**Rule:** psychometric thresholds, loop bounds, multipliers, seeds, method names, model providers, formulas and copy text marked open are decided by the owner. Never invent, estimate or pick a "reasonable default". When a task needs an undecided value, stop and ask.

**Why:** the reports cite these values as the basis for dropping items. A value the AI chose would look like a methodological decision nobody made.

Open questions (update this list when the owner decides):

1. All numeric thresholds in `app-config/`: panel cut-offs, wTO and bootEGA stability, loop limits, the remaining feedback tiers.
2. Exact Hinkin–Tracey c/d formulas (to verify against Colquitt et al., 2019).
3. Embedding model for structural screening.
4. Report contents and export format for Scientists.
5. Informed-consent and clinical-construct warning text.
6. Crisis help-resource behaviour in the interview.
7. Respondent identification rules for Business scales.
8. Respondent-side screens: catalog, search, fill-in details.

Decided: model vendors (values live only in app-config/model-config.yaml).

Anti-pattern: "The literature usually uses this cut-off, so I set it." Pattern: leave the field `null`, name the key, and ask.

## Null config stops the run

**Rule:** undecided config values are `null`. Code reads psychometric values through the config loader, which throws `ConfigError` naming the key; the pipeline stops and reports it. No fallback (`??`, `||`, default parameters) for a psychometric field.

**Why:** a fallback hides the missing decision and the report would cite a number no one set. Details: `app-config.md`.

## Traceability (NFR-1)

**Rule:** every agent execution and pipeline decision persists at least: model id and version, temperature and sampling parameters, prompt version, the decision and its rationale when the agent decides without asking, timestamp, and execution context (run, stage, item, indicator). Every dropped item records stage, reason, metric value, threshold and config version.

**Why:** outputs are not deterministic; the report must be able to explain every item that was dropped and every choice made for the creator.

## Security

- Secrets only in environment variables. Never in code, config, steering, logs or test fixtures.
- Database access uses parameterized queries or the Supabase client, never string interpolation.
- Validate input at trust boundaries (API routes, RPCs, the R service).
- Fail explicitly with an actionable message that names what is missing; never swallow an error.

## Git

**Rule:** never run `git add`, `git commit` or `git push`. At the end of a task, tell the owner which files to commit.

**Why:** the owner reviews every change before it enters the history that judges will read.

## `notes/`

**Rule:** reading `notes/PRD.md` is allowed when a spec or the owner needs it. Never edit, move or delete anything in `notes/`. The one write allowed is appending journal entries to `notes/kiro-journal.md` through the `/journal` workflow (`journal.md`) or the journal hook; past entries are never changed.

**Why:** `notes/` is the owner's private, git-ignored space. The PRD is the owner's document: specs may cite it, but only the owner changes it. The append-only journal stays a reliable record of what was decided and when.
