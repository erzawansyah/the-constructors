---
slug: faq
title: Questions and glossary
nav_label: FAQ
description: Short answers to common questions, and the terms used in reports.
order: 5
---

# Questions and glossary

## Questions

### Is a scale from this app validated?

No. Every scale built here is a screening draft. Validity evidence needs answers from real people, which no run can
produce. See [the validity ladder](/docs/how-it-works#validity-ladder).

### Why use AI judges at all?

They screen out weak items quickly and cheaply before any person spends time on them. Their ratings are a first filter,
not a replacement for expert review.

### Why simulate respondents if the result proves nothing about the items?

To check that the analysis that will later run on real answers works end to end, on data where the right answer is
known. Problems found there are problems in the pipeline, not in the scale.

### Can I use an existing scale instead?

Yes. The Librarian looks for published scales first and offers them when they measure the same thing. The catalog also
lists established scales with open licenses.

### Why are all items worded in the same direction?

The committee writes every item in one direction and flags any item that reads as reverse-worded, so that a scale's
score is not mixed with how people react to reversed wording.

### Why English only?

The wording checks and the item-writing rules are written for English. Other languages are planned.

### Can the app measure a health condition?

No. The app is for non-clinical topics. Organisations asking about a health-related topic are offered a nearby
work-related one. Researchers see a warning, and any scale they build stays a screening draft that must not be used to
label anyone.

### Who sees my answers?

No name or email is collected. Researchers' scales feed an anonymous research dataset; organisations' scales are
visible only to that organisation. See [what we store](/docs/taking-a-scale#your-data).

### Will the same request always give the same scale?

No. Language models do not give the same output every time. Each report records the models, prompt versions and
settings used, so a run can be traced even when it cannot be repeated exactly.

<a id="glossary"></a>

## Glossary

| Term | Meaning |
| --- | --- |
| I-CVI | Item-level index from the content-screening literature: the share of judges who rate an item relevant. |
| k\* (modified kappa) | The I-CVI corrected for the agreement expected by chance. |
| S-CVI/Ave | The average I-CVI across the items of a scale. |
| Embedding | A list of numbers a model produces from a text, so that texts with similar meaning get similar numbers. |
| wTO (weighted topological overlap) | How much two items share the same connections in the item network. A high value means the items are redundant. |
| UVA (Unique Variable Analysis) | Removes one item from each redundant pair, repeatedly, using wTO. |
| EGA and bootEGA | Exploratory Graph Analysis finds groups of items in a network. bootEGA repeats it on resampled data to see how often each item lands in the same group, which is its stability. |
| NMI (normalised mutual information) | How closely the groups found match the intended dimensions, from 0 (no match) to 1 (perfect match). |
| CFA (confirmatory factor analysis) | Tests whether answers fit a model in which each item reflects the dimension it was written for. |
| WLSMV | A CFA estimator suited to ordered answer options such as agreement scales. |
| Persona | A simulated respondent whose position on each dimension is set by code. Used only in the technical rehearsal. |
| Heywood case | An estimate outside its possible range, such as a standardised loading above 1. A warning sign about the data or the model. |
| Reserve item | An item that passed screening but was not selected because its dimension already had enough items. |
| Rung | One step of the validity ladder. |
