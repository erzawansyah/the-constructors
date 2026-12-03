---
inclusion: auto
name: psychometrics-item-writing
description: Item-writing and language-review standards. Use when writing, reviewing or prompting for scale items.
---

# Item Writing and Language Review

Reasons, examples and anti-patterns for the Item Writer (FR-ITEM) and the Language Reviewer (FR-LANG), and for any prompt, test or example item in the repo.

**Rule owners.** The rule text itself lives in `src/agents/prompts/item_writer.md` (the item-writing rules) and in the `language_flag_*` templates under `src/agents/prompts/` (one criterion per flag). Change a rule there, not here. This file explains why the rules exist and shows what they look like; it does not repeat them.

## Why the item-writing rules exist (FR-ITEM-6)

Examples are illustrations only; never reuse them as scale items.

| Topic | Reason | Before → After |
| --- | --- | --- |
| One idea per item | A respondent who agrees with one half and not the other cannot answer honestly | "I feel tense and tired on Sunday evenings." → "I feel tense on Sunday evenings." |
| Short, plain, first-person sentences | Long or impersonal wording adds reading load and measures reading skill | "One might experience a sense of trepidation as the weekend concludes." → "I feel uneasy as the weekend ends." |
| No jargon or slang | Unfamiliar words produce random answers | "I ruminate about my KPIs." → "I keep thinking about my work targets." |
| No absolute terms | Absolutes push almost everyone to disagree, so the item stops separating people | "I always dread Mondays." → "I dread Monday mornings." |
| No double negatives | Respondents misread them and answer the opposite | "I don't avoid thinking about work." → "I think about work on Sunday evenings." |
| Avoid extreme endorsement | An item with almost no variance cannot distinguish respondents | "I would rather the weekend lasted longer." → "I lose sleep on Sunday nights thinking about the week ahead." |
| Feelings need an object or situation | A free-floating feeling measures general mood | "I feel dread." → "I feel dread about the coming work week." |
| Reduce evaluative loading | Good or bad sounding wording invites socially desirable answers | "I responsibly prepare for my week." → "I plan my work week on Sunday." |
| Consistent time frame | Mixed frames make items answer different questions | One frame per scale |
| No identity bias | Biased items work differently across groups | "My boss emails me on Sundays." → "I receive work messages on Sundays." |
| No negative-affect terms unless the construct is negative affect | Emotional words pull in general distress and inflate correlations with unrelated scales | |
| Do not copy published items | Copying violates licenses, and LLMs reproduce famous items from training data | |
| One keying direction, no reverse-worded items | Reverse-worded items create method factors and misresponse that distort the structure (García-Fernández et al. 2022; Zeng et al. 2020, 2024; Widhiarso et al. 2025). The database rejects reverse-keyed items on app-built scales | |

## Why language review works the way it does (FR-LANG)

- **One criterion per judgement.** Multi-criterion prompts let one judgement leak into another, and a single wrong answer hides which criterion failed.
- **Quote the trigger.** For every raised flag the judge quotes the part of the item that triggered it (FR-LANG-3).
- **`Uncertain` is recorded as `Uncertain`,** never coerced into "no flag".

### Defects vs attributes (FR-LANG-2)

| Kind | Flags | Effect |
| --- | --- | --- |
| **Defect** | `double_barreled`, `negation` = multiple, `ambiguous_reference`, `jargon`, `identity_bias`, `format_mismatch` | The item is dropped or revised; it does not pass as written |
| **Attribute** | every other flag, including `negation` = single, `absolute_term`, `endorsement_extreme`, `colloquial_or_dated`, `wordy`, `reading_load`, `time_frame`, `negative_affect_term`, `evaluative_loading`, `affect_without_object`, `hypothetical`, `published_item_similarity` | Recorded only; the item continues |

Why the split: defects make an item unanswerable or unfair as written. Attributes are construct-irrelevant item properties (Widhiarso et al. 2025) that are worth recording and reporting, but removing items for each of them would empty the pool and remove judgement from the creator. The item-writing rules still aim to avoid attributes; review only blocks defects.

The table gives the reasons only. The `language_review.defect_flags` and `language_review.attribute_flags` lists in `app-config/psychometric-procedure.yaml` are authoritative. Code reads the lists from config, never from this table.

## Anti-patterns

- A prompt that lists all flags and asks for a JSON object of booleans.
- Treating an attribute flag as a reason to drop an item.
- Generating "balanced" scales with reverse-worded items.
- Writing example items in prompts that are close paraphrases of a published scale.
- Writing numeric cut-offs (similarity, readability) into a prompt; any such value is a config key.
- Repeating rule text in steering or code comments; the prompt templates own it.
