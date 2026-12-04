---
inclusion: auto
name: psychometrics-screening
description: Content panel indices, structural screening and simulation rehearsal. Use when implementing or interpreting panel, EGA or CFA stages.
---

# Screening: Content Panel, Structural Screening, Simulation Rehearsal

How the three screening stages work, what their results mean, and what they must never be called. Every cut-off is a config key in `app-config/psychometric-procedure.yaml`; this file names indices and never gives their numbers.

## LLM content screening (FR-PANEL)

- **Relevance:** each judge rates each item's relevance to its indicator on the configured option list. Compute I-CVI per item, S-CVI/Ave per scale, and the modified kappa k* (Polit & Beck 2006; Almanasreh et al. 2019).
- **Distinctiveness:** Hinkin–Tracey definitional correspondence (c) and distinctiveness (d) against orbiting constructs.
- **Aiken's V is not used.**
- **Judges come from at least two vendors** (FR-PANEL-3), configured in `app-config/model-config.yaml`.
- **`Uncertain` ratings** are recorded as `Uncertain` and never coerced into another option. How they enter the indices is an owner decision; do not choose a rule.
- **Revision loops are bounded** by config, and pre-revision versions are kept, because LLM-suggested revisions can make items worse.

**Transition note (content-panel):** the panel is built in `src/agents/content-panel/`: I-CVI, S-CVI/Ave and k* are computed in pure functions, and `Uncertain` handling, the relevant options and the comparison directions are config keys, still `null` until the owner decides them. The stage output holds `c` and `d` as `null`. The `distinctiveness_mode` key accepts `off` and `record` only, and `record` stores the ratings without computing c or d. The c and d formulas stay open (OD-CP-3). The k* formula was verified by the owner on 4 Dec 2026 against a worked row (OD-CP-2b, closed).

**c/d formulas are an open question.** Implement them only after the owner verifies the exact formulas against Colquitt et al. (2019). Do not use an approximate or "similar" formula from another source.

**Why this is "screening", not "validation":** LLM judges share training data and can share biases, so their agreement is not the agreement of independent human experts. Results are labeled LLM content screening, with the stated limitation that the judges are not independent human experts.

## Structural semantic screening (FR-STRUCT, AI-GENIE)

Follows Russell-Lasalandra, Christensen & Golino (2024/2026). Runs in the R service (`r-service/CONTRACT.md`).

1. Embed item text with the configured embedding model.
2. **UVA** removes redundant items by weighted topological overlap, repeating until no redundancy remains.
3. **bootEGA** removes items whose stability across bootstrap resamples is below the configured value, repeating until all remaining items are stable.
4. **NMI** compares the detected communities with the intended dimensions before and after screening.

How to read the results:

- A removed UVA item has a named partner and its wTO; report both.
- A higher final NMI means the retained items' text clusters match the intended dimensions better. It says nothing about how people will respond.
- An NMI that drops after screening is an anomaly to report, not something to tune away.

**Transition note (structural-and-rehearsal):** the structural stage is built in `src/agents/structural/`, with the embedding client in `src/lib/embeddings/`. After UVA and bootEGA it selects items per dimension in the owner-set `selection_order`. Surplus items are kept as `reserve` (reason `reserve_beyond_target`), not dropped. Each UVA or bootEGA removal writes a `dropped_items` row. The stage output sets `nmiDrop` when the final NMI is below the initial NMI; the drop is reported, never tuned away.

**Transition note (rehearsal, structural-and-rehearsal):** the technical rehearsal is built in `src/agents/simulation/`. It runs on the structural stage's selected items only. With `simulation.enabled` set to `false` the stage returns a skip output (`skipped: true`, `rehearsal: null`) after reading that one key; no persona, model call, R call or `sim_*` row follows, and the run continues without a rehearsal. When the R service reports an error on the simulated data (HTTP error from `/cfa`), the stage records the rehearsal with outcome `cfa_error` and does not retry, since a retry would repeat the error. Other outcomes are `success` and `warning`. The rehearsal checks the analysis code path on data with a known answer. It is simulation, not validation: simulated data lives only in `sim_*` tables, is never counted as responses, never shown to respondents and never used for norms, and it never raises the validity tier by itself beyond the technical rehearsal rung (3).

**Why "semantic":** the network is built from text embeddings, not from response covariance. Label it structural semantic screening, never factor structure or dimensionality from respondent data.

## Technical rehearsal (FR-SIM)

- Runs only on the final draft.
- Personas are sampled by code from configured latent-trait parameters, so the planted structure is known.
- CFA (WLSMV for ordinal data) checks whether the planted loadings and factor correlations are recovered.
- **No fit cut-off is a pass/fail verdict on simulated data.** Report fit indices, report whether the planted structure was recovered, and flag anomalies (non-convergence, loadings far from planted values).
- Simulated data lives only in the `sim_*` tables. It is never counted, scored, compared with, or shown as human data, and never used for norms.

**Why:** the rehearsal proves the analysis code path works on data with a known answer. It is not evidence that the scale measures anything. Label it technical rehearsal (smoke test), not validation.

## Validity ladder

Rungs 1 to 3 are these three stages. Rung 4 needs real human responses and rung 5 needs the configured norm sample size. The ladder labels come from `app-config/copy-text.yaml`.

The reporter (`src/agents/reporter/`) computes the tier from stored evidence only: rung 1 when the latest succeeded content panel output lists an active item, rung 2 when the latest succeeded structural output lists a selected item, rung 3 when the simulation output is not skipped and its `rehearsalPassed` is true. A rung above a missing rung does not count. The reporter sets no rung above 3: rungs 4 and 5 come from human data only. A human edit of an item does not lower the tier; the report and review page say so (`review.tier_note`).

## Anti-patterns

- Writing an index cut-off as a literal in code, SQL, prompts or tests outside `TEST ONLY` fixtures.
- Dropping `Uncertain` ratings silently, or counting them as "Relevant".
- Asserting CFI or RMSEA against a cut-off on simulated data.
- Joining or unioning `sim_*` rows with `human_responses`.
- Calling panel results "content validity" or the rehearsal a "pilot".

## References (methods)

Polit & Beck (2006); Almanasreh et al. (2019); Haynes et al. (1995); Colquitt et al. (2019); Russell-Lasalandra, Christensen & Golino (2024/2026); Brown (2015); Kline (2023); AERA, APA & NCME (2014).
