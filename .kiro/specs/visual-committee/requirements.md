# Requirements Document

## Introduction

The visual-committee spec gives the Web_App the "Committee chamber" look from the owner's visual-direction study (`docs/mockups/arah-visual/arah-visual-notes.md` section 2 and section 6, mockup `docs/mockups/arah-visual/index.html`). Each pipeline stage is shown as a committee Member with a fixed geometric Seat. The run page shows the Bench (all eight Members), the Floor_Card (the Member who has the floor) and, in Tier B, the Minutes. The validity ladder gets the "human gate" line and hatched upper rungs. Light and dark colour tokens, new fonts and a no-flash dark mode come with it.

It changes **presentation only**. It adds no read-model field, no RPC, no migration, no pipeline change and no value change to an existing copy key. New copy keys are added as `null` until the owner approves their text (see "Copy").

The work comes in three tiers. Each tier is a set of separable tasks. A later tier can be cut without leaving an earlier tier broken.

| Tier | Contains | Shippable alone |
| --- | --- | --- |
| A (must have) | Tokens, fonts, dark mode, contrast test, `MemberSeat`, `CommitteeBench` in place of `StageList` on the run page, `FloorCard` around `QuestionPanel`, component gallery samples | Yes. Tier A touches no Tier B or Tier C file. |
| B (optional) | `MinutesList`, compact `LadderGauge` and restyled `ValidityLadderFull`, `MeasureBox` and `RoleToggle` restyle, nav links, `CatalogCard` restyle, terminal-outcome placement | Needs Tier A. |
| C (optional) | `CommitteeTable` on the landing page, `RunList` and `DashboardList` restyle, theme toggle, per-stage summary display | Needs Tier A. Each part is independent. |

### Sources and verified facts

Every fact below was read from the repository on 3 Dec 2026. The draft guidance in `contekan-spec/09-visual-committee.md` marked four claims "not verified"; their result is in the last four rows.

| Fact | Where verified |
| --- | --- |
| The run page is `src/app/runs/[id]/page.tsx`. It renders `RunScreen` from `src/components/organisms/RunScreen.tsx` (an organism, not a template). `PageShell` is the only template in use. | file reads |
| `RunScreen` renders, in this order: back link, h1, request text, status chip, `answer_sent` live region, stub notice, poll-error live region, `QuestionPanel`, `StageList`, `BriefPanel`, `TerminalPanel`, `CancelControl`, cancel message. | `RunScreen.tsx` |
| `StageList` takes `items` of `{ key, name, statusLabel, tone, icon }`, renders an `<ol>` with `aria-current="step"` on the current row, and shows the status through `RunStateChip`. | `StageList.tsx` |
| The displayed stage status has ten values: `not_started`, `running`, `succeeded`, `failed`, `asked`, `ended_early`, `looped_back`, `abandoned`, `cancelled`, `answered` (`StageDisplayStatus` in `src/lib/run-screen/view.ts`). The draft guidance named only eight of them (`ended_early` was missing). | `view.ts` |
| `looped_back`, `abandoned` and `ended_early` have the neutral tone in `STAGE_STATUS_TONE`. | `view.ts` |
| Fonts today: `Geist` (`--font-geist`) and `Geist_Mono` (`--font-geist-mono`), bound in `@theme inline` as `--font-sans` and `--font-mono`. No `--font-display` or `--font-serif` exists. | `layout.tsx`, `globals.css` |
| `globals.css` defines `--color-accent`, `--color-kept`, `--color-dropped`, `--color-waiting` in a static `@theme` block, and `--accent` (neutral) in `:root` / `.dark`. `@theme inline` has no `--color-accent` mapping, so `bg-accent`, `text-accent` and `border-accent` resolve to the indigo `@theme` value today. | `globals.css` |
| Class uses of the indigo `accent` colour: `RunStateChip.tsx` (`border-accent/40 bg-accent/15`), `StageList.tsx` (`border-l-accent`), `RunNotFound.tsx` (`text-accent`). No file in `src/components/ui/` uses `accent`. | grep of `src/` |
| `StatusLabel.tsx` gives the `draft` scale status the amber classes (`border-waiting/40 bg-waiting/15`). The notes require Draft to be neutral. | `StatusLabel.tsx` |
| Nothing sets the `.dark` class. There is no `next-themes`, no `matchMedia` and no `prefers-color-scheme` use in `src/`. | grep of `src/`, `package.json` |
| `tw-animate-css` is imported. The only motion class in `src/components` is `animate-spin` on `SubmitButton`. No `prefers-reduced-motion` rule exists in the app or in `.kiro/steering/`. This spec introduces that rule (FR-VIS-08). | grep of `src/`, `.kiro/steering/` |
| The component gallery is `src/app/dev/components/page.tsx`, with samples in `samples.ts` and interactive samples in `GalleryInteractive.tsx`. `gallery.test.tsx` checks that every sample string carries "TEST ONLY" and that all ten stage statuses are covered. | file reads |
| Fonts exist in the installed Next 16.4.6 font data with these axes: Bricolage Grotesque `opsz` 12 to 96 and `wght` 200 to 800; Hanken Grotesk `wght` 100 to 900; Newsreader `opsz` 6 to 72 and `wght` 200 to 800; Geist Mono `wght` 100 to 900. Both new display families are variable fonts, so `next/font/google` needs no `weight` list for them. (Result of the draft's "font" check, list part.) | `node_modules/next/dist/compiled/@next/font/dist/google/font-data.json` |
| The copy helper has no fallback: `copy(key)` and `get("copy", key)` throw `ConfigError` (reason `unset`) for a `null` key. A page that reads a `null` key fails. The earlier specs (ui-shell, report-and-review) commit new keys as `null` and write the text only after the owner approves it. (Result of the draft's "null key" check.) | `src/lib/copy/copy.ts`, `.kiro/steering/app-config.md` |
| `lucide-react` 1.84.0 exports `BookOpen`, `Briefcase`, `Check`, `Ban`, `ArrowRight`, `Sun`, `Moon`. `MessageCircleQuestion`, `MessageCircleReply`, `CircleX` are already used by `StageList`. | `node_modules/lucide-react` |
| `.kiro/steering/` has no accessibility or motion file. Its relevant rules are `ui-components.md` (atomic layers, presentational components take props only, every metric number through `MonoNumber`, 360 px without horizontal scroll, no Halloween styling, lucide icons) and `user-facing-copy.md` (no inline labels, forbidden phrases, simulation is not validation). | steering files |
| **Not verified:** how the fonts look in a browser with network access (the mockup was reviewed offline). Owner gate G-FONT in tasks.md. | notes section 5 |
| **Not verified:** `field-sizing: content` works only in Chromium. Tier B ships a fixed `rows` fallback (FR-VIS-45). | notes section 5 |
| **Not verified:** focus order and screen-reader output of the mockup. Tier A tests assert the ARIA contract in jsdom; a manual screen-reader pass stays an owner check (gate G-A-QA). | notes section 5 |

### Files this spec touches, reads only, or shares

**Shared with report-and-review.** The report page belongs to `.kiro/specs/report-and-review/`. That spec is written but its code is not in the repository yet (`src/app/runs/[id]/report/` does not exist). The two specs can land in either order. Each file below has one owner per concern:

| File | visual-committee | report-and-review | Rule |
| --- | --- | --- | --- |
| `src/app/globals.css` | Replaces the token blocks (`@theme`, `@theme inline`, `:root`, `.dark`), adds the seat and typing-indicator rules, adds a print token reset (Tier A). | Appends `@media print` layout rules (`[data-print="hide"]`, `break-inside`, rung border). | Each spec edits its own marked section (`/* visual-committee: ... */`). The print token reset of this spec only sets colour variables; report-and-review's print rules only set layout. Whoever lands second rebases and keeps both. |
| `src/app/layout.tsx` | Fonts, dark-mode script, `suppressHydrationWarning`. | Not touched. | This spec only. |
| `src/components/organisms/RunScreen.tsx` | Replaces `StageList` with `CommitteeBench`, wraps the question and working state in `FloorCard`. | Not touched. | This spec only. |
| `src/components/molecules/TerminalPanel.tsx` | Tier B only: one optional prop for the cancelled outcome body. | Replaces the `succeeded` branch with a report link. | Different branches of the same JSX. Tier B task waits until report-and-review task 11.3 has landed, or rebases. |
| `src/lib/run-screen/view.ts`, `src/lib/run-screen/project.ts` | Read only. | Change the `succeeded` terminal variant and `projectTerminal`. | This spec adds a separate `committee-labels.ts` so these two files stay untouched. |
| `src/components/molecules/ValidityLadderFull.tsx` | Tier B: restyle only. Props, element order, `data-slot`, `data-rung`, `data-current`, `aria-current` and visible text stay as they are. | Reads it (report header). Its print rule targets `[data-slot="validity-rung"][data-current]`. | This spec owns the file. The report tests keep passing. |
| `src/lib/config/schemas/copy.ts`, `app-config/copy-text.yaml` | Adds the `committee` group, `validity_ladder.heading`, `validity_ladder.max_rung_note` and other new keys (all `null` first). | Adds `report.*` and `review.*` keys, removes `run_page.succeeded_body`. | Disjoint keys. Whoever lands second rebases. |
| `src/components/organisms/QuestionPanel.tsx`, `RunStateChip.tsx`, `StatusLabel.tsx`, `RunNotFound.tsx`, `StageList.tsx` | Restyle (classes only). `StageList.tsx` stays unused by the run page and is kept. | Not touched. | This spec only. |
| `src/app/dev/components/{page.tsx,samples.ts}` | Adds samples. | Adds report samples. | Append-only edits. Rebase on conflict. |
| `src/app/dashboard/scales/[id]/page.tsx`, `ScaleDetail.tsx` | Read only. | Change them. | Not touched here. |

**Read only:** `app-config/copy-text.yaml` values already approved, `src/lib/run-screen/*`, `src/pipeline/*`, `docs/desain-ui.md`, `docs/PRD.md`, `.kiro/steering/*`.

**Stated drift for the owner (this spec does not edit these):** `docs/desain-ui.md` and `.kiro/steering/ui-components.md` say "indigo-600 accent" and "Geist for UI text". Accepting OD-VIS-1 makes both statements outdated. The owner updates them; task 17.1 lists the exact lines.

## Glossary

- **Web_App**: The Next.js App Router application in `src/app/` with components in `src/components/`.
- **Member**: The presentation of one stage as a committee member: Seat_Shape, Monogram, member name (copy), and role (the existing `stage_names.<stage>` text).
- **Stage_Name**: One of the eight values of `StageName` in `src/pipeline/registry.ts`: `interviewer`, `literature`, `item_writer`, `language_reviewer`, `content_panel`, `structural_screening`, `simulation`, `reporter`. Stage_Order is that order.
- **Seat_Shape**: The outline of a Seat, fixed per Stage_Name: circle, leaf, rounded square, diamond, hexagon, pentagon, octagon, document, in Stage_Order.
- **Monogram**: The two letters inside a Seat (`IV`, `LB`, `WR`, `ED`, `PN`, `AN`, `RH`, `RP` in the mockup), a code constant.
- **Seat_State**: One of `idle`, `working`, `asking`, `done`, `answered`, `cancelled`, `failed`, derived from the existing `StageDisplayStatus` by a pure function (FR-VIS-12).
- **Seat**: The `MemberSeat` atom: an inline SVG of a Seat_Shape, the Monogram and a state badge.
- **Bench**: The `CommitteeBench` molecule: an ordered list of the eight Members with their Seat and status text.
- **Floor_Card**: The `FloorCard` molecule: the card for the current Member, showing either the working state or the Question_Panel.
- **Question_Panel**: The existing `QuestionPanel` organism.
- **Minutes**: The `MinutesList` molecule (Tier B): the Members that have started, with name, role, status and, when present, a summary.
- **Ladder_Gauge**: The validity ladder graphic: rungs 1 to 3 solid, the human-gate line, rungs 4 and 5 hatched.
- **Token_Block**: The CSS in `src/app/globals.css` made of `@theme`, `@theme inline`, `:root` and `.dark`.
- **Drafted_Chrome_Key**: A new copy key for UI chrome whose text Kiro drafts and the owner approves (ui-shell glossary). It is committed as `null` until approved.
- **Owner_Wording_Key**: A new copy key with honesty-bearing wording that only the owner writes. It is committed as `null`.
- **Gate**: A task that only the owner can finish. Tasks that need the gate's answer do not start before it.
- **Status_Text**: The visible text of a stage status (`run_page.attempt_status.*` or `run_page.answered_label`). It is the only carrier of a status's meaning.

## Requirements

### Requirement 1: Tokens, accent rename, status colours (Tier A)

**User story:** As a Creator, I want the app's colours to look the same in light and dark mode and to mean one thing each, so that amber always means "waiting on you".

1. `FR-VIS-01` THE Token_Block in `src/app/globals.css` SHALL carry the Committee token values from the notes (section 2, "Tokens"): `--background`, `--foreground`, `--card`, `--muted`, `--muted-foreground`, `--border`, `--input`, `--ring`, `--primary`, `--primary-foreground`, `--accent-mark`, `--on-accent`, `--kept`, `--on-kept`, `--dropped`, `--on-dropped`, `--waiting`, `--waiting-ink`, `--ink-on-waiting`, `--seat-done`, `--shadow-card`, `--radius`, each in `:root` and `.dark`. Every value SHALL be the one in the owner-approved palette (OD-VIS-1). THE spec SHALL NOT change a value on its own.
2. `FR-VIS-02` THE colours `kept`, `dropped`, `waiting` SHALL move from the static `@theme` block into `:root` and `.dark`, and `@theme inline` SHALL map each (and `accent-mark`, `on-accent`, `on-kept`, `on-dropped`, `waiting-ink`, `ink-on-waiting`, `seat-done`) to `--color-<name>` and `--shadow-card`, so a mode can change them.
3. `FR-VIS-03` THE static `--color-accent` in `@theme` SHALL be removed. THE mark colour SHALL be `--color-accent-mark`. `@theme inline` SHALL map `--color-accent` to `var(--accent)` (the neutral hover colour). THE three class uses `border-accent/40 bg-accent/15` (`RunStateChip.tsx`), `border-l-accent` (`StageList.tsx`) and `text-accent` (`RunNotFound.tsx`) SHALL change to `accent-mark` in the same task, so no element changes colour by accident.
4. `FR-VIS-04` THE amber colour `waiting` SHALL mean only "waiting on you". It SHALL always be paired with ink: an outline in `waiting-ink`, text in `foreground` or `ink-on-waiting`, or an icon. The scale status `draft` (`StatusLabel.tsx`) SHALL use the neutral classes, not amber. The existing test assertion that an `asked` stage chip contains `bg-waiting` SHALL stay true.
5. `FR-VIS-05` THE Token_Block SHALL keep every `--sidebar-*` and `--chart-*` variable and every shadcn alias that exists today. No token that no task of this spec uses SHALL be added (no `--text-display`, `--spacing-card`, `--radius-pill` before the task that needs it).
6. `FR-VIS-06` WHEN the page is printed, THE Token_Block SHALL use the light values: a `@media print` block under `:root.dark` SHALL reset the colour variables of FR-VIS-01 to their `:root` values, so a report printed in dark mode has dark text on a light page. A test SHALL assert that every variable in that block equals its `:root` value.
7. `FR-VIS-07` EVERY text and mark colour pair listed in the design table "Contrast pairs" SHALL meet its WCAG 2.x threshold (4.5:1 for text, 3:1 for marks) in `:root` and in `.dark`. A vitest test SHALL parse `globals.css`, convert each `oklch` value to sRGB (gamut-clipped, the method of the notes section 4), and assert `ratio >= threshold`. THE test SHALL assert thresholds only, never the numbers of the notes. IF a pair fails, THEN the task SHALL stop and report the pair and its ratio to the owner; it SHALL NOT change a token value.
8. `FR-VIS-08` THE Web_App SHALL respect `prefers-reduced-motion`. Every animation this spec adds (seat ping ring, typing indicator) SHALL be declared only inside `@media (prefers-reduced-motion: no-preference)`. Under `reduce`, the ping ring SHALL be a static ring and the typing indicator SHALL be three static dots. Information SHALL never depend on motion: the Status_Text carries it. A test SHALL assert that every `animation` declaration added by this spec sits inside the `no-preference` block. The existing `animate-spin` on `SubmitButton` is outside this spec (it shows a pending action and has a text label).

### Requirement 2: Fonts and dark mode (Tier A)

**User story:** As a Creator on a dark system theme, I want the app to open in dark mode without a white flash.

1. `FR-VIS-09` THE root layout SHALL load, through `next/font/google`, Bricolage Grotesque (axes `opsz`, variable `--font-bricolage`), Hanken Grotesk (variable `--font-hanken`), Newsreader (axes `opsz`, variable `--font-newsreader`) and keep Geist Mono (`--font-geist-mono`). It SHALL stop loading Geist Sans. `@theme inline` SHALL bind `--font-sans` to Hanken Grotesk, `--font-display` to Bricolage Grotesque, `--font-serif` to Newsreader and `--font-mono` to Geist Mono. Every font SHALL use `display: "swap"`. `MonoNumber` SHALL keep `font-mono`.
2. `FR-VIS-10` THE root layout SHALL apply the `dark` class on `<html>` from the system preference (`prefers-color-scheme: dark`) before the first paint, with a constant inline script that has no interpolated value. THE script SHALL also follow a later change of the system preference. THE `<html>` element SHALL carry `suppressHydrationWarning`. THE script SHALL live in `src/lib/visual/theme-script.ts` as an exported string constant and SHALL be tested by running it against a stubbed `matchMedia`.
3. `FR-VIS-11` WHERE OD-VIS-2 is "system preference plus a toggle" (Tier C), THE toggle SHALL be added by FR-VIS-91. WHILE OD-VIS-2 is "system preference only", THE Web_App SHALL show no toggle.

### Requirement 3: Members and Seats (Tier A)

**User story:** As a viewer of the demo video, I want each stage to keep one recognisable shape, so that I can follow "the Librarian found nothing, the Writer is writing" without reading.

1. `FR-VIS-12` A pure function `seatStateFor(status: StageDisplayStatus): SeatState` in `src/lib/visual/seat-state.ts` SHALL map: `not_started`, `looped_back`, `abandoned` to `idle`; `running` to `working`; `asked` to `asking`; `succeeded`, `ended_early` to `done`; `answered` to `answered`; `cancelled` to `cancelled`; `failed` to `failed`. THE function SHALL be total over the ten values and SHALL throw an `Error` naming the received value for any other value. (This differs from the draft in two places: `ended_early` is added, and `looped_back` is `idle` because its tone is neutral and another stage is the one working. The Status_Text keeps saying "Sent back for rewriting".)
2. `FR-VIS-13` THE constants `SEAT_SHAPES` (Stage_Name to Seat_Shape) and `MONOGRAMS` (Stage_Name to two uppercase letters) SHALL live in `src/lib/visual/seat-shapes.ts`, typed `Record<StageName, ...>` so the compiler rejects a missing stage. THE eight Seat_Shapes SHALL be pairwise different. Seat_Shape and Monogram are code, not copy. Their values are proposals until the owner approves them together with the member names (OD-VIS-3).
3. `FR-VIS-14` THE atom `MemberSeat({ stage, state, size })` in `src/components/atoms/MemberSeat.tsx` SHALL render an inline `<svg>` of the Seat_Shape with the Monogram and, for the states `asking`, `done`, `cancelled`, `failed`, a lucide state badge (`MessageCircleQuestion`, `Check`, `Ban`, `CircleX`). THE root element SHALL have `aria-hidden="true"`, `focusable="false"` and `data-slot="member-seat"`, `data-stage`, `data-state`. THE atom SHALL read no copy, no config and no data.
4. `FR-VIS-15` THE Seat SHALL show each state by shape fill, outline and badge, never by colour alone: `idle` dashed outline, no fill; `working` accent fill with a ping ring; `asking` amber fill with a `waiting-ink` outline and ink monogram; `done` `seat-done` fill with the check badge; `answered` muted fill; `cancelled` muted fill with the `Ban` badge; `failed` `dropped` outline with the `CircleX` badge.
5. `FR-VIS-16` THE Seat SHALL NOT use a face, a skull, a ghost or a seasonal motif (`ui-components.md`: no Halloween styling). The `done` state SHALL show only that the stage finished; it SHALL NOT use words or icons that claim a stage passed validation. The `simulation` Member SHALL use the same states as every other Member.

### Requirement 4: Committee Bench on the run page (Tier A)

**User story:** As a Creator, I want to see which committee member is working, which one is asking me something, and which are done.

1. `FR-VIS-17` THE molecule `CommitteeBench` in `src/components/molecules/CommitteeBench.tsx` SHALL replace `StageList` on the run page. It SHALL take `{ heading, currentStepLabel, currentStage, items }`, where each item is `{ key, memberName, roleName, statusLabel, tone, status }`, and read no copy. IT SHALL render a `<section data-slot="committee-bench" aria-label={heading}>` with a visible `<h2>` and an `<ol>` of the items in the given order.
2. `FR-VIS-18` EACH `<li>` SHALL hold the Seat, the member name, the role name, and the Status_Text in `RunStateChip` (same `tone` classes as today, same label text). THE row whose key equals `currentStage` SHALL carry `aria-current="step"` and show the visible `currentStepLabel`. WHEN `currentStage` is `null`, no row SHALL carry `aria-current`.
3. `FR-VIS-19` THE Status_Text SHALL be the only carrier of meaning. The Seat, its colour and its badge are decorative (`aria-hidden`). A test SHALL assert that every `<li>` contains the status label as visible text and that the Seat is hidden from the accessibility tree.
4. `FR-VIS-20` AT 760 CSS pixels and wider, THE Bench SHALL lay the eight items on one line, joined by a progress line whose filled part is the share of items in the states `done` or `answered`. THE progress line SHALL be `aria-hidden`. BELOW 760 CSS pixels, THE Bench SHALL be a vertical list with the Seat on the left and member name, role name and Status_Text stacked on the right. No text SHALL be hidden at any width in Tier A, so Tier A is complete without the Minutes. (The draft hid the names below 760 px and relied on the Minutes. That makes Tier A depend on Tier B, so it is replaced; FR-VIS-47 adds the compact variant when the Minutes exist.)
5. `FR-VIS-21` THE Bench SHALL show the real stage statuses only. A stub stage SHALL look like any other stage. THE existing `StubNotice` / `partialStubNotice` SHALL stay visible in every run state, unchanged.
6. `FR-VIS-22` THE Web_App SHALL render the run page without horizontal scrolling at 360 CSS pixels in light and dark mode. Long names SHALL wrap (`[overflow-wrap:anywhere]`).
7. `FR-VIS-23` THE file `src/components/molecules/StageList.tsx` and its tests SHALL stay unchanged and the gallery SHALL keep its sample. `StageList` SHALL no longer be imported by `RunScreen`.

### Requirement 5: Floor card (Tier A)

**User story:** As a Creator, I want the committee member who is asking me a question to look like the one speaking to me.

1. `FR-VIS-24` THE molecule `FloorCard` in `src/components/molecules/FloorCard.tsx` SHALL take `{ stage, memberName, roleName, eyebrow, state, statusLabel, children? }` and render a card with the Seat (size large), the member name (an `<h2>` when the card has no children; a title-styled `<p>` when it wraps the Question_Panel, which supplies the `<h2>`, so each card has exactly one heading), the role name, the eyebrow text (`run_page.current_step_label`) and the Status_Text. It SHALL read no copy.
2. `FR-VIS-25` WHILE the open question is shown, THE run page SHALL render the existing `QuestionPanel` as the children of the `FloorCard` of the asking Member (`state="asking"`). THE `QuestionPanel` SHALL keep its heading (`run_page.question_heading`), its stage name line, its options or textarea, its submit button and its messages. THE question text SHALL use the serif face (`font-serif`) at `text-read`. THE panel SHALL have the amber treatment of FR-VIS-04: a `waiting-ink` rule and a tinted background, with `foreground` text.
3. `FR-VIS-26` WHILE the Run_Status is `queued` or `running`, there is a `currentStage`, and no question is open, THE run page SHALL render a `FloorCard` with `state="working"`, the Member's Status_Text, and a typing indicator (`aria-hidden`). WHEN `preparingNextQuestion` is true, THE Status_Text SHALL be `run_page.preparing_next_question`. THE Floor_Card SHALL NOT be rendered at a terminal status, because then `currentStage` is `null`.
4. `FR-VIS-27` THE `QuestionPanel` behaviour SHALL not change: answer submission, `answer_sent`, the disabled state, the live count, the empty-answer message, `buildAnswer`, and the cancel flow including the focus on "Keep the run" (`run_page.cancel_confirm_no`). All tests in `question-panel.test.tsx` and `CancelControl.test.tsx` SHALL pass without a changed assertion.
5. `FR-VIS-28` THE Floor_Card SHALL add no live region. The existing live regions (`answer_sent`, poll error) SHALL stay as they are.
6. `FR-VIS-29` THE question text and option strings SHALL still render as text children (never HTML).

### Requirement 6: Run page wiring and member names (Tier A)

1. `FR-VIS-30` THE member names SHALL come from the copy keys `committee.members.<stage>.name` (eight keys). THE keys SHALL be committed as `null` and written only after OD-VIS-3 (Drafted_Chrome_Key). THE labels SHALL be read on the server by a function `committeeLabels()` in `src/lib/run-screen/committee-labels.ts`, passed to `RunScreen` as the new prop `committee: { memberNames: Record<StageName, string> }`. THE files `src/lib/run-screen/view.ts` and `project.ts` SHALL stay untouched.
2. `FR-VIS-31` IF a member-name key is `null`, THEN the run page SHALL fail as every unset key does today (a `ConfigError` naming the key, surfaced by `withConfigErrorSurfaced`). No inline name and no fallback SHALL exist. THE tasks that wire the names SHALL wait for the gate.
3. `FR-VIS-32` THE order of the run page SHALL be: back link, h1, request text, status chip, `answer_sent`, stub notice, poll error, **Bench**, **Floor_Card**, brief panel, terminal panel, cancel control, cancel message. (The question moves from above the stage list to below the Bench. The draft's full re-order, which moves the cancel control up and hides the status chip at the end of a run, is Tier B, FR-VIS-47 and FR-VIS-50.)
4. `FR-VIS-33` THE change SHALL not alter `RunScreen`'s poller, state, actions, cancel flow, or any value of the run read model. `answerAction`, `cancelAction`, `pollIntervalSeconds` and `maxAnswerChars` SHALL stay as they are.

### Requirement 7: Component gallery (Tier A)

1. `FR-VIS-34` THE gallery at `/dev/components` SHALL show `MemberSeat` in every Seat_State for two stages in both light and dark (a wrapper with the `dark` class), a `CommitteeBench` sample covering all ten stage statuses, and a `FloorCard` sample in the `working` and `asking` states. EVERY sample string SHALL carry "TEST ONLY". THE gallery test "covers every tone and all ten stage statuses" SHALL stay true.

### Requirement 8: Tier B

**User story:** As a Creator, I want a written record of the meeting, a clear ladder, and clearer inputs and links.

1. `FR-VIS-40` THE molecule `MinutesList` SHALL list the Members whose status is not `not_started`, in Stage_Order, each with the Seat, member name, role name, Status_Text and, only when the item has a non-empty `summary`, the summary text. IT SHALL use the heading `run_page.minutes_heading` (Drafted_Chrome_Key). IT SHALL add no read-model field (see FR-VIS-93).
2. `FR-VIS-41` THE Minutes SHALL sit beside or below the Floor_Card (side by side from 960 px). At 360 px the Minutes SHALL stack name, then status, then summary.
3. `FR-VIS-42` THE molecule `LadderGauge` (compact) SHALL draw five rungs as pips, rungs 1 to 3 solid up to the scale's tier, a gap line at the human gate, and rungs 4 and 5 hatched. IT SHALL be `aria-hidden` (the `ValidityBadge` text beside it already states the rung). IT SHALL be used in `CatalogCard` for app-built scales. IT SHALL validate the tier with `assertValidityTier`.
4. `FR-VIS-43` THE `ValidityLadderFull` molecule SHALL keep its props, element order (rungs 5 to 1, the `humanGate` separator between rung 4 and rung 3), `data-slot`, `data-rung`, `data-current`, `aria-current`, visible text and its tier validation. IT SHALL restyle rungs 4 and 5 with a hatched background (a pattern, so it survives print and does not rely on colour) and draw the gate as a hard line. WHERE the prop `maxRungNote` is given, IT SHALL show that text beside rung 3; the text comes from `validity_ladder.max_rung_note` (Owner_Wording_Key). THE report-and-review tests for the ladder SHALL pass unchanged.
5. `FR-VIS-44` THE hatch SHALL be decorative; every rung SHALL still show its label, and the hatch SHALL NOT be the only way to tell that rungs 4 and 5 need human data (the human-gate text says it).
6. `FR-VIS-45` THE `MeasureBox` SHALL use a multi-line `<textarea>` (`rows` 4, `field-sizing-content`, a maximum height, vertical resize) in place of the single-line input. THE Enter key SHALL insert a new line; the form SHALL submit through the Generate button. THE existing `measure-box.test.tsx` behaviour tests (empty text, no role, restore, sign-up redirect, generate) SHALL pass. `shortcut: field-sizing works only in Chromium; elsewhere the textarea keeps four rows and scrolls`.
7. `FR-VIS-46` THE `RoleToggle` SHALL render two selectable tiles (radio semantics kept through `ui/radio-group`), with the lucide icons `BookOpen` (scientist) and `Briefcase` (business) and a description line from `measure.role_desc_scientist` and `measure.role_desc_business` (Drafted_Chrome_Keys). THE props `value`, `onChange`, `labels`, `name`, `labelledBy` SHALL keep working; the descriptions are an optional prop.
8. `FR-VIS-47` THE `CommitteeBench` SHALL accept `compact`. WHEN `compact` is true and the viewport is narrower than 760 px, THE Bench SHALL show the Seats in one row with the member name, role and Status_Text visually hidden (still in the accessibility tree), because the Minutes carry the visible text. `RunScreen` SHALL pass `compact` only when it also renders the Minutes.
9. `FR-VIS-48` THE nav links "Your runs" (`nav.dashboard_link`) and "Start a new run" (`nav.new_run_link`) SHALL be visibly links: a tinted pill with an underline and an `ArrowRight` icon (new atom `NavLink`). "Sign out" SHALL be a quieter outline button with no arrow. "Back to dashboard" SHALL use the one link style. THE copy SHALL not change; `landing-nav.test.tsx` SHALL pass.
10. `FR-VIS-49` THE `CatalogCard` SHALL restyle to the Committee card (rounded card, rung pips from the compact gauge, badge text, progress bar, count line) and the catalog section SHALL show `catalog.heading` (Drafted_Chrome_Key). THE `MonoNumber` rule SHALL hold for every number. THE raw-template rule SHALL hold (no pre-filled template).
11. `FR-VIS-50` WHERE OD-VIS-5 is yes, AT a terminal status, THE run page SHALL hide the header status chip, place the `TerminalPanel` directly under the request text, and give the panel `tabIndex={-1}` as the focus target after a cancel. THE `cancelled` outcome SHALL show the existing label `labels.runStatus.cancelled` (copy `pipeline_run.status_cancelled`) once, plus the body `run_page.cancelled_stage_template` ("Stopped at the {stage} step.", Drafted_Chrome_Key, raw template through `TemplateText`) naming the stage whose slot shows `cancelled`. THIS requirement changes the wording of run-screen Requirement 9.10 ("cancelled shows only `pipeline_run.status_cancelled`") and the run-screen tests that check the status chip at a terminal status; tasks.md lists them.
12. `FR-VIS-51` THE Floor_Card SHALL show the step position with the raw template `run_page.step_progress_template` ("Step {n} of {total}", Drafted_Chrome_Key) through `TemplateText`, with both numbers in `MonoNumber`.
13. `FR-VIS-52` THE `catalog.heading` and `measure.tagline` keys SHALL be used: `catalog.heading` as the heading above the catalog cards; `measure.tagline` as the line under the `MeasureBox` heading (Drafted_Chrome_Keys, PRD tagline text proposed in the notes).

### Requirement 9: Tier C

1. `FR-VIS-90` THE molecule `CommitteeTable` SHALL show the eight Seats around an ellipse on the landing page, with member names and the heading `committee.heading` (Drafted_Chrome_Key). BELOW 960 CSS pixels it SHALL be a 4 by 2 grid. IT SHALL be decorative apart from the visible names, and SHALL show no state (all Seats `idle`-styled but filled neutral, with no badge).
2. `FR-VIS-91` WHERE OD-VIS-2 is "plus a toggle", THE organism `ThemeToggle` (client) SHALL switch `dark` on `<html>`, store the choice in `localStorage` under one key, and be read by the same inline script before first paint. Its label SHALL come from `theme.toggle_label` and its icons from `Sun` and `Moon`. IT SHALL be reachable by keyboard and expose `aria-pressed`.
3. `FR-VIS-92` THE `RunList` and `DashboardList` SHALL restyle per the notes (one card with divided rows, a status pill; name link, status outline pill, rung pips and badge). THE long request text SHALL be clamped to three lines (`line-clamp-3`) in the lists; the run page keeps the full text. THE order function and every existing list test SHALL stay as they are.
4. `FR-VIS-93` THE `MinutesList` item SHALL accept an optional `summary`. THIS spec SHALL add no field to `RunScreenView`, `getRunView` or any stage output. WHERE a later spec adds a per-stage summary, it SHALL be displayed with no change to this spec's components. OD-VIS-6 decides whether to build that field later.

### Requirement 10: Copy

1. `FR-VIS-60` EVERY new key SHALL be added to the strict schema in `src/lib/config/schemas/copy.ts` and committed as `null` in `app-config/copy-text.yaml` with a comment naming its class. No text SHALL be written before the owner approves it (gates G-A-NAMES and G-B-COPY). THE schema change SHALL keep `copy-text.test.ts` green.
2. `FR-VIS-61` THE new keys are:

| Key | Class | Tier | Used by |
| --- | --- | --- | --- |
| `committee.members.<stage>.name` (eight) | Drafted_Chrome_Key | A | `CommitteeBench`, `FloorCard`, `MinutesList`, `CommitteeTable` |
| `run_page.step_progress_template` | Drafted_Chrome_Key (template `{n}`, `{total}`) | B | `FloorCard` |
| `run_page.minutes_heading` | Drafted_Chrome_Key | B | `MinutesList` |
| `run_page.cancelled_stage_template` | Drafted_Chrome_Key (template `{stage}`) | B | cancelled outcome (OD-VIS-5) |
| `catalog.heading` | Drafted_Chrome_Key | B | `CatalogSection` |
| `measure.tagline` | Drafted_Chrome_Key | B | `MeasureBox` |
| `measure.role_desc_scientist`, `measure.role_desc_business` | Drafted_Chrome_Key | B | `RoleToggle` |
| `validity_ladder.heading` | Drafted_Chrome_Key | B | accessible name of the full gauge |
| `validity_ladder.max_rung_note` | **Owner_Wording_Key** (it states how far a run can reach) | B | `ValidityLadderFull` |
| `committee.heading` | Drafted_Chrome_Key | C | `CommitteeTable` |
| `theme.toggle_label` | Drafted_Chrome_Key | C, only if OD-VIS-2 is "plus a toggle" | `ThemeToggle` |

The draft guidance also listed `ladder.rung_label`. This spec does not need it: the compact gauge is `aria-hidden` and the full gauge keeps its visible text, so the key is dropped and not added.

3. `FR-VIS-62` THE drafted texts proposed in the notes (section 0 table) SHALL be shown to the owner as proposals, exactly as written there, and SHALL be checked by hand and by `copy-text.test.ts` against the forbidden phrases ("validated", a validation claim, "diagnosis", "you have"). The member names are labels of a role, not claims; the owner confirms each name (OD-VIS-3).
4. `FR-VIS-63` NO inline string SHALL be added to a component for a label (`user-facing-copy.md`). Components take every text by props from a server page or server function. A client component SHALL import no copy helper.

### Requirement 11: Guard rails

1. `FR-VIS-70` THIS spec SHALL change no migration, no RPC, no stage, no read-model function, no server action and no value of an existing copy key.
2. `FR-VIS-71` NO new dependency SHALL be installed. (`next/font/google`, `lucide-react`, `tw-animate-css` are present. There is no `next-themes`; the script of FR-VIS-10 replaces it.)
3. `FR-VIS-72` EVERY component of this spec SHALL satisfy `ui-components.md`: atoms and molecules take props only; a client component imports no copy helper, nothing under `src/agents/`, no service-role client; every metric number renders through `MonoNumber`; no `dangerouslySetInnerHTML` except the one constant script of FR-VIS-10, which has no interpolation (a test asserts it); no explicit `any`.
4. `FR-VIS-73` NO text in the new code SHALL claim validation or diagnosis. The seats and the ladder SHALL not suggest that a stub or simulated stage is evidence about a scale (`user-facing-copy.md`: the simulation is a technical rehearsal).
5. `FR-VIS-74` THE `/dev/components` gallery SHALL stay development-only (404 in production), unchanged.

## Owner decisions

The owner decides each row. "Confirm only" rows have a recommendation that tasks.md builds unless the owner answers otherwise. "Blocks" names the task that waits.

| Id | Decision | Options | Recommendation | Type | Blocks |
| --- | --- | --- | --- | --- | --- |
| OD-VIS-1 | Visual direction and token values | Editorial; Committee; Instrument | Committee, with the Instrument human-gate gauge and Newsreader for question text only. Accepting it also accepts: indigo moves from `oklch(0.51 0.23 277)` to `oklch(0.47 0.2 276)`, radius 0.625 to 0.875 rem, and fonts change from Geist to Hanken Grotesk, Bricolage Grotesque, Newsreader (Geist Mono stays). `docs/desain-ui.md` and `ui-components.md` need an edit by the owner. | decision | task 2.1 (token values) |
| OD-VIS-2 | Dark-mode toggle | System preference only; system plus toggle | System preference only. Toggle is Tier C. | confirm only | task 15.3 |
| OD-VIS-3 | Member names, Monograms and Seat shapes | Approve the notes' names ("The Interviewer", "The Librarian", "The Writer", "The Editor", "The Panel", "The Analyst", "The Rehearser", "The Reporter"), Monograms (`IV LB WR ED PN AN RH RP`) and the eight shapes in design.md; or give others | Approve as drafted. The names appear in the video. | decision | task 6.2, task 8.1 |
| OD-VIS-4 | Which tiers to build | A; A+B; A+B+C | A+B. C only with time left. | decision | tasks 10 to 16 |
| OD-VIS-5 | Terminal outcome placement and the "Stopped at the {stage} step." body (changes run-screen Req 9.10 wording) | Yes; no | Yes if Tier B is built, because it removes the triple "Cancelled". | decision | task 12.3 |
| OD-VIS-6 | Per-stage summary in the Minutes (needs a new stage-output field in another spec) | Not now; later spec | Not now. The Minutes show name, role, status. | confirm only | none |
| OD-VIS-7 | Font family check in a browser with network | Keep the three families; fall back to Geist | Keep; owner views the build once (gate G-FONT). | decision | task 3.3 sign-off |
| OD-VIS-8 | Draft chrome texts of Tier B and C (list in FR-VIS-61) and the owner-written `validity_ladder.max_rung_note` | Approve as drafted in the notes; edit | Approve `step_progress_template`, `minutes_heading`, `catalog.heading`, `measure.tagline`, `committee.heading`; the owner writes `max_rung_note` and decides the two role descriptions. | decision | tasks 10.2 and 15.1 |

## Out of scope

- A per-stage summary field in the run read model (OD-VIS-6).
- The report page, the review page and the print layout rules (`report-and-review`).
- Changes to `PageShell`, `ui/*` shadcn components, the pipeline, the database, config values.
- Editing `docs/desain-ui.md` or `.kiro/steering/*` (the owner does).
- A dark-mode toggle unless OD-VIS-2 says so.
