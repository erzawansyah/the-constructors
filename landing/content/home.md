---
slug: home
title: The Constructors
nav_label: Home
description: A committee of AI agents that drafts psychological scales the way a human scale-development team would, and says plainly how far the evidence goes.
order: 0
---

<p class="eyebrow">An AI psychometric committee</p>

# Describe what you want to measure. *A committee* builds the scale.

Eight AI agents take the seats of a scale-development team. They interview you, search the literature, write and
screen items, rehearse the analysis and report every decision. When a choice is yours, they stop and ask.

[Start building]({env:APP_URL}) [How it works](/docs/how-it-works/)

{copy:screening_draft_disclaimer}

<div data-pillars></div>

## Eight seats, eight colours, one procedure.

<p class="eyebrow">The committee</p>

Each member keeps its colour everywhere: on the run page, in the minutes and in the report. You can follow the work
at a glance.

1. **{copy:committee.members.interviewer.name}** <span class="member-role">{copy:stage_names.interviewer}</span>
   Asks what you want to measure, who will answer and what it is for, then writes a brief for the committee.
2. **{copy:committee.members.literature.name}** <span class="member-role">{copy:stage_names.literature}</span>
   Searches Crossref, OpenAlex and Semantic Scholar. If a published scale already fits, it tells you first.
3. **{copy:committee.members.item_writer.name}** <span class="member-role">{copy:stage_names.item_writer}</span>
   Writes a large pool of short, single-idea items for each part of the construct.
4. **{copy:committee.members.language_reviewer.name}** <span class="member-role">{copy:stage_names.language_reviewer}</span>
   Flags items that ask two things at once, use jargon or are hard to read.
5. **{copy:committee.members.content_panel.name}** <span class="member-role">{copy:stage_names.content_panel}</span>
   {derived:judge_count} language models from different companies rate how relevant each item is. They are not
   human experts.
6. **{copy:committee.members.structural_screening.name}** <span class="member-role">{copy:stage_names.structural_screening}</span>
   Removes items that say the same thing or do not group reliably, using network analysis of the item text.
7. **{copy:committee.members.simulation.name}** <span class="member-role">{copy:stage_names.simulation}</span>
   Runs the analysis on simulated respondents to check that it works. A smoke test, not validation.
8. **{copy:committee.members.reporter.name}** <span class="member-role">{copy:stage_names.reporter}</span>
   Puts every result, decision, dropped item and model used into one report.

[The committee, step by step →](/docs/how-it-works/)

## A meeting you can watch, and join.

<p class="eyebrow eyebrow-waiting">Inside a run</p>

Members light up as they finish. When one needs you, its portrait gets a ring and the run waits for your answer.
Nothing about your scale is decided behind your back.

<figure class="run-demo" aria-label="Example of a run page while the committee waits for an answer">
<div class="run-demo-head"><span class="run-demo-title">Sunday scaries</span><span class="chip chip-waiting">{copy:run_page.attempt_status.asked}</span></div>
<div data-bench="done done asking idle idle idle idle idle" data-label-done="{copy:run_page.attempt_status.succeeded}" data-label-asking="Asks you" data-label-idle="{copy:run_page.attempt_status.not_started}"></div>
<div class="run-demo-question">
<p class="run-demo-asker">{copy:committee.members.item_writer.name} · {copy:run_page.question_heading}</p>
<p class="run-demo-text">Only 2 usable items are left for "Work rumination", and the scale needs at least 3 to measure it. What should the committee do?</p>
<ul class="run-demo-options">
<li class="selected">{copy:pool.option_rewrite}</li>
<li>{copy:pool.option_merge}</li>
<li>{copy:pool.option_drop}</li>
<li>{copy:pool.option_continue}</li>
</ul>
</div>
</figure>

## How it works

### Describe it

Write what you want to measure in your own words. Choose {copy:measure.role_scientist} or {copy:measure.role_business}.

### Watch the committee

Members take the floor in turn. When a decision is yours, the run pauses and asks you.

### Review and share

Edit or delete items, read the full report, publish, and share a link with real people.

## Honest about how far a scale has come.

<p class="eyebrow">{copy:validity_ladder.heading}</p>

A run can climb three rungs on its own. Only real people can move a scale past the line, and simulated respondents
never count.

<div data-ladder data-rung-word="Rung" data-rung-1="{copy:validity_ladder.content_screening}" data-rung-2="{copy:validity_ladder.structural_screening}" data-rung-3="{copy:validity_ladder.technical_rehearsal}" data-rung-4="{copy:validity_ladder.human_data}" data-rung-5="{copy:validity_ladder.norms}" data-gate="{copy:validity_ladder.human_gate}" data-max="{copy:validity_ladder.max_rung_note}"></div>

## Who it is for

### Researchers

A draft scale with its construct framework, citations, every dropped item with the reason and threshold, and a full
record of the models and settings used. The committee asks you about theory choices along the way.

[Methods for researchers →](/docs/researchers/)

### Organisations

A short draft assessment in plain, job-related language, for review by a qualified professional. Answers stay private
to your organisation, and you can hide results from the people who take it.

[Using a draft at work →](/docs/organisations/)

### People taking a scale

A short, anonymous questionnaire and, when the creator allows it, your own scores. As more people take a scale, you can
see how your answers compare with theirs.

[Taking a scale →](/docs/taking-a-scale/)

## Colourful, not careless.

- Not a diagnosis
- LLM judges are not human experts
- Simulation is a smoke test, not validation
- Business output is a draft for a professional

Every scale from the committee is a screening draft, not a validated or diagnostic instrument. The judges are language
models, not independent experts; the structural screening reads item text, not answers; and the last check runs on
simulated respondents, which makes it a {copy:labels.simulation}. A finished run reaches at most rung 3 of the validity
ladder: {copy:validity_ladder.human_gate}.

[What this app cannot tell you →](/docs/how-it-works/#limits)

<div class="scale-list">
<p class="scale-list-title">Published scales you can take or compare against</p>
<a class="scale-link" href="{env:APP_URL}/?q=Mini-IPIP"><span><strong>Mini-IPIP</strong><span class="scale-meta">Donnellan et al. (2006) · Open</span></span></a>
<a class="scale-link" href="{env:APP_URL}/?q=IPIP%20Self-Discipline"><span><strong>IPIP Self-Discipline</strong><span class="scale-meta">Goldberg (1999) · Open</span></span></a>
</div>

## {copy:measure.heading}

{copy:measure.tagline}

[Start building]({env:APP_URL})
