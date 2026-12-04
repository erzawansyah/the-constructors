---
slug: how-it-works
title: The committee, step by step
nav_label: How it works
description: The eight committee members, what each one does, the validity ladder, and the limits of the result.
order: 1
---

# The committee, step by step

A scale passes through eight committee members in a fixed order. Each one leaves a record: what it decided, why, and
which items it kept or dropped. You can follow the run live on the run page.

<Figure id="F-02" src="/docs/f02-committee-flow.png" ratio="21:9"
  alt="A diagram of the committee in order: Interviewer, Librarian, Writer, Editor, Panel, Analyst, Rehearser, Reporter, then review and publish, then the catalog."
  caption="The committee works in a fixed order. A run can loop back from the Panel to the Writer for rewriting." />

## 1. {copy:committee.members.interviewer.name}

Asks what you want to measure, who will answer, whether it is one broad idea or several parts, what time frame it
covers, and what it will be used for. It stops once all {derived:checklist_count} are clear, after at most
{procedure:interview.max_iterations} questions.

Topics close to a health condition get a warning for researchers, and a nearby work-related topic is suggested to
organisations.

## 2. {copy:committee.members.literature.name}

Searches scholarly databases for definitions and for published scales. If a published scale already measures the same
thing, it tells you, shows its license status, and lets you choose between using it and building a new one.

Each definition and each part of the construct cites at least {procedure:literature.min_citations_per_decision}
published works. Statements that come from the model's own knowledge are marked.

<Figure id="F-03" src="/docs/f03-run-question.png" ratio="4:3"
  alt="The run page during a run. The step list shows the Librarian in progress, and a card titled 'A question for you' offers answer options."
  caption="When a choice is yours to make, the run pauses and asks." />

## 3. {copy:committee.members.item_writer.name}

Writes about {procedure:item_generation.pool_multiplier} times as many items as the scale needs: one idea per item,
short first-person sentences, all worded in the same direction. It is instructed not to copy or closely paraphrase
published items.

## 4. {copy:committee.members.language_reviewer.name}

Checks each item for one wording problem at a time, such as two questions in one, more than one negation, jargon, an
unclear reference, or wording that may disadvantage a group. Items with a serious problem are revised or removed.
Smaller issues are recorded so you can see them.

## 5. {copy:committee.members.content_panel.name}

{derived:judge_count} language models from different companies rate how relevant each item is to what it was written
to measure. Items without enough agreement are sent back for rewriting, up to
{procedure:content_panel.max_revision_rounds} rounds, or dropped. These judges are not independent human experts.

## 6. {copy:committee.members.structural_screening.name}

Turns each item's text into numbers that capture its meaning, then finds items that say nearly the same thing and items
whose grouping is unstable. It keeps the strongest items for each part and holds the rest in reserve. It reads wording
only, not how people answer.

## 7. {copy:committee.members.simulation.name}

Creates simulated respondents with a known pattern built in, has a language model answer the draft as each of them,
and runs the same factor analysis that will later be used on real answers. This checks that the analysis runs. It says
nothing about whether the scale works: {copy:labels.simulation}.

## 8. {copy:committee.members.reporter.name}

Puts every result, decision and dropped item into one report, together with the highest rung of the validity ladder
the draft reached. The report is assembled from stored results; no AI model writes it.

<Figure id="F-04" src="/docs/f04-report-overview.png" ratio="16:10"
  alt="The top of a run report: the draft scale, the validity ladder badge, and navigation to dropped items, screening results, decision log and edits."
  caption="One report holds every result, decision and dropped item." />

## Review and publish

You read the draft, edit or delete items, and rename the scale. Edited items are marked in the report and are not
screened again. When you publish, you confirm how respondents' answers will be handled.

## The catalog

Published scales appear in the catalog next to established scales with open licenses. Anyone with the link can fill
one in. Simulated answers are never mixed with real ones.

<a id="validity-ladder"></a>

## {copy:validity_ladder.heading}

Every scale built here shows how far its evidence goes. Each rung needs the rung below it.

| Rung | Label | What it means |
| --- | --- | --- |
| 0 | {copy:validity_ladder.draft} | The scale exists, but no screening stage has finished with an item left. |
| 1 | {copy:validity_ladder.content_screening} | At least one item met the relevance thresholds of the language-model panel. |
| 2 | {copy:validity_ladder.structural_screening} | Items were selected after the redundancy and stability checks on item text. |
| 3 | {copy:validity_ladder.technical_rehearsal} | The analysis ran and converged on simulated respondents. |
| 4 | {copy:validity_ladder.human_data} | Real people have answered the scale. |
| 5 | {copy:validity_ladder.norms} | At least {procedure:feedback_tiers.tier3_min} people have answered, so scores can be compared with a norm group. |

A finished run reaches at most rung 3: {copy:validity_ladder.human_gate}. Simulated answers never raise a scale's
rung. Editing items after screening does not lower the rung, but edited items were not screened again, and the report
says so. Established scales in the catalog have no rung; their evidence is described by their citation.

<Figure id="F-05" src="/docs/f05-validity-ladder.png" ratio="16:9"
  alt="The validity ladder of a finished run: rungs 1 to 3 filled, a line above rung 3 marked 'only real people can move a scale past here', rungs 4 and 5 empty."
  caption="A finished run stops at rung 3. The rest needs real people." />

<a id="limits"></a>

## What this app cannot tell you

- **The rehearsal is not a test of the scale.** Simulated respondents are built from the dimension the items were
  written for, so their answers follow the planted pattern almost perfectly. In our own test run, every loading was
  close to 1.0 and one standardised loading was slightly above 1 (a Heywood case), a sign that the data are far
  cleaner than real answers. The rehearsal shows that the analysis code runs. It cannot show that the items work.
- **The judges are language models.** They share much of their training data and can share the same blind spots, so
  their agreement is not the agreement of independent experts. One judge uses the same model as the item writer, which
  may favour its own wording.
- **Structural screening reads text, not answers.** Two items can mean nearly the same thing to an embedding model and
  still be answered differently by people, and the other way round.
- **The ladder stops before human data.** No run can produce evidence from real people. That needs a study with real
  respondents, reviewed by someone qualified.
- **Not everything in the plan is computed yet.** Distinctiveness from neighbouring constructs (Hinkin–Tracey c and d)
  and similarity to published items are not checked in this version.
- **English only, non-clinical topics only.** The app is not built for health conditions and does not give clinical
  judgements.
