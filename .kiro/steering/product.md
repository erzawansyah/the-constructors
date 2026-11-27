---
inclusion: always
---

# Product — The Constructors

The Constructors is a web app where a committee of AI agents builds self-report psychological scales (Likert-type) by following the procedure a human scale-development team would follow: interview the requester, ground the construct in published literature, write an item pool, screen items for language and content, screen the pool structurally, rehearse the analysis on simulated respondents, and report the result with an honest validity ladder. It is built for Kiroween 2026.

## Who uses it

| Role       | Creates scales | Fills in scales | How the committee talks to them                                                                  |
| ---------- | -------------- | --------------- | ------------------------------------------------------------------------------------------------ |
| Scientist  | yes            | —               | Theoretical language, full context, asked at every key decision                                  |
| Business   | yes            | —               | Plain, job-related language, asked only for key decisions                                        |
| Respondent | —              | yes             | Anonymous; sees consent, the data policy, and feedback suited to the current number of responses |

**Why it matters for code:** every question, warning and result is phrased for the role. Theory terms are used only with Scientists.

## Scope

- **Non-clinical attributes only,** for self-insight and research. The app does not diagnose anyone.
- Clinical constructs: Business users are redirected to a nearby non-clinical construct; Scientists see a warning and may proceed.
- Recommend existing open-licensed scales instead of building redundant new ones.
- Business output is a draft for review by a qualified professional, not a selection-ready test.
- English only for now.

Demo constructs: "Sunday scaries" (everyday anticipatory dread about the coming work week, not an anxiety disorder) and "Hobby hustle" (pressure to monetise one's hobbies).

## Honesty principles

Each principle exists because the evidence behind an AI-built scale is weaker than it looks. Code, copy and reports must not overstate it.

- **Simulation is not validation.** Simulated respondents only rehearse the analysis code path. Simulated data is never shown to respondents, counted as responses, or used for norms.
- **LLM judges are not expert panels.** They share training data, so their agreement is labeled LLM content screening.
- **Embedding networks are not factor analysis.** Structural screening works on item text similarity, not on human response data.
- **No diagnostic language** for respondents: scores are compared with other respondents, never turned into conditions or risk levels.
- **No invented numbers or sources.** Thresholds are owner decisions; citations and DOIs come only from literature tools or verified sources.
- **Do not name third-party commercial test brands.** Say "popularity-based personality tests".

## Validity ladder

Every app-built scale shows its tier (supabase-schema Req 3.1): (0) draft, (1) LLM content screening, (2) structural semantic screening, (3) technical rehearsal (smoke test), (4) human data, (5) norms.

- The tier reflects the last completed stage.
- A finished pipeline reaches at most rung 3.
- Only real human responses move a scale to rung 4; rung 5 needs the configured norm sample size.
- Simulated data never raises the tier. External scales have no tier; their evidence is described by citation fields.

The displayed label text comes from `app-config/copy-text.yaml`; see `user-facing-copy.md`.
