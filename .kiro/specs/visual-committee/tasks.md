# Implementation Plan: visual-committee

## Overview

TypeScript (Next.js 16 App Router, React 19, Tailwind v4, vitest, Testing Library, jsdom). It follows design.md as written and implements requirements.md. Neither document changes in any task. No model is called, no migration is written, no server action changes.

The plan has three tiers. A tier is a set of tasks that can be cut as a block.

| Tier | Tasks | Needs |
| --- | --- | --- |
| A (must have) | 1 to 9 | nothing from B or C |
| B (optional) | 10 to 14 | tier A done and accepted at gate 9.2 |
| C (optional) | 15 to 16 | tier A done; each of 15.2, 15.3, 15.4 is independent |
| Wrap-up | 17 | whichever tiers were built |

Cutting a tier: stop after its checkpoint (9.1, 14.1 or 16.1). The app is complete and consistent at each checkpoint. Tier A never imports a file that Tier B or C creates (tasks 10 to 15 only add files or add optional props). If the owner answers OD-VIS-4 with "A", tasks 10 to 16 are skipped and the report says so.

Order:

1. Read the neighbours; owner answers OD-VIS-1 and OD-VIS-4.
2. Tokens, accent rename, contrast test.
3. Fonts, dark-mode script, owner font check.
4. Pure seat helpers, then the `MemberSeat` atom.
5. Copy keys for member names (`null`), owner approves the names.
6. `CommitteeBench`, `FloorCard`, `QuestionPanel` restyle.
7. `RunScreen` and page wiring, gallery.
8. Tier A checkpoint and owner visual check.
9. Tier B, then Tier C, then wrap-up.

## Guardrails (they apply to every task)

- Never run `git add`, `git commit` or `git push`. Every task report ends with the list of files to commit.
- Never edit `.kiro/specs/visual-committee/requirements.md` or `design.md`, any other spec folder, anything in `notes/`, any `.env*` file, `app-config/psychometric-procedure.yaml` (the `config-guard` hook blocks it), `docs/desain-ui.md` or `.kiro/steering/*`. Never install a package. Never run `next build` or `npm run build`; the owner builds at the gates.
- Invent no colour, number, name or wording. Token values come from `docs/mockups/arah-visual/arah-visual-notes.md` ("Committee chamber", "Tokens") and nowhere else. Every new copy key is committed `null` and its text is written only after the owner approves it (tasks 6.2, 10.2, 15.1). No fallback text, no `??`, no `||`, no default parameter for a copy value. The monogram letters and the seat geometry of design.md are proposals the owner approves at gate 6.1.
- Components follow `.kiro/steering/ui-components.md`: atoms and molecules take props only; no copy helper, config loader or Supabase in a component; client components import no copy helper, nothing under `src/agents/`, no service-role client; every metric number through `MonoNumber`; lucide icons only; no seasonal styling.
- Write no word of validation or diagnosis in any string. No `dangerouslySetInnerHTML` other than the one constant of task 3.2. No explicit `any`.
- Every animation is declared inside `@media (prefers-reduced-motion: no-preference)` (FR-VIS-08).
- Tests use TEST ONLY strings, no network, and never edit a committed file of `app-config/`. Property tests, if any, follow `.kiro/steering/testing.md` (fixed documented seed, `verbose: true`; if a property finds a counterexample, report the shrunk example, never weaken it). No test asserts a contrast number copied from the notes; tests assert thresholds only (FR-VIS-07).
- If a contrast pair fails its threshold, stop that task and report the pair, the mode and the ratio. Do not change a token value to make it pass.
- A non-checkpoint task runs only its own test files with `npx vitest run <path>` plus `npm run typecheck`. Checkpoints run `npm test` and `npm run typecheck`. `npm run test:integration` is not needed by this spec.
- A task that sees a type error in a file another task of the same wave is writing reports it and does not edit that file.
- Before editing a shared file (table in requirements.md), run `git status` on it (read only) and keep every change you did not make. If report-and-review code already changed the file, edit only your region.
- Memory is limited on this host: run single test files, not the full suite, outside checkpoints.

## Wave graph

Tasks in one wave write disjoint files and may run in parallel. A wave starts when every task it depends on has finished.

| Wave | Tasks | Needs | Files owned (one owner each) |
| --- | --- | --- | --- |
| W0 | 1.1 | none | none (read only) |
| W0b | 1.2 (owner gate) | W0 | none |
| W1 | 2.1, 3.1, 4.1, 5.1 | 1.2 (2.1 needs OD-VIS-1) | `globals.css` token region (2.1); `lib/visual/theme-script.ts` (3.1); `lib/visual/seat-state.ts`, `seat-shapes.ts` (4.1); `config/schemas/copy.ts` and `copy-text.yaml` committee keys (5.1) |
| W2 | 2.2, 2.3, 3.2, 4.2 | W1 | `RunStateChip.tsx`, `StatusLabel.tsx`, `RunNotFound.tsx`, `StageList.tsx` (2.2); `__tests__/oklch.ts`, `globals-css.test.ts` (2.3); `layout.tsx` (3.2); `MemberSeat.tsx` and the motion region of `globals.css` (4.2) |
| W2b | 3.3, 6.1 (owner gates) | 3.2, 4.2, 5.1 | none |
| W3 | 6.2, 7.1, 7.2, 7.3 | 4.2, 6.1 (6.2 only) | member-name text in `copy-text.yaml` (6.2); `CommitteeBench.tsx`, `stage-status-icons.ts` (7.1); `FloorCard.tsx` (7.2); `QuestionPanel.tsx` (7.3) |
| W4 | 8.1, 8.2 | W3 | `committee-labels.ts`, `RunScreen.tsx`, `runs/[id]/page.tsx`, `RunScreen.test.tsx`, `run-page.test.tsx` (8.1); gallery files (8.2) |
| W5 | 9.1, 9.2 | W4 | none (checkpoint, owner gate) |
| W6 (Tier B) | 10.1, 11.1, 12.1, 13.3 | 9.2, OD-VIS-4 | `copy.ts` and yaml tier B keys (10.1); `LadderGauge.tsx` (11.1); `MinutesList.tsx` (12.1); `NavLink.tsx` and its two call sites (13.3) |
| W6b | 10.2 (owner gate) | 10.1 | none |
| W7 (Tier B) | 11.2, 11.3, 12.2, 12.3, 12.4, 13.1, 13.2 | W6, 10.2 | `ValidityLadderFull.tsx` and `.rung-hatched` in `globals.css` (11.2); `CatalogCard.tsx`, `CatalogSection.tsx` (11.3); `FloorCard.tsx` (12.2); `TerminalPanel.tsx`, `RunScreen.tsx` terminal part (12.3); `CommitteeBench.tsx`, `RunScreen.tsx` minutes part (12.4, after 12.3); `MeasureBox.tsx` (13.1); `RoleToggle.tsx` (13.2) |
| W8 | 14.1, 14.2 | W7 | none |
| W9 (Tier C) | 15.1, then 15.2, 15.3, 15.4 | 14.2 or 9.2 | keys (15.1); `CommitteeTable.tsx` and `src/app/page.tsx` (15.2); `ThemeToggle.tsx`, `layout.tsx`, `theme-script.ts` (15.3); `RunList.tsx`, `DashboardList.tsx` (15.4) |
| W10 | 16.1 | W9 | none |
| W11 | 17.1, 17.2 | all built tiers | none |

Shared-file owners per wave: `globals.css` is edited by 2.1 (W1), 4.2 (W2), 11.2 (W7): three different regions, one task at a time. `RunScreen.tsx` is edited by 8.1, then 12.3, then 12.4, never in parallel. `layout.tsx` by 3.2 then 15.3. `src/app/page.tsx` by 13.3 then 15.2. `FloorCard.tsx` by 7.2 then 12.2. `CommitteeBench.tsx` by 7.1 then 12.4.

Owner gates are explicit tasks: **1.2** (tiers, direction), **3.3** (fonts), **6.1** (names, monograms, shapes), **9.2** (Tier A visual check), **10.2** (Tier B texts), **14.2** (Tier B visual check), **15.1** (Tier C texts).

## Tasks

- [x] 1. Read the neighbours and confirm the decisions
  - [x] 1.1 Verify the facts this spec relies on
    - Read `.kiro/specs/run-screen/` (requirements 5, 7, 9, 16 and the Stage_List parts of design.md), `.kiro/specs/report-and-review/design.md` (the "Files" table, the print rules, the `ValidityLadderFull` and `TerminalPanel` sections) and `.kiro/specs/ui-shell/design.md` (copy helper, gallery).
    - Check each row of the requirements table "Sources and verified facts" against the repository and write the result in the task report: row confirmed or row differs and how. In particular confirm: `src/app/runs/[id]/report/` exists or not and whether report-and-review code already changed `globals.css`, `TerminalPanel.tsx`, `view.ts`, `project.ts`, `ValidityLadderFull.tsx`; the export names `Bricolage_Grotesque`, `Hanken_Grotesk`, `Newsreader`, `Geist_Mono` in `node_modules/next/dist/compiled/@next/font/dist/google/` typings; the lucide exports `MessageCircleQuestion`, `Check`, `Ban`, `CircleX`, `BookOpen`, `Briefcase`, `ArrowRight`, `Sun`, `Moon`; the test names in `RunScreen.test.tsx` that mention the status chip at a terminal status.
    - If a row differs in a way that changes a task, report `question` and do not continue.
    - _Requirements: all "Sources and verified facts" rows_
  - [x] 1.2 **Owner gate: direction and tiers**
    - Show the owner OD-VIS-1 (with the statement of what accepting it changes: indigo value, radius, three fonts, and that `docs/desain-ui.md` and `ui-components.md` become outdated), OD-VIS-4 (tiers), OD-VIS-2, OD-VIS-5 and OD-VIS-6 with the recommendation of each. Record each answer in the task report.
    - Task 2.1 does not start before OD-VIS-1 is answered. Tasks 10 to 16 do not start before OD-VIS-4 includes their tier. OD-VIS-2 and OD-VIS-5 are needed only by 15.3 and 12.3.
    - _Requirements: FR-VIS-01, FR-VIS-11, FR-VIS-50, FR-VIS-93_

- [x] 2. Tokens and accent rename (Tier A)
  - [x] 2.1 Replace the Token_Block in `src/app/globals.css`
    - Follow design.md "Tokens". Copy every Committee value from the notes verbatim (light and dark). Remove the static `--color-accent`, `--color-kept`, `--color-dropped`, `--color-waiting`; add the `@theme inline` mappings; set `--font-sans/-display/-serif/-mono`; keep `--chart-*`, `--sidebar-*` and every existing alias; add `--text-title` and `--text-read` only; add the `@media print` reset under `:root.dark`; mark the region with the `/* visual-committee: tokens begin/end */` comments.
    - Do this task in one go with 2.2: between the two, `bg-accent` has no colour. Run 2.1 and 2.2 in the same working session and run `npm run typecheck` after both.
    - _Requirements: FR-VIS-01, FR-VIS-02, FR-VIS-03, FR-VIS-05, FR-VIS-06_
  - [x] 2.2 Rename the accent and make Draft neutral
    - `src/components/atoms/RunStateChip.tsx`: `active` becomes `border-accent-mark/40 bg-accent-mark/15 text-foreground`.
    - `src/components/molecules/StageList.tsx`: `border-l-accent` becomes `border-l-accent-mark`. `src/components/molecules/RunNotFound.tsx`: `text-accent` becomes `text-accent-mark`.
    - `src/components/atoms/StatusLabel.tsx`: `draft` uses `border-border bg-muted text-muted-foreground`.
    - Grep `src/` for `accent` class uses once more after the edit (`border-accent`, `bg-accent`, `text-accent`, `ring-accent`, `fill-accent`) and report any not in design.md.
    - Tests: extend `src/components/atoms/__tests__/atoms.test.tsx` (an `active` chip carries `accent-mark` and not `bg-accent/`; a `draft` StatusLabel has no `waiting` class); `src/components/molecules/__tests__/run-screen-molecules.test.tsx` must pass unchanged (the `bg-waiting` assertion on the asked row stays true).
    - _Requirements: FR-VIS-03, FR-VIS-04_
  - [x] 2.3 Write the contrast and CSS tests
    - `src/lib/visual/__tests__/oklch.ts`: oklch to oklab to linear sRGB to gamut-clipped sRGB, `luminance`, `contrast`, `mixOklab(colour, surface, share)`. `oklch.test.ts`: black on white is 21 within 1e-9, white on white is 1, a mid-grey reference value computed by hand from the WCAG formula and written with its working in a comment.
    - `src/app/__tests__/globals-css.test.ts`: read `src/app/globals.css` with `fs`; parse the `:root` and `.dark` variable blocks (reject a value it cannot read); assert the variables of FR-VIS-01 exist in both blocks; assert `@theme` (non-inline) has no `--color-accent:`, `--color-kept:`, `--color-dropped:` or `--color-waiting:`; assert `@theme inline` maps each name of FR-VIS-02 and `--color-accent: var(--accent)`; assert the print block's variables equal `:root`; assert every contrast pair P1 to P24 of design.md in both modes at its threshold.
    - The motion assertions (every `animation:` inside the `no-preference` block) are added in task 4.2.
    - If a pair fails, stop and report it (guardrail).
    - _Requirements: FR-VIS-01, FR-VIS-02, FR-VIS-03, FR-VIS-06, FR-VIS-07_

- [x] 3. Fonts and dark mode (Tier A)
  - [x] 3.1 Create `src/lib/visual/theme-script.ts`
    - Export `THEME_SCRIPT` exactly as in design.md "Fonts and dark mode". A constant string literal; no template literal, no interpolation.
    - Tests `src/lib/visual/__tests__/theme-script.test.ts` (jsdom): with `matchMedia` stubbed to match, running the script adds `dark` to `document.documentElement`; with it not matching, `dark` is absent; firing the stub's `change` event with `matches` flipped toggles the class; the constant contains no `${`.
    - _Requirements: FR-VIS-10_
  - [x] 3.2 Update `src/app/layout.tsx`
    - Load the four families as in design.md, drop `Geist`, keep `Geist_Mono` and its variable, set `suppressHydrationWarning`, render `THEME_SCRIPT` in `<head>` with `dangerouslySetInnerHTML` (the only use in the repository), keep `metadata` and `<body className="font-sans antialiased">`.
    - Tests `src/app/__tests__/layout-source.test.ts` (node, `fs` read of `layout.tsx`): the four families are imported from `next/font/google`; the four variable names appear; `suppressHydrationWarning` appears; exactly one `dangerouslySetInnerHTML` and its value is `THEME_SCRIPT`; `Geist(` (sans) is not called.
    - Do not render `RootLayout` in a test (`next/font` needs the Next compiler).
    - _Requirements: FR-VIS-09, FR-VIS-10, FR-VIS-72_
  - [x] 3.3 **Owner gate: look at the fonts** (answered by the owner: keep the three families; checked on `/` and `/dev/components`, not on a real run page)
    - Ask the owner to run the app (`npm run dev`, network on) and open `/` and a run page in light and dark, at about 1280 and 360 px. Record: keep the three families (OD-VIS-7 yes) or fall back to Geist (revert 3.2's font lines and the three `--font-*` lines of 2.1; the tests of 2.3 and 3.2 are updated in the same revert).
    - This gate does not block 4 to 8. If the owner answers late, a revert costs one file edit.
    - _Requirements: FR-VIS-09_

- [x] 4. Seat helpers and the seat atom (Tier A)
  - [x] 4.1 Create `src/lib/visual/seat-state.ts` and `seat-shapes.ts`
    - Exactly as in design.md "Seats": `SEAT_STATES`, `SeatState`, `seatStateFor` (a `Record<StageDisplayStatus, SeatState>`, `Object.hasOwn`, throws naming the value), `SEAT_SHAPES`, `MONOGRAMS`, `SEAT_SHAPE_GEOMETRY` (tag name and attributes as data). `import type` only from `@/lib/run-screen/view` and `@/pipeline/registry`.
    - Tests `seat-state.test.ts` (all ten statuses with the expected state from the design table; an unknown string and `"__proto__"` throw an error that names it) and `seat-shapes.test.ts` (Property 2; every stage has geometry; stage list typed `readonly StageName[]`).
    - _Requirements: FR-VIS-12, FR-VIS-13_
  - [x] 4.2 Create `src/components/atoms/MemberSeat.tsx` and the motion CSS
    - As in design.md "`MemberSeat`": `data-slot="member-seat"`, `data-stage`, `data-state`, `aria-hidden="true"`, `focusable="false"` on the svg, badges per state, the `.seat-ring` span on `working`. Add the motion region to `globals.css` (design.md "Motion CSS") with the `/* visual-committee: motion begin/end */` comments.
    - Tests `src/components/atoms/__tests__/member-seat.test.tsx` (jsdom): root has `aria-hidden="true"`; each of the seven states sets `data-state` and shows its badge (or none) by `data-slot` of the badge; a `working` seat has `.seat-ring`; the only text in the seat is the monogram; no element has a `title`.
    - Extend `globals-css.test.ts`: every `animation` declaration and every `@keyframes` of the motion region sits inside `@media (prefers-reduced-motion: no-preference)`, and the base `.seat-ring` and `.typing-dots i` rules have none.
    - _Requirements: FR-VIS-08, FR-VIS-14, FR-VIS-15, FR-VIS-16_

- [x] 5. Copy keys for member names (Tier A)
  - [x] 5.1 Add `committee.members.<stage>.name` to the copy schema, committed `null`
    - `src/lib/config/schemas/copy.ts`: a `committee` strict object with `members` holding eight strict objects `{ name: openText() }`, in Stage_Order. `app-config/copy-text.yaml`: the eight keys `null` with a comment "Drafted_Chrome_Key, awaiting owner approval (visual-committee OD-VIS-3)". Update `app-config/README.md` with the key group.
    - Update any config or copy test that enumerates keys; `copy-text.test.ts` must pass (null values are skipped).
    - After this task the committed yaml has `null` names. Task 8.1 (the first reader) waits for 6.2.
    - _Requirements: FR-VIS-30, FR-VIS-60, FR-VIS-61_

- [x] 6. Owner gate: member names
  - [x] 6.1 **Owner gate: names, monograms, shapes**
    - Show the owner OD-VIS-3 as one table: for each of the eight stages, the proposed name, monogram, shape name and the SVG from design.md, with the `stage_names` role text beside it. The names are the notes' draft names. Check them by hand against the forbidden phrases (none contains "valid", "diagnos" or "you have"). Record the approved names, or the owner's replacements, and any change of monogram or shape.
    - _Requirements: FR-VIS-13, FR-VIS-30, FR-VIS-62_
  - [x] 6.2 Write the approved names
    - `app-config/copy-text.yaml`: set the eight `committee.members.<stage>.name` values to the approved text and change only these keys; say which keys changed. If the owner changed a monogram or a shape, edit `seat-shapes.ts` and its test in the same task.
    - Run `npx vitest run src/lib/config/__tests__/copy-text.test.ts src/lib/visual`.
    - _Requirements: FR-VIS-30, FR-VIS-62_

- [x] 7. Bench, floor card, question panel (Tier A)
  - [x] 7.1 Create `CommitteeBench`
    - Move `STATUS_ICONS` and `iconFor` from `src/components/molecules/StageList.tsx` into `src/components/molecules/stage-status-icons.ts`; `StageList.tsx` imports them; its behaviour and tests do not change.
    - `src/components/molecules/CommitteeBench.tsx` as in design.md: props, `<section data-slot="committee-bench" aria-label>`, `<h2>`, `<ol>`, rows with `MemberSeat` (`seatStateFor(status)`), member name, role name, `currentStepLabel` on the current row, `RunStateChip`, `aria-current="step"`, the `aria-hidden` progress line from 760 px, vertical rows below 760 px, `min-w-0` and `[overflow-wrap:anywhere]`. Ignore `compact` (Tier B adds it).
    - Tests `src/components/molecules/__tests__/committee-bench.test.tsx` (jsdom, TEST ONLY): items render in order; only the current row has `aria-current="step"` and none when `currentStage` is `null`; every row's text contains its `statusLabel`; the asked row's chip has the class `bg-waiting` and the answered row does not; each seat is inside an `aria-hidden` element; the progress line is `aria-hidden`; a row with `"__proto__"` as `memberName` renders as text.
    - _Requirements: FR-VIS-17, FR-VIS-18, FR-VIS-19, FR-VIS-20, FR-VIS-21, FR-VIS-22, FR-VIS-23_
  - [x] 7.2 Create `FloorCard`
    - `src/components/molecules/FloorCard.tsx` as in design.md. One heading per card: `<h2>` for the member name without children, a title-styled `<p>` with children. Typing indicator `aria-hidden`, only for `working`. No live region. Ignore `stepProgress` for now (Tier B adds it).
    - Tests `floor-card.test.tsx`: a working card has one `h2` (the member name), the status text, a `.typing-dots` element that is `aria-hidden`, no `role="status"` and no `aria-live`; an asking card with a child has exactly one heading in the card plus the child's own heading, renders the child, and has no `.typing-dots`; the eyebrow shows.
    - _Requirements: FR-VIS-24, FR-VIS-26, FR-VIS-28_
  - [x] 7.3 Restyle `QuestionPanel`
    - `src/components/organisms/QuestionPanel.tsx`: only the two class strings of design.md "`QuestionPanel` restyle". No logic, id, prop or markup change.
    - Tests: `question-panel.test.tsx` and `CancelControl.test.tsx` pass without a changed assertion. Add one test in `question-panel.test.tsx`: the question `<p>` has the class `font-serif` and is a text node child (HTML-like text `<b>TEST ONLY</b>` renders as literal text).
    - _Requirements: FR-VIS-25, FR-VIS-27, FR-VIS-29_

- [x] 8. Wiring and gallery (Tier A)
  - [x] 8.1 Wire `RunScreen` and the run page (needs 6.2)
    - `src/lib/run-screen/committee-labels.ts` as in design.md (a `satisfies Record<StageName, CopyKeyPath>` table of the eight keys; `import "server-only"`).
    - `src/components/organisms/RunScreen.tsx`: new prop `committee: CommitteeLabels` (type-only import), `items` of `CommitteeBenchItem`, `CommitteeBench` in place of `StageList`, the asking and working `FloorCard`s, in the order of FR-VIS-32. Nothing else in the file changes; run `git diff` on it (read only) and check that the poller, cancel and answer code are untouched.
    - `src/app/runs/[id]/page.tsx`: `const committee = committeeLabels();` next to `runScreenLabels()`; pass `committee`.
    - Tests: `src/components/organisms/__tests__/RunScreen.test.tsx`: add `committee` to every fixture (TEST ONLY names); no existing behaviour assertion changes. New cases: the bench shows the member names and the old `StageList` markup (`data-slot="stage-list"`) is absent; with `awaiting_input` and an open question the question is inside a `data-slot="floor-card"` with `data-state="asking"` of the question's stage; with `running` and a `currentStage` a working floor card shows; with `preparingNextQuestion` its status text is the preparing label; at `succeeded`, `failed` and `cancelled` no floor card; during a cancel in flight no floor card and no question; `answer_sent` and the cancel message behave as before. `src/app/runs/__tests__/run-page.test.tsx`: `setConfig` writes the eight member names (TEST ONLY) into the temp copy; one new case: with one `committee.members.<stage>.name` null the render rejects naming that key.
    - Run `npx vitest run` on the two files plus `npm run typecheck`.
    - _Requirements: FR-VIS-30, FR-VIS-31, FR-VIS-32, FR-VIS-33, FR-VIS-26_
  - [x] 8.2 Gallery samples
    - `src/app/dev/components/samples.ts`: `memberSeatSamples` (every `SeatState` for two stages), `committeeBench` (all ten statuses, TEST ONLY names), `floorCards` (working, asking with a child text). `page.tsx`: render them, each seat sample inside a `<div>` and a second copy inside `<div className="dark">` with the `bg-background` class. Append-only edits.
    - Tests: extend `gallery.test.tsx` only by new cases (every new sample string carries "TEST ONLY"; the bench sample covers all ten statuses; seat samples cover all seven states); existing cases pass.
    - _Requirements: FR-VIS-34, FR-VIS-74_

- [x] 9. Tier A checkpoint and owner check
  - [x] 9.1 Checkpoint (full `npm test` ran once: 8 failures; the one in visual files was fixed and re-run per file; the others belong to content-panel and literature)
    - `npm test`, `npm run typecheck`. Report the counts. Fix only failures this spec caused; report others.
    - Report the files to commit and a list of every test file that was edited and why.
    - _Requirements: FR-VIS-70 to FR-VIS-74_
  - [x] 9.2 **Owner gate: Tier A visual check** (approved by the owner on `/dev/components`, light and dark, 1280 and 360 px. NOT VERIFIED: the real run page (needs Supabase and a run) and a real screen reader.)
    - Ask the owner to open `/dev/components` and a run page (`npm run dev`) and check, in light and dark: the eight seats and their states; the bench at 1280 px and at 360 px (no horizontal scroll, all text readable); the floor card in the asking and working states; the amber question card; motion with and without the OS reduced-motion setting; keyboard focus order through the answer form; a screen-reader pass of the bench if available. Record pass or the list of problems.
    - Problems become fix tasks inside Tier A. Tier A is done when this gate passes.
    - _Requirements: FR-VIS-08, FR-VIS-20, FR-VIS-22_

---

Tier B starts here. Skip tasks 10 to 14 if OD-VIS-4 is "A".

- [x] 10. Tier B copy keys
  - [x] 10.1 Add the Tier B keys, committed `null`
    - Schema and yaml, per the table in requirements FR-VIS-61: `run_page.step_progress_template` (placeholders `{n}`, `{total}`), `run_page.minutes_heading`, `run_page.cancelled_stage_template` (`{stage}`), `catalog.heading`, `measure.tagline`, `measure.role_desc_scientist`, `measure.role_desc_business`, `validity_ladder.heading`, `validity_ladder.max_rung_note` (Owner_Wording_Key). Only the keys of the tasks the owner keeps (skip `cancelled_stage_template` if OD-VIS-5 is no). Update `app-config/README.md`.
    - Update the key-enumerating tests; `copy-text.test.ts` stays green.
    - _Requirements: FR-VIS-60, FR-VIS-61_
  - [x] 10.2 **Owner gate: Tier B texts (OD-VIS-8)**
    - Show the notes' drafts for each key (section 0 table) and ask the owner to approve or edit. `validity_ladder.max_rung_note` is written by the owner. Then write the approved texts into `copy-text.yaml` (change only these keys, say which) and run `copy-text.test.ts`.
    - A key the owner leaves open stays `null`; the task that reads it (11.2 for `max_rung_note`, 12.3 for `cancelled_stage_template`, and so on) is skipped and listed in the report, so no page fails.
    - _Requirements: FR-VIS-60, FR-VIS-62_

- [x] 11. Ladder and catalog (Tier B)
  - [x] 11.1 Create `LadderGauge` (compact)
    - `src/components/molecules/LadderGauge.tsx` as in design.md. Test `ladder-gauge.test.tsx`: tiers 0 to 5 mark pips 1 to `min(tier,3)` as filled; pips 4 and 5 always carry the hatched class; the root is `aria-hidden`; a tier of 6, -1 or 2.5 throws an error naming the value (via `assertValidityTier`).
    - _Requirements: FR-VIS-42_
  - [x] 11.2 Restyle `ValidityLadderFull`
    - Class changes and the optional `maxRungNote` prop only (design.md). Add `.rung-hatched` to `globals.css` in a `/* visual-committee: ladder */` region. Skip the `maxRungNote` use if `validity_ladder.max_rung_note` is still `null`.
    - Tests: the existing `ValidityLadderFull` tests in `molecules.test.tsx` and the ladder tests of report-and-review (if present) pass without a changed assertion; new cases: rungs 4 and 5 carry `rung-hatched`, rung order and the separator position are unchanged, `maxRungNote` appears inside the rung-3 item and nowhere else when given, absent when not.
    - _Requirements: FR-VIS-43, FR-VIS-44_
  - [x] 11.3 Restyle `CatalogCard` and `CatalogSection`
    - `CatalogCard.tsx`: rounded card, `LadderGauge` for app-built scales, existing `ValidityBadge` and count line unchanged in text; keep the raw template and `MonoNumber` flow. `CatalogSection.tsx`: heading from a new `heading` prop (`catalog.heading`); `src/app/page.tsx` passes it (read through `copy()`).
    - Tests: existing `molecules.test.tsx` and `result-dashboard.test.tsx` cases pass; new: an app-built card contains a `LadderGauge`, an external card does not; the heading renders.
    - _Requirements: FR-VIS-42, FR-VIS-49, FR-VIS-52_

- [x] 12. Minutes and the run page (Tier B)
  - [x] 12.1 Create `MinutesList`
    - `src/components/molecules/MinutesList.tsx` as in design.md. Test `minutes-list.test.tsx`: `not_started` items are absent; order kept; a summary shows only when non-empty; a summary `<b>TEST ONLY</b>` renders as text; each entry shows member name, role and status text.
    - _Requirements: FR-VIS-40, FR-VIS-41, FR-VIS-93_
  - [x] 12.2 Step progress in `FloorCard`
    - Optional `stepProgress` prop rendered in the eyebrow row. `RunScreen` is not touched here; 12.4 passes it. The `RunScreen` page code reads the raw template with `get("copy", "run_page.step_progress_template")` (task 12.4) and builds a `TemplateText` with two `MonoNumber`s.
    - Test: `stepProgress` renders in the card and absent when omitted.
    - _Requirements: FR-VIS-51_
  - [x] 12.3 Terminal outcome placement (only if OD-VIS-5 is yes; needs `cancelled_stage_template` approved; start after report-and-review task 11.3 has landed or rebase on it)
    - `src/components/molecules/TerminalPanel.tsx`: optional `cancelledBody?: ReactNode`, shown under the label for `kind: "cancelled"`; other branches untouched.
    - `src/components/organisms/RunScreen.tsx`: at a terminal status hide the header chip, render `TerminalPanel` right after the request text with `tabIndex={-1}` and focus it after a cancel result; pass `cancelledBody` (a `TemplateText` of the raw template with `{stage}` = the role name of the slot whose status is `cancelled`; nothing when no slot is cancelled). The raw template arrives as a new prop `committee.cancelledStageTemplate` (extend `CommitteeLabels` and `committeeLabels()`; read with `get("copy", ...)`).
    - Tests: list in the report every existing test that asserted the chip at a terminal status or the old order, and the reason it changes. `TerminalPanel` tests: cancelled shows the label once and the body; other kinds unchanged. `RunScreen.test.tsx`: at `cancelled` the chip is absent, the terminal panel comes before the bench, the label "cancelled" text appears once in the panel and the stage slot still shows its own "Cancelled".
    - Run-screen Req 9.10 wording changes: write the new wording in the report for the owner to record; this task edits no spec file.
    - _Requirements: FR-VIS-50_
  - [x] 12.4 Compact bench and Minutes on the run page (after 12.3)
    - `CommitteeBench`: the `compact` prop (below 760 px: seats in one row, name, role, status visually hidden with `sr-only`, still in the tree). `RunScreen`: render `MinutesList` beside the floor card (side by side from 960 px), pass `compact` to the bench, build `stepProgress`; the Minutes heading arrives as `committee.minutesHeading` (extend the labels). Skip `stepProgress` if its key is `null`.
    - Tests: bench with `compact` keeps every text in the DOM (`sr-only` class) and the seats; `RunScreen` renders the Minutes with the started members only.
    - _Requirements: FR-VIS-40, FR-VIS-41, FR-VIS-47, FR-VIS-51_

- [x] 13. Inputs and links (Tier B)
  - [x] 13.1 `MeasureBox` textarea
    - `src/components/organisms/MeasureBox.tsx`: replace the `Input` with a `<textarea rows={4}>` with `field-sizing-content`, a max height and `resize-y`, same id, label, `aria-*` and value handling; add `measure.tagline` under the heading through a new optional prop `tagline`; add the `--text-display` token to `globals.css` for the heading only if the task uses it (otherwise skip). `shortcut:` comment from FR-VIS-45.
    - Tests: `measure-box.test.tsx` passes with `fireEvent.change` on the textbox; new: Enter does not submit (a form `submit` event is not fired by `keyDown` Enter in the textarea); two lines of text are kept.
    - _Requirements: FR-VIS-45, FR-VIS-52_
  - [x] 13.2 `RoleToggle` tiles
    - `src/components/molecules/RoleToggle.tsx`: tiles with `BookOpen` and `Briefcase` (`aria-hidden`), the label and an optional description; radio semantics kept; `MeasureBox` passes `descriptions` read by `src/app/page.tsx`.
    - Tests: existing role-toggle tests pass; new: the descriptions show when given; selecting a tile calls `onChange` with the role; arrow keys move the choice (Radix behaviour, one example).
    - _Requirements: FR-VIS-46_
  - [x] 13.3 `NavLink` and the two call sites
    - `src/components/atoms/NavLink.tsx`; use it in `src/app/page.tsx` (header link "Your runs") and `src/app/dashboard/page.tsx` ("Start a new run"); "Back to dashboard" in `RunNotFound.tsx` and `RunScreen.tsx` use the same link classes; `SignOutButton` gets the outline-button classes (no arrow). Copy unchanged.
    - Tests: `landing-nav.test.tsx` and `SignOutButton.test.tsx` pass; new atom test: renders a link with the text, `href`, an `aria-hidden` arrow.
    - _Requirements: FR-VIS-48_

- [x] 14. Tier B checkpoint and owner check
  - [x] 14.1 Checkpoint (12.3 and 12.4 not built yet: waiting for the owner, overlap with report-and-review 9.5)
    - `npm test`, `npm run typecheck`. Report counts, the files to commit, and the list of edited existing tests with reasons.
  - [x] 14.2 **Owner gate: Tier B visual check** (passed by the owner: gallery `/dev/components`, light and dark, 1280, 960, 959 and 360 px; see `notes/handover/visual-wrap-up.md`)
    - Landing at 1280 and 360 px (textarea, role tiles, nav links, catalog cards with the gauge), a run page with the Minutes, a cancelled run, the report page if report-and-review has landed (ladder with the hatched rungs; print preview in dark mode shows light colours), light and dark. Record pass or problems.
    - _Requirements: FR-VIS-42 to FR-VIS-52, FR-VIS-06_

---

Tier C starts here. Skip tasks 15 and 16 if OD-VIS-4 is "A" or "A+B". Tasks 15.2, 15.3 and 15.4 are independent and can be cut one by one.

- [ ] 15. Tier C (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
  - [ ] 15.1 Tier C copy keys and owner gate (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - Add `committee.heading` (and `theme.toggle_label` only if OD-VIS-2 is "plus a toggle") to the schema and yaml as `null`; show the notes' drafts; write the approved text; run `copy-text.test.ts`.
    - _Requirements: FR-VIS-60, FR-VIS-61, FR-VIS-62_
  - [ ] 15.2 `CommitteeTable` on the landing page (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - `src/components/molecules/CommitteeTable.tsx` as in design.md; `src/app/page.tsx` renders it between `MeasureBox` and `CatalogSection` (member names through `committeeLabels()` and the heading through `copy("committee.heading")`). Test: eight seats with names; the heading; every seat is decorative (`aria-hidden`); the `landing-nav` test still passes.
    - _Requirements: FR-VIS-90_
  - [ ] 15.3 `ThemeToggle` (only if OD-VIS-2 is "plus a toggle") (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - `src/components/organisms/ThemeToggle.tsx` (client, `{ label }`), a new `THEME_SCRIPT` that reads `localStorage` key `tc-theme` first, the toggle rendered by `layout.tsx`. Tests: clicking toggles `dark` on `<html>` and writes the key; `aria-pressed` follows; the script uses the stored value over the system preference; update `theme-script.test.ts` and `layout-source.test.ts` for the new constant.
    - _Requirements: FR-VIS-11, FR-VIS-91_
  - [ ] 15.4 Restyle `RunList` and `DashboardList` (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - Class changes and `line-clamp-3` on the request text. Tests: `RunList.test.tsx` and `result-dashboard.test.tsx` (dashboard list cases) pass; new: the request text cell has `line-clamp-3`; the run page still shows the full text.
    - _Requirements: FR-VIS-92_

- [ ] 16. Tier C checkpoint (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
  - [ ] 16.1 Checkpoint (skipped by owner, 4 Dec 2026: cut for the hackathon deadline)
    - `npm test`, `npm run typecheck`. Report counts and files to commit.

- [x] 17. Wrap-up
  - [x] 17.1 List the documents that are now outdated (do not edit them) (list with file and line in `notes/handover/visual-wrap-up.md`; `docs/desain-ui.md` is not in this repo)
    - Write in the report, with file and line: `docs/desain-ui.md` lines on the accent colour ("indigo-600"), the font ("Geist") and any layout text of the run screen; `.kiro/steering/ui-components.md` ("indigo-600 accent", "Geist for UI text", the `tokens` bullet); `.kiro/specs/run-screen/requirements.md` Requirement 9.10 if OD-VIS-5 was yes. The owner decides the edits.
  - [x] 17.2 Final checkpoint (passed 4 Dec 2026, see `notes/handover/visual-wrap-up.md`)
    - `npm test`, `npm run typecheck`. Confirm by grep that `StageList` is not imported by `RunScreen`, that `--color-accent:` is not in the static `@theme`, that exactly one `dangerouslySetInnerHTML` exists in `src/`, and that no file under `app-config/` other than `copy-text.yaml` and `README.md` changed.
    - Report: tiers built, tests added and edited, the owner-gate answers, every copy key written and its text, and what was not verified (real browser look of the fonts and shapes unless gates 3.3 and 9.2 passed; screen-reader output; non-Chromium textarea sizing).
## Notes
- Tasks 15 and 16 (Tier C) were skipped by the owner on 4 Dec 2026: cut for the hackathon deadline. Their boxes stay unticked.
- Owner gates: 1.2 (direction and tiers), 3.3 (fonts), 6.1 (names, monograms, shapes), 9.2 (Tier A visual check), 10.2 (Tier B texts), 14.2 (Tier B visual check) and 15.1 (Tier C texts). Checkpoints: 9.1, 14.1, 16.1 and 17.2.
- Tier B (tasks 10 to 14) and Tier C (tasks 15 and 16) are optional. If OD-VIS-4 is "A", skip tasks 10.1 to 16.1 (waves 12 to 21); if "A+B", skip tasks 15.1 to 16.1 (waves 19 to 21). Tasks 17.1 and 17.2 always run. Task 12.3 runs only if OD-VIS-5 is yes, and 15.3 only if OD-VIS-2 is "plus a toggle". A skipped task keeps its place in the graph.
- Tasks 2.1 and 2.2 split the accent rename across two waves; run them in the same session and run `npm run typecheck` after both, because `bg-accent` has no colour between them.
- Task 8.1 reads the member names, so it waits for 6.2. A Tier B key left `null` at 10.2 means the task that reads it is skipped and listed in the report.
- Shared files (`globals.css`, `RunScreen.tsx`, `layout.tsx`, `src/app/page.tsx`, `FloorCard.tsx`, `CommitteeBench.tsx`, `MeasureBox.tsx`) are never written by two tasks in one wave. Task 17.1 lists outdated documents and edits none.
## Task Dependency Graph
```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "3.1", "4.1", "5.1"] },
    { "id": 3, "tasks": ["2.2", "2.3", "3.2"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["3.3"] },
    { "id": 6, "tasks": ["6.1"] },
    { "id": 7, "tasks": ["6.2"] },
    { "id": 8, "tasks": ["7.1", "7.2", "7.3"] },
    { "id": 9, "tasks": ["8.1", "8.2"] },
    { "id": 10, "tasks": ["9.1"] },
    { "id": 11, "tasks": ["9.2"] },
    { "id": 12, "tasks": ["10.1", "11.1", "12.1", "13.3"] },
    { "id": 13, "tasks": ["10.2"] },
    { "id": 14, "tasks": ["11.2", "11.3", "12.2", "12.3"] },
    { "id": 15, "tasks": ["13.1"] },
    { "id": 16, "tasks": ["12.4", "13.2"] },
    { "id": 17, "tasks": ["14.1"] },
    { "id": 18, "tasks": ["14.2"] },
    { "id": 19, "tasks": ["15.1"] },
    { "id": 20, "tasks": ["15.2", "15.3", "15.4"] },
    { "id": 21, "tasks": ["16.1"] },
    { "id": 22, "tasks": ["17.1"] },
    { "id": 23, "tasks": ["17.2"] }
  ]
}
```
