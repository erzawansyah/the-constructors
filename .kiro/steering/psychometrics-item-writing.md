---
inclusion: auto
name: psychometrics-item-writing
description: Item-writing and language-review standards. Use when writing, reviewing or prompting for scale items.
---

# Item Writing and Language Review

Standards for the Item Writer (FR-ITEM) and the Language Reviewer (FR-LANG), and for any prompt, test or example item in the repo.

**Transition note.** Until the item-writer spec creates the runtime prompt under `src/agents/prompts/`, this file holds the full rule text. When that spec moves the rules into the prompt, this file is cut to the reasons, examples and anti-patterns, and references the prompt file instead of repeating it.

## The item-writing rules (FR-ITEM-6)

Each rule: the rule, why it exists, and a before/after example. Examples are illustrations only; never reuse them as scale items.

1. **One idea per item.** No double-barreled statements.
   Why: a respondent who agrees with one half and not the other cannot answer honestly.
   Before: "I feel tense and tired on Sunday evenings." After: "I feel tense on Sunday evenings."

2. **Short, plain, first-person declarative sentences.**
   Why: long or impersonal wording adds reading load and measures reading skill alongside the construct.
   Before: "One might experience a sense of trepidation as the weekend concludes." After: "I feel uneasy as the weekend ends."

3. **No jargon or slang.** Write for the target population.
   Why: unfamiliar words produce random answers from people who don't know them.
   Before: "I ruminate about my KPIs." After: "I keep thinking about my work targets."

4. **No absolute terms** ("always", "never", "all", "none").
   Why: absolutes push almost everyone to disagree, so the item stops separating people.
   Before: "I always dread Mondays." After: "I dread Monday mornings."

5. **No double negatives.**
   Why: respondents misread them and answer the opposite of what they mean.
   Before: "I don't avoid thinking about work." After: "I think about work on Sunday evenings."

6. **Avoid extreme endorsement.** Items nearly everyone or no one would endorse carry little information.
   Why: an item with almost no variance cannot distinguish respondents.
   Before: "I would rather the weekend lasted longer." After: "I lose sleep on Sunday nights thinking about the week ahead."

7. **Feelings need an object or situation.**
   Why: a free-floating feeling measures general mood, not the construct.
   Before: "I feel dread." After: "I feel dread about the coming work week."

8. **Reduce evaluative loading.**
   Why: wording that sounds good or bad invites socially desirable answers.
   Before: "I responsibly prepare for my week." After: "I plan my work week on Sunday."

9. **Consistent time frame.** Present tense for current states; "in the past week" for recent experiences. One frame per scale.
   Why: mixed frames make items answer different questions.

10. **No identity bias.** No assumptions about gender, culture, family or occupation unless they are part of the construct.
    Why: biased items work differently across groups and treat some respondents as outsiders.
    Before: "My boss emails me on Sundays." After: "I receive work messages on Sundays."

11. **No negative-affect terms unless the construct is negative affect.**
    Why: emotional words pull in general distress, which then inflates correlations with unrelated scales.

12. **Do not copy or closely paraphrase published items,** especially from closed or unknown-license scales.
    Why: copying violates licenses, and LLMs reproduce famous items from training data.

**All items keyed in one direction. No reverse-worded items.**
Why: reverse-worded items create method factors and misresponse that distort the structure (García-Fernández et al. 2022; Zeng et al. 2020, 2024; Widhiarso et al. 2025). The database rejects reverse-keyed items on app-built scales.

## Language review (FR-LANG)

The Language Reviewer judges each item on closed-choice flags with a decision model.

- **One criterion per judgement.** Never put several flags in one prompt.
  Why: multi-criterion prompts let one judgement leak into another, and a single wrong answer hides which criterion failed.
- **Quote the trigger.** For every raised flag the judge quotes the part of the item that triggered it (FR-LANG-3).
- **`Uncertain` is recorded as `Uncertain`,** never coerced into "no flag".

### Defects vs attributes (FR-LANG-2)

| Kind | Flags | Effect |
| --- | --- | --- |
| **Defect** | `double_barreled`, `negation` = multiple, `ambiguous_reference`, `jargon`, `identity_bias`, `format_mismatch` | The item is dropped or revised; it does not pass as written |
| **Attribute** | every other flag, including `negation` = single, `absolute_term`, `endorsement_extreme`, `colloquial_or_dated`, `wordy`, `reading_load`, `time_frame`, `negative_affect_term`, `evaluative_loading`, `affect_without_object`, `hypothetical`, `published_item_similarity` | Recorded only; the item continues |

Why the split: defects make an item unanswerable or unfair as written. Attributes are construct-irrelevant item properties (Widhiarso et al. 2025) that are worth recording and reporting, but removing items for each of them would empty the pool and remove judgement from the creator. The item-writing rules still aim to avoid attributes; review only blocks defects.

Once `app-config/psychometric-procedure.yaml` exists, its `language_review.defect_flags` and `language_review.attribute_flags` lists are authoritative. Code reads the lists from config, never from this table.

## Anti-patterns

- A prompt that lists all flags and asks for a JSON object of booleans.
- Treating an attribute flag as a reason to drop an item.
- Generating "balanced" scales with reverse-worded items.
- Writing example items in prompts that are close paraphrases of a published scale.
- Writing numeric cut-offs (similarity, readability) into a prompt; any such value is a config key.
