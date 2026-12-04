---
inclusion: auto
name: user-facing-copy
description: Labels, disclaimers, respondent feedback and clinical-construct handling. Use when writing UI text, reports or copy-text.yaml.
---

# User-Facing Copy

Rules for any text a creator or respondent sees: UI, reports, error messages, prompts that produce user-facing text, and `app-config/copy-text.yaml`.

## Every label comes from a copy-text key

**Rule:** validity ladder labels, stage labels, disclaimers, consent text, clinical warnings, feedback-tier text and error messages are read from `app-config/copy-text.yaml` and interpolated with their placeholders. Never write the label text inline in components, reports, SQL messages shown to users, or prompts.

**Why:** the labels carry the project's honesty claims. One source means one place to review them, and the copy-text test checks that source.

```tsx
// Pattern
<Badge>{copy("validity_ladder.technical_rehearsal")}</Badge>

// Anti-pattern
<Badge>Validated by simulation</Badge>
```

## Forbidden phrases

The single list of forbidden phrases and diagnostic terms lives in `src/lib/config/__tests__/copy-rules.ts` and is used by `copy-text.test.ts` and the landing site test (`landing/build/__tests__/copy-scan.test.ts`). It is defined in `.kiro/specs/config-structure/design.md` (Testing Strategy). Do not keep a second copy of the list. When a phrase must be added, add it to `copy-rules.ts` and to the design.

The reasons behind the list:

- LLM panel results are content **screening**; embedding networks are **semantic** screening; the simulation is a **technical rehearsal** and not validation. Words that claim more evidence than exists are forbidden.
- Respondents see comparisons, never diagnoses.

## Respondent feedback

**Rule:** describe a score relative to other respondents, with the feedback tier the current response count allows. Never name a condition, a risk level, or a trait the person "has".

- Good: "Your score on this dimension is higher than 68% of respondents so far." (illustrative percentage)
- Bad: "You have high work anxiety." / "You are at risk of burnout."

Below the configured comparison tier, show self-reflection text only. A provisional comparison says it is not a norm.

**Why:** the tool is for non-clinical self-insight and research; diagnostic wording would present an unvalidated screening draft as a clinical judgement.

## Clinical constructs

- **Business** creators are redirected to a nearby non-clinical construct (for example "workplace stress" instead of a diagnosis) and choose whether to accept it.
- **Scientists** see an explicit warning and may proceed. Never block them.

The warning and redirect text are copy-text keys; their final wording is an open owner decision.

## Creator-facing disclaimers

- Every creator-facing result states that the scale is a screening draft, not a validated or diagnostic instrument.
- Business output states that it is a draft for review by a qualified professional, not a selection-ready test.

## Other rules

- Phrase questions for the creator's role: theory terms only for Scientists, job-related plain language for Business.
- Do not name third-party commercial test brands; say "popularity-based personality tests".
- Mark AI-written and human-edited items in reports.
