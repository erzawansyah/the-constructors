# Visual directions: notes (2 Dec 2026)

Mockup: `docs/mockups/arah-visual/index.html`. Open it in a browser. The controls on top:

- **Direction:** Editorial, Committee, Instrument, or Side by side (all three for the same screen).
- **Screen:** Landing, Run: running, Run: cancel confirm, Run: awaiting answer, Run: just answered, Run: ended, Run: cancelled, Dashboard, Brand and tokens.
- **Theme:** Light, Dark or Both. **Viewport:** 1280 px, 360 px or both. Every frame renders at its real width and is scaled down to fit.
- **Annotations:** a dashed fuchsia underline marks a new string (draft copy key); a fuchsia "sample" tag marks sample data.
- **Check all frames:** renders all 108 frames (3 directions × 9 screens × 2 themes × 2 widths) and reports horizontal scroll.

Two `<details>` blocks under the frames hold the live contrast table and the full token CSS per direction, generated from the same token objects the frames use.

Status: proposal for the owner. Nothing here changes the repo or `.kiro/`.

---

## 0. Shared decisions (all three directions)

### Copy

Approved texts are used verbatim from `app-config/copy-text.yaml`. This includes the follow-up keys `run_page.answered_label` ("Answered"), `nav.dashboard_link` ("Your runs") and `nav.new_run_link` ("Start a new run").

New strings are drafts and need owner approval. They are checked by hand against the forbidden-phrase rules: no "validated", "validation" claim, "diagnosis" or "you have".

| Draft key (proposed) | Draft text | Used by |
| --- | --- | --- |
| `run_page.step_progress_template` | "Step {n} of {total}" | all (carried over from v2 notes) |
| `run_page.cancelled_stage_template` | "Stopped at the {stage} step." | all, body of the Cancelled outcome |
| `catalog.heading` | "Catalog" | all |
| `measure.tagline` | "AI agents that build psychological scales." | all (PRD tagline) |
| `measure.role_desc_scientist` | "Asked at every key decision, in theoretical terms, with citations." | Editorial, Committee, Instrument (hint) |
| `measure.role_desc_business` | "Asked only for key decisions, in plain job-related language." | Editorial, Committee |
| `run_page.request_label` | "Request" | Editorial, Instrument |
| `ladder.heading` | "The validity ladder" | Editorial, Instrument |
| `ladder.table_label` | "Table 1" | Editorial |
| `ladder.rung_label` | "Rung" | Editorial, Instrument (column and caption) |
| `ladder.max_rung_note` | "Highest rung a run can reach" | Instrument gauge, next to rung 3 |
| `committee.members.<stage>.name` | "The Interviewer", "The Librarian", "The Writer", "The Editor", "The Panel", "The Analyst", "The Rehearser", "The Reporter" | Committee |
| `committee.heading` | "The committee" | Committee landing |
| `run_page.minutes_heading` | "Minutes" | Committee |
| `run_page.status_caption` / `run_page.progress_caption` | "Status", "Progress" | Instrument readout |
| `catalog.scale_column` | "Scale" | Instrument table |

Sample data, not copy: the request text, the interview question and its options, the catalog and dashboard rows, and the one-line stage summaries ("Brief complete…", "No existing scale found…").

The stage summaries are **future data**: the run read model has no per-stage summary today. Editorial and Committee show them under done and running stages. In a stub run that line is simply absent. Instrument does not need them.

### The stub notice

`pipeline_run.stub_run_notice` stays visible in every run state:

- Editorial: a dagger footnote in the margin.
- Committee: a muted line under the request.
- Instrument: the footer row of the Request panel.

### Honesty

- Rung 3 is labelled with the approved "Passed technical rehearsal (smoke test)".
- `validity_ladder.human_gate` ("only real people can move a scale past here") is drawn as a hard line between rungs 3 and 4 in Editorial (Table 1) and Instrument (gauge). Every rung pip graphic leaves a gap at the same place.
- Simulation is never shown as validation: the Technical rehearsal stage has the same status vocabulary as any other stage.

### Amber

Amber keeps one meaning, "waiting on you": the awaiting status dot, the asked stage, the question panel, and the asking seat or LED.

- "Draft" scales are neutral everywhere. This fixes v1 issue 6, where amber also meant Draft.
- Amber fill (about 1.6:1 on light surfaces) never stands alone. It always carries an ink outline, ink text or ink icon, and in light mode amber lines use the darker `--waiting-ink`.

### Fixes for the manual-test problems, all directions

| Problem (manual test 2 Dec) | Resolution in all three |
| --- | --- |
| P4-9 Outcome far below the status | At a terminal status the header status chip is hidden. The outcome panel takes its place at the top, so the outcome sits where the status was. The status word appears once as the outcome title, and the panel gets `tabIndex={-1}` as the focus target after a cancel (new problem 2). |
| P4 "Cancelled" three times | The run status chip is hidden at terminal. The outcome title says "Cancelled" once, with the draft body "Stopped at the {stage} step." instead of repeating the label. The stage slot keeps its own "Cancelled", because it describes the step, not the run. The result is two mentions with different jobs. The Req 9.10 wording ("cancelled shows only status_cancelled") needs a change if the owner accepts the body line. |
| New 1: stale waiting state right after an answer | The "Run: just answered" state shows what the view should be immediately after `answered`: the Question_Panel is gone, the asked slot shows "Answered" in neutral, the status reads "Waiting to start", and `run_page.answer_sent` sits directly under the status. |
| P4-10 Uneven chip position at 360 px | Each direction uses one layout below its breakpoint. Editorial and Instrument put the status always on its own line under the stage name. Committee hides the bench labels below 760 px; there the minutes list carries name, then status, then summary, always stacked. |
| P4-12 Single-line topic | Each Measure_Box uses a multi-line `textarea` (`field-sizing: content`, min about 4 lines, max-height plus vertical resize). The sample request has two paragraphs and shows completely. |
| New 3: nav links look like text | "Your runs" (landing, signed in) and "Start a new run" (dashboard) are styled as links in each direction's own idiom (see each section). "Sign out" is visibly a quieter button, so the two never look alike. |
| P4-11 Long request on the Dashboard | The run text is clamped to three lines (`line-clamp-3`) in the Run_List of all three directions. The run page keeps the full text. |
| P4-13 Link colour | "Back to dashboard" uses each direction's single link style. |
| Cancel confirmation | Inline, focus lands on "Keep the run" (shown with `autofocus` in the mockup). "Yes, cancel the run" uses the `dropped` fill with `on-dropped` text (5.4 to 7.2:1). The trigger is hidden while the confirmation is open. |

### Implementation notes common to all

- **Token migration.** Each direction's token CSS replaces the whole `@theme` block and the `:root` / `.dark` values in `src/app/globals.css`.
- **Mode-dependent status colours.** `kept`, `dropped` and `waiting` move from the static `@theme` into `:root` / `.dark`, mapped back through `@theme inline`, so they can differ per mode.
- **Accent naming.** The marks use `--color-accent-mark`, which ends the `--color-accent` clash recorded in v1 notes (b)1. shadcn's `accent` stays the neutral hover colour.
- **Fonts.** Swap the two `next/font/google` calls in `src/app/layout.tsx` for the direction's families and bind them to `--font-sans`, `--font-display` and `--font-mono`. `MonoNumber` keeps `font-mono`, so only the family changes.
- **Dark mode.** The manual test found nothing sets `.dark` (P3-8). Every direction defines dark tokens, but a system-preference script or a toggle is still needed. Instrument is dark-first, so it needs this the most.

---

## 1. Editorial / scientific journal

**Concept.** The app reads like a methods paper:

- Paper surfaces and hairline rules instead of cards.
- A serif for everything a person reads (request, question, stage names, catalog names) and a quiet grotesque for controls.
- The run page is an article: the status kicker, the title with a footnote dagger, the request as the abstract, then the steps as a numbered Methods outline.
- A margin column holds the current step, the stub footnote and the cancel control.

It fits Dr. Sari (the Scientist persona) and the project's honesty principles.

**Signature element.** The Methods outline with margin notes:

- Stages are numbered sections joined to their status by dotted leaders.
- Amber is a highlighter stroke over "Waiting for your answer".
- The stub notice is a † footnote.
- An ended run closes with a tombstone mark (∎) in the accent colour.
- The landing repeats the idea: the catalog is a table of contents with the rung as the "page number", and the ladder is set as "Table 1".

**Fonts (Google Fonts).** Newsreader (opsz 6–72, 400–700, italics), Instrument Sans (400–600), Source Code Pro (400, 500).

**Tokens** (full block in the mockup):

```css
@theme {
  --font-sans: "Instrument Sans", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Newsreader", Georgia, "Times New Roman", serif;
  --font-serif: "Newsreader", Georgia, "Times New Roman", serif;
  --font-mono: "Source Code Pro", ui-monospace, monospace;
  --text-display: 3.5rem;  --text-display--line-height: 1.04;   /* 2.25rem below sm */
  --text-title: 1.5rem;    --text-title--line-height: 1.2;
  --text-lede: 1.25rem;    --text-lede--line-height: 1.55;      /* request "abstract" */
  --text-read: 1.1875rem;  --text-read--line-height: 1.55;      /* question, stage names */
  --text-ui: 0.875rem;     --text-label: 0.75rem;  --tracking-label: 0.09em;  /* caps labels */
  --radius: 0.125rem;                                            /* near-square */
  --spacing-section: 4rem; --spacing-section-sm: 2.5rem; --width-measure: 64ch;
}
:root {
  --background: oklch(0.972 0.009 85);  --foreground: oklch(0.23 0.016 60);
  --card: oklch(0.99 0.005 85);         --muted: oklch(0.935 0.012 82);
  --muted-foreground: oklch(0.49 0.016 62);
  --border: oklch(0.85 0.014 78);       --input: oklch(0.6 0.014 70);   --ring: oklch(0.42 0.12 255);
  --primary: oklch(0.23 0.016 60);      --primary-foreground: oklch(0.99 0.005 85);
  --accent-mark: oklch(0.42 0.12 255);  --on-accent: oklch(0.985 0.004 85);   /* Prussian blue */
  --kept: oklch(0.5 0.12 150);    --on-kept: oklch(0.985 0.004 85);
  --dropped: oklch(0.52 0.17 28); --on-dropped: oklch(0.985 0.004 85);
  --waiting: oklch(0.84 0.15 85); --waiting-ink: oklch(0.56 0.13 70); --ink-on-waiting: oklch(0.23 0.016 60);
  --shadow-card: none;
}
.dark {
  --background: oklch(0.19 0.012 65);   --foreground: oklch(0.93 0.014 85);
  --card: oklch(0.225 0.013 65);        --muted: oklch(0.27 0.014 65);
  --muted-foreground: oklch(0.75 0.018 80);
  --border: oklch(0.34 0.014 70);       --input: oklch(0.58 0.016 75);  --ring: oklch(0.76 0.1 250);
  --primary: oklch(0.93 0.014 85);      --primary-foreground: oklch(0.19 0.012 65);
  --accent-mark: oklch(0.76 0.1 250);   --on-accent: oklch(0.19 0.012 65);
  --kept: oklch(0.76 0.13 150);   --on-kept: oklch(0.19 0.012 65);
  --dropped: oklch(0.72 0.15 28); --on-dropped: oklch(0.19 0.012 65);
  --waiting: oklch(0.83 0.15 85); --waiting-ink: oklch(0.83 0.15 85); --ink-on-waiting: oklch(0.2 0.012 65);
  --shadow-card: none;
}
/* shadcn aliases, same in all three directions: card-foreground = popover-foreground = secondary-foreground =
   accent-foreground = foreground; popover = card; secondary = accent = muted; destructive = dropped.
   @theme inline maps every name above to --color-<name>, plus --shadow-card. */
```

**Components and copy keys that change**

- `PageShell`: a masthead header with a 3 px top rule and a double bottom rule; the wordmark is "*The* Constructors" in Newsreader. Main width becomes `max-w-[1160px]`.
- `MeasureBox`: an h1 at display size; a textarea in serif; role tiles joined edge to edge with a description line (two draft keys). The Generate button is ink.
- `CatalogSection` / `CatalogCard`: no cards. An ordered "contents" list with leader dots, the rung number in `MonoNumber`, the badge text, rung pips and the count line. New draft keys: `catalog.heading`, `ladder.rung_label`.
- New `LadderTable` organism (landing): rungs 1–3, the `human_gate` cell between thick rules, then rungs 4–5. Draft keys: `ladder.table_label`, `ladder.heading`.
- `RunScreen`:
  - layout becomes a two-column article grid (`head` / `side` / `body` areas; one column below 960 px, with the margin block between the abstract and the steps);
  - `RunStatusLabel` becomes a caps kicker with a dot;
  - `StubNotice` becomes the † footnote;
  - `CancelControl` becomes an underlined text button, and its confirmation sits in the margin;
  - `TerminalPanel` sits under the abstract with a double rule and the tombstone.
- `StageList`: rows become `number · name ···· status`. The current row has a 3 px accent bar. Done shows a green check, asked is the amber highlighter, Answered and Cancelled are muted.
- `QuestionPanel`: amber-tinted box with a 4 px `waiting-ink` left rule; options are lettered (a), (b), (c) in serif.
- `RunList`: ruled rows (text, status, date, chevron) that stack below 860 px. `DashboardList`: ruled rows with name link, caps status, pips and badge.
- **Nav links.** "Your runs" and "Start a new run" are underlined in the accent colour (1 px, 2 px on hover). "Sign out" is a muted text button without underline.

**Contrast.** All pairs pass (table in section 4). The weakest are control borders (3.65:1 light, 3.99:1 dark) and the amber rule in light mode (4.64:1).

**Effort: medium.**

- `globals.css` and `layout.tsx` (fonts).
- `PageShell`, `MeasureBox`, `RoleToggle` (tiles), `CatalogSection` / `CatalogCard`, a new `LadderTable`.
- `RunScreen` grid, `StageList`, `QuestionPanel`, `TerminalPanel`, `StubNotice`, `CancelControl`, `RunList`, `DashboardList`.

Mostly restyling. The grid and the footnote are the only structural changes.

**In the video.** Calm and credible. Best in close-ups of text (the question in serif, the footnote, the Table 1 ladder). It is the least "alive" of the three while a run is working: the motion is a blinking caret and a pinging dot. It reads as a serious research tool, but on a 3-minute video it may look like a document, not an AI system.

---

## 2. Committee chamber

**Concept.** The "AI committee" made visible:

- Each stage is a member with a geometric seat (shape plus two-letter monogram, never a face), a title (draft) and the approved stage name as its role.
- The landing seats the eight members around a table next to the Measure_Box.
- The run page is a meeting in progress:
  - the **bench** shows who has worked (check), who is working (indigo fill with a ping ring) and who is asking you (amber with an ink outline and a question badge);
  - the **floor** card shows the member with the floor, either working (typing dots and its current task) or asking the question;
  - the **minutes** record each member's status and what it decided.

**Signature element.** The bench: eight seats (circle, leaf, rounded square, diamond, hexagon, pentagon, octagon, document) on one line whose filled part tracks progress.

- A member keeps its shape everywhere: landing table, bench, floor card, minutes, brand sheet.
- So viewers of the video can follow "the Librarian found nothing, the Writer is writing" without reading.
- The brand mark is the same idea: eight dots around a table, the first one (the Interviewer) in accent.

**Fonts (Google Fonts).** Bricolage Grotesque (opsz 12–96, 500–800), Hanken Grotesk (400–700), Geist Mono (400, 500; the app's current mono).

**Tokens:**

```css
@theme {
  --font-sans: "Hanken Grotesk", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Bricolage Grotesque", "Hanken Grotesk", ui-sans-serif, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, monospace;
  --text-display: 3rem;    --text-display--line-height: 1.02;   /* 2rem below sm */
  --text-title: 1.75rem;   --text-title--line-height: 1.1;      /* member name on the floor */
  --text-read: 1.0625rem;  --text-read--line-height: 1.55;
  --text-ui: 0.9375rem;    --text-label: 0.8125rem;
  --radius: 0.875rem;      --radius-pill: 999px;                 /* cards 14px, buttons pill */
  --spacing-card: 1.75rem; --spacing-card-sm: 1.125rem;
}
:root {
  --background: oklch(0.965 0.006 270); --foreground: oklch(0.21 0.03 272);
  --card: oklch(0.995 0.002 270);       --muted: oklch(0.94 0.01 270);
  --muted-foreground: oklch(0.48 0.03 272);
  --border: oklch(0.9 0.012 270);       --input: oklch(0.62 0.03 272);  --ring: oklch(0.47 0.2 276);
  --primary: oklch(0.47 0.2 276);       --primary-foreground: oklch(0.99 0 0);
  --accent-mark: oklch(0.47 0.2 276);   --on-accent: oklch(0.99 0 0);      /* the app's indigo, a touch deeper */
  --kept: oklch(0.52 0.13 152);   --on-kept: oklch(0.99 0 0);
  --dropped: oklch(0.53 0.18 27); --on-dropped: oklch(0.99 0 0);
  --waiting: oklch(0.83 0.15 84); --waiting-ink: oklch(0.56 0.13 72); --ink-on-waiting: oklch(0.21 0.03 272);
  --seat-done: oklch(0.92 0.025 272);
  --shadow-card: 0 1px 2px oklch(0.21 0.03 272 / 6%), 0 12px 32px -16px oklch(0.21 0.03 272 / 22%);
}
.dark {
  --background: oklch(0.17 0.022 272); --foreground: oklch(0.95 0.008 272);
  --card: oklch(0.215 0.026 272);      --muted: oklch(0.27 0.028 272);
  --muted-foreground: oklch(0.75 0.025 272);
  --border: oklch(0.32 0.028 272);     --input: oklch(0.58 0.03 272);  --ring: oklch(0.7 0.15 276);
  --primary: oklch(0.7 0.15 276);      --primary-foreground: oklch(0.17 0.022 272);
  --accent-mark: oklch(0.7 0.15 276);  --on-accent: oklch(0.17 0.022 272);
  --kept: oklch(0.76 0.15 152);   --on-kept: oklch(0.17 0.022 272);
  --dropped: oklch(0.72 0.16 27); --on-dropped: oklch(0.17 0.022 272);
  --waiting: oklch(0.84 0.15 84); --waiting-ink: oklch(0.84 0.15 84); --ink-on-waiting: oklch(0.2 0.02 272);
  --seat-done: oklch(0.33 0.04 272);
  --shadow-card: 0 1px 2px oklch(0 0 0 / 40%), 0 14px 32px -14px oklch(0 0 0 / 65%);
}
/* + the shared shadcn aliases and @theme inline mapping (see Editorial). */
```

**Components and copy keys that change**

- New atom `MemberSeat` `{ stage, state, size }`: an inline SVG shape, the monogram and a state badge (`Check`, `MessageCircleQuestion`, `Ban`). It is decorative (`aria-hidden`); the text next to it carries the meaning.
  - Shapes and monograms live in code.
  - Member names need the new draft keys `committee.members.<stage>.name`.
- New molecule `CommitteeBench` (replaces `StageList` on the run page): an `<ol>` of eight chairs, each with seat, name, role (`stage_names.*`) and status (`attempt_status.*`), plus `aria-current` on the current chair.
  - Below 760 px the labels become visually hidden and only the seats show.
  - The minutes list carries the visible text there, so 360 px has one consistent layout.
- New organisms:
  - `FloorCard`: the current member working, or the `QuestionPanel` restyled as "the member asks you" with a speech bubble.
  - `MinutesList`: members that have started, each with name, role, status, and the summary when the read model has one (future).
  - Draft key `run_page.minutes_heading`.
- `RunScreen` order: back link plus Cancel run; then the title block (status pill, `answer_sent` line, h1, request, stub line); then the confirmation; then the outcome; then the bench card; then floor plus minutes.
- `MeasureBox`: a card with a textarea and two role tiles with lucide `BookOpen` and `Briefcase` plus a description (drafts). Generate is a pill button.
- New organism `CommitteeTable` (landing): eight seats on an ellipse, a 4 × 2 grid below 960 px. Draft keys: `committee.heading`, member names.
- `CatalogCard`: rounded card with name, rung pips, badge text, a progress bar and the count line.
- `RunList`: one card with divided rows and a status pill. `DashboardList`: rows with name link, status outline pill, pips and badge.
- **Nav links.** "Your runs" and "Start a new run" are tinted pills with an underline and an `ArrowRight`. "Sign out" is an outline pill without arrow or underline.

**Contrast.** All pairs pass. The weakest are the control border on the page background in light mode (3.30:1) and the amber rule (4.70:1). The ink question badge on the amber seat is 10.4:1. (Fixed during the check: the dark-mode badge first used `foreground`, which put amber on near-white.)

**Effort: large.**

- `globals.css` and `layout.tsx`.
- New `MemberSeat`, `CommitteeBench`, `FloorCard`, `MinutesList`, `CommitteeTable`.
- Restyled `PageShell`, `MeasureBox`, `RoleToggle`, `CatalogCard`, `RunScreen`, `QuestionPanel`, `TerminalPanel`, `CancelControl`, `RunList`, `DashboardList`.
- Gallery samples for every seat state.
- **Without the minutes summaries** (no read-model change): medium-to-large. The summaries need a new per-stage output field and are the first thing to drop.

**In the video.** The strongest. The bench turns the pipeline into a story you can narrate in one shot: seats fill one by one, the Interviewer turns amber and asks a question, the Creator answers, the Writer starts typing. It explains "AI committee" without a voice-over and gives the Frankenstein story (a human scale-development team, re-staffed by agents) a picture. It also makes the stub honest: even with placeholder steps, the bench shows only the real stage statuses.

---

## 3. Lab instrument

**Concept.** A precise, data-dense console:

- Dark first, a faint 32 px measurement grid, panels with corner ticks.
- Condensed caps captions and monospaced numbers.
- The landing pairs the request panel with a vertical validity-ladder gauge: rungs 1–3 solid, the human gate as a hard line with the approved text, rungs 4–5 hatched, and a draft note at rung 3 that a run can reach at most rung 3.
- The run page is an instrument readout:
  - a status bar with Status, Current step, Progress and Cancel run;
  - the request panel with the stub notice as its footer;
  - one channel per stage.

**Signature element.** The channel strip:

- Eight numbered channels (`01`–`08`), each with an LED: cyan running (pulsing), green done, amber with an ink ring asking you, hollow not started, grey answered or cancelled.
- A trace sweeps across the running channel.
- Paired with the ladder gauge, whose hatched rungs show what only human data can reach.
- The brand mark is a five-rung ladder with rung 3 in the accent colour.

**Fonts (Google Fonts).** IBM Plex Sans (400, 500, 600), IBM Plex Sans Condensed (500, 600, 700), JetBrains Mono (400, 500, 600).

**Tokens:**

```css
@theme {
  --font-sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-display: "IBM Plex Sans Condensed", "IBM Plex Sans", ui-sans-serif, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
  --text-display: 2.25rem; --text-display--line-height: 1.05;   /* 1.625rem below sm */
  --text-title: 1.125rem;  --text-read: 1rem; --text-read--line-height: 1.55;
  --text-ui: 0.875rem;     --text-caption: 0.6875rem; --tracking-caption: 0.14em;  /* caps captions */
  --radius: 0.1875rem;     --spacing-grid: 2rem; --spacing-row: 2.875rem;
}
:root {
  --background: oklch(0.962 0.005 240); --foreground: oklch(0.2 0.02 245);
  --card: oklch(0.993 0.002 240);       --muted: oklch(0.935 0.008 240);
  --muted-foreground: oklch(0.47 0.02 245);
  --border: oklch(0.86 0.01 240);       --input: oklch(0.6 0.02 240);   --ring: oklch(0.5 0.12 225);
  --primary: oklch(0.5 0.12 225);       --primary-foreground: oklch(0.99 0 0);
  --accent-mark: oklch(0.5 0.12 225);   --on-accent: oklch(0.99 0 0);
  --kept: oklch(0.52 0.13 150);   --on-kept: oklch(0.99 0 0);
  --dropped: oklch(0.54 0.18 27); --on-dropped: oklch(0.99 0 0);
  --waiting: oklch(0.83 0.15 85); --waiting-ink: oklch(0.56 0.12 72); --ink-on-waiting: oklch(0.2 0.02 245);
  --grid: oklch(0.915 0.007 240); --tick: oklch(0.6 0.02 240); --shadow-card: none;
}
.dark {
  --background: oklch(0.155 0.014 240); --foreground: oklch(0.95 0.008 230);
  --card: oklch(0.195 0.016 240);       --muted: oklch(0.24 0.018 240);
  --muted-foreground: oklch(0.74 0.02 235);
  --border: oklch(0.33 0.02 240);       --input: oklch(0.56 0.025 235); --ring: oklch(0.83 0.12 205);
  --primary: oklch(0.83 0.12 205);      --primary-foreground: oklch(0.17 0.02 240);
  --accent-mark: oklch(0.83 0.12 205);  --on-accent: oklch(0.17 0.02 240);   /* signal cyan */
  --kept: oklch(0.8 0.16 150);    --on-kept: oklch(0.17 0.02 240);
  --dropped: oklch(0.72 0.17 25); --on-dropped: oklch(0.17 0.02 240);
  --waiting: oklch(0.85 0.15 85); --waiting-ink: oklch(0.85 0.15 85); --ink-on-waiting: oklch(0.18 0.02 240);
  --grid: oklch(0.2 0.016 240);   --tick: oklch(0.5 0.03 235); --shadow-card: none;
}
/* + the shared shadcn aliases and @theme inline mapping. Default the app to .dark for this direction. */
```

**Components and copy keys that change**

- `PageShell`: grid background, thin top bar, caps wordmark.
- New atom `Panel` (corner ticks, head strip with a caption).
- New atom `Led` `{ status }`: decorative; the text next to it carries the status.
- `MeasureBox`: a panel with the heading as panel title, a textarea, the role choice as a two-way segmented control (`RoleToggle variant="segmented"`), a draft hint line and a caps Generate button.
- New organism `LadderGauge`. Draft keys: `ladder.heading`, `ladder.rung_label`, `ladder.max_rung_note`.
- `CatalogSection`: a table (Scale / Rung / Responses) that becomes stacked rows below 720 px. Draft keys: `catalog.heading`, `catalog.scale_column`, `ladder.rung_label`. "Responses" reuses `scale.response_count_label`.
- `RunScreen`:
  - new `RunReadout` replaces the status chip: caption plus value cells, the `answer_sent` row inside it, and the cancel confirmation as a row inside it. Draft keys: `run_page.status_caption`, `run_page.progress_caption`;
  - the request becomes a panel with the stub footer;
  - `QuestionPanel` gets an amber header strip with ink text, and options as keycap rows (`1`, `2`, `3`);
  - `TerminalPanel` replaces the readout at terminal.
- `StageList` becomes `ChannelStrip`: `<ol>` rows of number, LED, name, status (caps) and trace. Below 720 px the trace is hidden and the status always sits under the name.
- `RunList` and `DashboardList`: tables with LED status and a mono date.
- **Nav links.** "Your runs" and "Start a new run" are accent-outlined caps link buttons with an arrow. "Back to dashboard" is an underlined accent link. "Sign out" is a neutral outline button.

**Contrast.** All pairs pass in both modes. The weakest:

- light accent text on the page background, 5.03:1;
- control borders, 3.52:1 light and 3.95:1 dark.

Cyan in dark mode is very strong (11.3:1 on card), so dark is the better mode for this direction.

**Effort: medium to large.**

- `globals.css` and `layout.tsx` (fonts plus a default dark class).
- New `Panel`, `Led`, `RunReadout`, `ChannelStrip`, `LadderGauge`.
- Restyled `MeasureBox`, `RoleToggle`, `CatalogSection` (table), `QuestionPanel`, `TerminalPanel`, `RunList`, `DashboardList`.
- Responsive table CSS needs care at 360 px.

**In the video.** Looks impressive and "technical" for a few seconds, and dark frames compress well on YouTube. The trace and LEDs give motion while a run works. The weakness: it says "dashboard", not "committee". The agents become channels, so the narration has to carry the multi-agent idea. It also leans away from the friendly, non-clinical tone a respondent should feel.

---

## 4. Contrast results

WCAG 2.x. Each oklch value is converted to sRGB (gamut-clipped); tints are mixed in oklab over the surface they sit on. The same numbers are in the mockup's live table. Text needs 4.5:1, non-text marks 3:1.

**Every pair passes in all six palettes.**

| Use | Needs | Ed light | Ed dark | Co light | Co dark | In light | In dark |
|---|---|---|---|---|---|---|---|
| Body text | 4.5 | 15.61 | 15.04 | 16.04 | 16.54 | 16.20 | 16.90 |
| Text on card | 4.5 | 16.45 | 13.94 | 17.51 | 15.16 | 17.73 | 15.81 |
| Muted text on background | 4.5 | 5.80 | 8.30 | 5.92 | 8.59 | 6.10 | 8.50 |
| Muted text on card | 4.5 | 6.11 | 7.69 | 6.47 | 7.87 | 6.67 | 7.95 |
| Primary button label | 4.5 | 16.45 | 15.04 | 7.15 | 6.95 | 5.45 | 11.79 |
| Accent text on card (current status, links) | 4.5 | 8.29 | 8.02 | 7.25 | 6.37 | 5.50 | 11.28 |
| Accent text on background | 4.5 | 7.86 | 8.66 | 6.65 | 6.95 | 5.03 | 12.06 |
| Question text on waiting/14% tint | 4.5 | 15.48 | 10.75 | 16.37 | 11.69 | 16.59 | 12.33 |
| Ink on amber fill (highlighter, strip, seat monogram) | 4.5 | 10.27 | 10.64 | 10.41 | 10.99 | 10.61 | 11.78 |
| Text on muted (chips, hover, speech bubble) | 4.5 | 13.98 | 12.29 | 14.89 | 13.05 | 14.95 | 14.21 |
| Text on accent/14% tint (chips, checked option) | 4.5 | 12.98 | 11.10 | 14.04 | 12.56 | 14.51 | 12.37 |
| Text on accent fill (working seat, keycap) | 4.5 | 8.17 | 8.66 | 7.15 | 6.95 | 5.45 | 11.79 |
| "Yes, cancel the run" label on dropped | 4.5 | 5.75 | 7.00 | 5.62 | 7.21 | 5.39 | 7.15 |
| Accent mark on card (dots, bars, LEDs, focus) | 3 | 8.29 | 8.02 | 7.25 | 6.37 | 5.50 | 11.28 |
| Accent mark on background | 3 | 7.86 | 8.66 | 6.65 | 6.95 | 5.03 | 12.06 |
| Kept mark (check, LED) | 3 | 5.51 | 8.39 | 5.11 | 8.67 | 5.09 | 10.38 |
| Dropped mark | 3 | 5.83 | 6.48 | 5.70 | 6.61 | 5.44 | 6.84 |
| Amber mark (question border, asked rule) | 3 | 4.64 | 10.05 | 4.70 | 10.64 | 4.68 | 11.45 |
| Control border on card | 3 | 3.84 | 3.99 | 3.60 | 4.09 | 3.85 | 3.95 |
| Control border on background | 3 | 3.65 | 4.31 | 3.30 | 4.46 | 3.52 | 4.22 |
| Check on kept badge | 3 | 5.43 | 9.06 | 5.04 | 9.46 | 5.04 | 10.85 |
| Amber icon on ink badge / ink outline on amber | 3 | 10.27 | 10.64 | 10.41 | 10.99 | 10.61 | 11.78 |
| Monogram on done seat (Committee) | 4.5 | – | – | 13.99 | 10.61 | – | – |

Decorative and therefore not counted:

- the hairline rules and panel borders (`--border`);
- the measurement grid and corner ticks;
- the amber fill itself (always paired with ink);
- the status dots and LEDs (the label next to them carries the status);
- the seat shapes' dashed outline;
- the trace.

---

## 5. Checks run

- **Overflow.** "Check all frames" (also `window.checkAll()`): 108 frames, no horizontal scroll at 1280 or 360 px. The first run found the Editorial brand sheet 4 px too wide at 360 px (the wordmark did not wrap); fixed.
- **Screenshots in the browser pane.** Checked:
  - Committee landing and running (1280 light), awaiting (360 dark);
  - Editorial awaiting (360 light) and landing (1280 dark);
  - Instrument running (1280 dark) and cancelled (360 light);
  - side by side for cancel confirm (360 light) and just answered (360 dark).

  Fixed after looking:
  - the Editorial "Request" label inherited the serif abstract size;
  - the Committee bench kept 52 px seats at 360 px (an inline size overrode the breakpoint);
  - the dark-mode question badge contrast;
  - an empty readout cell in the Instrument cancel confirmation;
  - a detached human-gate line in the Committee catalog header.
- **Contrast.** Computed in the page for all three directions and both modes; no failures.
- **Not verified:**
  - **Fonts.** The browser pane had no network, so no Google Font loaded. Every screenshot shows the fallbacks (Georgia for Newsreader, system sans for the rest). Line lengths, the Bricolage monograms and the Plex Condensed captions will look tighter with the real fonts. Re-check `index.html` in a normal browser before deciding, and re-run "Check all frames" there, because wider real fonts could change the 360 px results.
  - `field-sizing: content` grows the textarea only in Chromium.
  - Real Tailwind output of the token blocks, and `next/font` loading of these families, were not built.
  - Keyboard focus order and screen-reader output were not tested. The markup follows the existing aria patterns (`aria-current`, `role="status"` for `answer_sent`, `role="group"` for the confirmation, outcome `tabIndex=-1`).

---

## 6. Recommendation

**Committee chamber**, with two borrowings:

- **The human-gate line and the hatched rungs of the Instrument ladder gauge**, as the catalog and report ladder graphic. It tells the honesty story in one picture.
- **Editorial's serif for the question text only** (Newsreader at `text-read`). It makes the moment the committee asks the Creator feel considered.

Why:

- It is the only direction where the product's core idea is visible without explanation, which helps "Innovation/Idea" and "Presentation" and gives the video its through-line.
- It keeps the app's indigo, so the existing `accent` tests and gallery survive.
- It stays friendly enough for respondents.

If time is short, build in this order:

1. Tokens and fonts.
2. `MemberSeat` plus `CommitteeBench`.
3. The restyled `QuestionPanel` as the floor card.

Leave the landing table and the minutes summaries for last.
