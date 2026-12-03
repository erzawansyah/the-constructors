# Design Document: visual-committee

## Overview

The Committee chamber look is built from three layers.

1. **Tokens and fonts** (Tier A). `src/app/globals.css` gets the Committee colour tokens for light and dark. `src/app/layout.tsx` loads the fonts and sets `dark` from the system preference before first paint.
2. **Seats and the Bench** (Tier A). Two pure helpers (`seatStateFor`, `SEAT_SHAPES`/`MONOGRAMS`), one atom (`MemberSeat`), two molecules (`CommitteeBench`, `FloorCard`). `RunScreen` swaps `StageList` for `CommitteeBench`, and wraps the question and the working state in `FloorCard`. `QuestionPanel` is restyled (classes only).
3. **Tier B and Tier C** components that add to those layers (`MinutesList`, `LadderGauge`, `NavLink`, `CommitteeTable`, `ThemeToggle`, restyles). Each is a separate task. Nothing in Tier A imports a Tier B or Tier C file.

No data flows change. `RunScreen` still polls through `useRunPoller`, still builds its view from `RunScreenView`, and still calls `answerAction` and `cancelAction`. The only new data is eight member-name strings, passed as one prop.

```
src/app/runs/[id]/page.tsx (server)
  runScreenLabels()            ──► labels            (unchanged)
  committeeLabels()  NEW       ──► committee.memberNames
  getRunView / toScreenView    ──► initialView       (unchanged)
        │
        ▼
RunScreen (client, organisms/)
  poller.view ──► items[ {key, memberName, roleName, statusLabel, tone, status} ]
        ├─► CommitteeBench   (molecules/)  ── MemberSeat (atoms/) ── seatStateFor, SEAT_SHAPES (lib/visual/)
        ├─► FloorCard        (molecules/)  ── MemberSeat
        │       └─ children: QuestionPanel (organisms/, restyled)   or   typing indicator
        └─ (Tier B) MinutesList, (Tier C) none on this page
```

## Files

Paths are exact. "New" files do not exist today. "Edit" files exist and are read in this design. The last column says which tier owns the change, so a tier can be cut.

| Path | Kind | Tier | Change |
| --- | --- | --- | --- |
| `src/app/globals.css` | edit | A | Token block, seat and typing CSS, print token reset. Tier B adds `.rung-hatched` and a few rules (task 11.2). Tier C none. |
| `src/app/layout.tsx` | edit | A | Fonts, `suppressHydrationWarning`, theme script. Tier C adds `ThemeToggle` (task 15.3). |
| `src/lib/visual/theme-script.ts` | new | A | Exported constant `THEME_SCRIPT`. |
| `src/lib/visual/seat-state.ts` | new | A | `SeatState`, `seatStateFor`. |
| `src/lib/visual/seat-shapes.ts` | new | A | `SEAT_SHAPES`, `MONOGRAMS`, `SEAT_SHAPE_GEOMETRY`. |
| `src/components/atoms/MemberSeat.tsx` | new | A | The seat atom. |
| `src/components/molecules/CommitteeBench.tsx` | new | A | The bench. Tier B adds the `compact` prop (task 12.4). |
| `src/components/molecules/FloorCard.tsx` | new | A | The floor card. Tier B adds the optional step-progress line (task 12.2). |
| `src/lib/run-screen/committee-labels.ts` | new | A | `committeeLabels()` (server). |
| `src/components/organisms/RunScreen.tsx` | edit | A | `committee` prop, bench, floor card. Tier B: Minutes and terminal placement. |
| `src/app/runs/[id]/page.tsx` | edit | A | Calls `committeeLabels()` and passes `committee`. |
| `src/components/organisms/QuestionPanel.tsx` | edit | A | Classes only (serif, amber rule). No logic change. |
| `src/components/atoms/RunStateChip.tsx` | edit | A | `active` tone uses `accent-mark`. |
| `src/components/atoms/StatusLabel.tsx` | edit | A | `draft` neutral. |
| `src/components/molecules/RunNotFound.tsx` | edit | A | `text-accent` becomes `text-accent-mark`. |
| `src/components/molecules/StageList.tsx` | edit | A | `border-l-accent` becomes `border-l-accent-mark` (file stays, unused by the run page). |
| `src/lib/config/schemas/copy.ts`, `app-config/copy-text.yaml` | edit | A (names), B, C | New keys, `null` first. |
| `src/app/dev/components/page.tsx`, `samples.ts` | edit | A | Seat, bench, floor samples. |
| `src/components/molecules/MinutesList.tsx` | new | B | |
| `src/components/molecules/LadderGauge.tsx` | new | B | Compact pips. |
| `src/components/molecules/ValidityLadderFull.tsx` | edit | B | Restyle, optional `maxRungNote`. |
| `src/components/molecules/CatalogCard.tsx`, `src/components/organisms/CatalogSection.tsx` | edit | B | Card restyle, heading. |
| `src/components/organisms/MeasureBox.tsx`, `src/components/molecules/RoleToggle.tsx` | edit | B | Textarea, tiles. |
| `src/components/atoms/NavLink.tsx` | new | B | Link style. Used by `src/app/page.tsx` and `src/app/dashboard/page.tsx`. |
| `src/components/molecules/TerminalPanel.tsx` | edit | B | One optional prop (`cancelledBody`). Shared with report-and-review. |
| `src/components/molecules/CommitteeTable.tsx` | new | C | |
| `src/components/organisms/ThemeToggle.tsx` | new | C | Only if OD-VIS-2 says toggle. |
| `src/components/organisms/RunList.tsx`, `DashboardList.tsx` | edit | C | Restyle, `line-clamp-3`. |

Test files are listed per task in tasks.md and in "Testing strategy".

## Tokens (`globals.css`)

The token values are the Committee block of the notes (section 2). This design does not repeat the 40 colour values; the task copies them from `docs/mockups/arah-visual/arah-visual-notes.md` ("Committee chamber", "Tokens") after the owner confirms OD-VIS-1. The structure of the change:

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

@custom-variant dark (&:is(.dark *));

/* visual-committee: tokens begin */
@theme {
  /* static, mode-independent only: radius base is below, fonts are mapped in @theme inline */
  --text-title: 1.75rem;  --text-title--line-height: 1.1;     /* member name on the floor (FloorCard) */
  --text-read: 1.0625rem; --text-read--line-height: 1.55;     /* question text (QuestionPanel) */
}
@theme inline {
  --font-sans: var(--font-hanken);
  --font-display: var(--font-bricolage);
  --font-serif: var(--font-newsreader);
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-display);
  --color-accent: var(--accent);               /* neutral hover colour (FR-VIS-03) */
  --color-accent-mark: var(--accent-mark);
  --color-on-accent: var(--on-accent);
  --color-kept: var(--kept);       --color-on-kept: var(--on-kept);
  --color-dropped: var(--dropped); --color-on-dropped: var(--on-dropped);
  --color-waiting: var(--waiting); --color-waiting-ink: var(--waiting-ink);
  --color-ink-on-waiting: var(--ink-on-waiting);
  --color-seat-done: var(--seat-done);
  --shadow-card: var(--shadow-card);
  /* ...every existing --color-* alias line stays as it is... */
}
:root { /* Committee light values + the variables listed in FR-VIS-01 */ }
.dark { /* Committee dark values */ }
/* visual-committee: tokens end */
```

Rules that the task follows:

- The old static `--color-accent`, `--color-kept`, `--color-dropped`, `--color-waiting` lines leave `@theme`. The old `--font-sans: var(--font-geist)` line is replaced.
- `--font-heading` is `var(--font-sans)` today. It is set to `var(--font-display)` so shadcn headings use Bricolage. If a test or a component shows a heading regression at 360 px (wider font), the task reports it and keeps `--font-heading: var(--font-sans)`.
- `--radius` becomes the Committee value; the derived `--radius-sm` to `--radius-4xl` lines stay.
- `--chart-*`, `--sidebar-*` and the shadcn alias variables stay (FR-VIS-05).
- `--text-title` and `--text-read` are the only new type tokens in Tier A; `--text-display` arrives with the Tier B task that uses it (13.1).
- Print: after the `.dark` block, one block

```css
@media print {
  :root.dark { /* the variables of FR-VIS-01, set to their :root values */ }
}
```

  The test compares the two lists. report-and-review appends its own `@media print { [data-print="hide"] ... }` block further down; the two blocks do not overlap.

### Motion CSS (Tier A)

```css
/* visual-committee: motion begin */
.seat-ring      { /* static ring: always visible on a working seat */ }
.typing-dots i  { /* three dots, static opacity .6 */ }
@media (prefers-reduced-motion: no-preference) {
  .seat-ring     { animation: seat-ping 1.8s ease-out infinite; }
  .typing-dots i { animation: typing-dot 1.2s infinite; }
  .typing-dots i:nth-child(2) { animation-delay: .15s; }
  .typing-dots i:nth-child(3) { animation-delay: .3s; }
  @keyframes seat-ping   { 0% { transform: scale(.8); opacity: .9; } 100% { transform: scale(1.25); opacity: 0; } }
  @keyframes typing-dot  { 0%, 60%, 100% { opacity: .3; } 30% { opacity: 1; } }
}
/* visual-committee: motion end */
```

The keyframes sit inside the `no-preference` block on purpose: a user with `reduce` never loads them, and a test asserts that no `animation:` line of this spec is outside the block (FR-VIS-08).

### Contrast pairs (tested by `contrast.test.ts`)

Every pair is tested in `:root` and in `.dark`. A tint is `color-mix(in oklab, <colour> 15%, <surface>)`, the same mix Tailwind v4 uses for `bg-<colour>/15`. The notes computed the tint at 14%; the test uses 15% because the code uses `/15`.

| Id | Foreground | Background | Min | Where it appears |
| --- | --- | --- | --- | --- |
| P1 | `foreground` | `background` | 4.5 | body text |
| P2 | `foreground` | `card` | 4.5 | card text |
| P3 | `muted-foreground` | `background` | 4.5 | muted text |
| P4 | `muted-foreground` | `card` | 4.5 | muted text on card |
| P5 | `primary-foreground` | `primary` | 4.5 | primary button |
| P6 | `accent-mark` | `card` | 4.5 | current-step text, links |
| P7 | `accent-mark` | `background` | 4.5 | links on page |
| P8 | `foreground` | `waiting` 15% over `card` | 4.5 | question text |
| P9 | `ink-on-waiting` | `waiting` | 4.5 | monogram on the asking seat |
| P10 | `foreground` | `muted` | 4.5 | chips, hover |
| P11 | `foreground` | `accent-mark` 15% over `card` | 4.5 | active chip |
| P12 | `on-accent` | `accent-mark` | 4.5 | monogram on the working seat |
| P13 | `foreground` | `seat-done` | 4.5 | monogram on the done seat |
| P14 | `dropped` | `background` | 4.5 | `text-dropped` in `FieldError` |
| P15 | `kept` | `background` | 4.5 | `text-kept` in `ShareLinkRow`, `ShareButton`, published chip |
| P16 | `accent-mark` | `card` | 3 | seat ring, focus |
| P17 | `kept` | `card` | 3 | check badge |
| P18 | `dropped` | `card` | 3 | failed outline |
| P19 | `waiting-ink` | `card` | 3 | asking outline, question rule |
| P20 | `input` | `card` | 3 | control border |
| P21 | `input` | `background` | 3 | control border |
| P22 | `on-kept` | `kept` | 3 | check on kept badge |
| P23 | `ink-on-waiting` | `waiting` | 3 | icon on amber |
| P24 | `on-dropped` | `dropped` | 4.5 | "Yes, cancel the run" label (used if a later task styles it; the pair is tested now because the token exists) |

Not counted, as in the notes: hairline borders (`--border`), the dashed idle outline, the amber fill by itself (it always has ink), the hatch pattern.

The test file holds its own oklch to sRGB code (`src/lib/visual/__tests__/oklch.ts`): oklch to oklab to linear sRGB to gamut-clipped sRGB, relative luminance per WCAG 2.x, `ratio = (L1 + 0.05) / (L2 + 0.05)`. It parses the variables with a small regex over the `:root` and `.dark` blocks; the `.dark` value `oklch(1 0 0 / 10%)` style (alpha) is not used by any pair, and the parser rejects a value it cannot read instead of guessing.

## Fonts and dark mode (`layout.tsx`)

```tsx
import { Bricolage_Grotesque, Geist_Mono, Hanken_Grotesk, Newsreader } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/visual/theme-script";

const hanken    = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-hanken", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], axes: ["opsz"], variable: "--font-bricolage", display: "swap" });
const newsreader = Newsreader({ subsets: ["latin"], axes: ["opsz"], variable: "--font-newsreader", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" }); // unchanged

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning
          className={`${hanken.variable} ${bricolage.variable} ${newsreader.variable} ${geistMono.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
```

- Family names, variable-font axes and the absence of a `weight` list are verified against the installed Next 16.4.6 font data (see requirements, "Sources and verified facts"). The task re-checks the exact export names (`Bricolage_Grotesque`, `Hanken_Grotesk`, `Newsreader`) against `next/font/google`'s type file and stops if one is missing.
- `Geist` (sans) stops loading; `Geist_Mono` stays with its current variable name, so `MonoNumber` and the `font-mono` mapping keep working.
- `THEME_SCRIPT` is a constant string, so `dangerouslySetInnerHTML` carries no user data. Its text:

```ts
export const THEME_SCRIPT =
  "(function(){var m=window.matchMedia('(prefers-color-scheme: dark)');" +
  "function a(){document.documentElement.classList.toggle('dark',m.matches)}" +
  "a();m.addEventListener('change',a)})();";
```

  Tier C (task 15.3) replaces it with a version that first reads `localStorage` (one key). A test asserts the exported constant is a string literal with no `${`, and runs it in jsdom with a stubbed `matchMedia` for both preferences and for a later change event.
- `next build` loads the three families from Google at build time and needs network. The task does not run a build. The owner checks the look once in a browser (gate G-FONT, OD-VIS-7). If the owner rejects a family, the fallback is Geist, which is a one-line revert of this file and of the three `--font-*` lines.

## Seats

### `seatStateFor` (`src/lib/visual/seat-state.ts`)

```ts
export const SEAT_STATES = ["idle","working","asking","done","answered","cancelled","failed"] as const;
export type SeatState = (typeof SEAT_STATES)[number];
export function seatStateFor(status: StageDisplayStatus): SeatState;
```

| `StageDisplayStatus` | Seat_State | Status_Text (existing copy) | Why |
| --- | --- | --- | --- |
| `not_started` | `idle` | Not started | |
| `running` | `working` | In progress | |
| `asked` | `asking` | Waiting for your answer | only while `awaiting_input` (the projection already does this) |
| `answered` | `answered` | Answered | follow-up chrome of run-screen |
| `succeeded` | `done` | Done | |
| `ended_early` | `done` | Ended the run early | the stage finished; the text says the run ended |
| `looped_back` | `idle` | Sent back for rewriting | tone is neutral; the stage that reruns is the working one |
| `abandoned` | `idle` | Paused, will resume | tone is neutral |
| `cancelled` | `cancelled` | Cancelled | |
| `failed` | `failed` | Did not finish | |

The function imports `StageDisplayStatus` as a type from `@/lib/run-screen/view` and lists the ten values in a `Record<StageDisplayStatus, SeatState>`, so a new status makes the compiler fail. Unknown runtime input throws `Error('No seat state for stage status "<value>".')`. Lookup uses `Object.hasOwn`.

### Shapes and monograms (`src/lib/visual/seat-shapes.ts`)

`import type { StageName } from "@/pipeline/registry"` (type only, so no client import-graph edge, the same rule `view.ts` follows).

| Stage_Name | Seat_Shape | Monogram | SVG (viewBox `0 0 64 64`) |
| --- | --- | --- | --- |
| `interviewer` | circle | `IV` | `<circle cx="32" cy="32" r="28"/>` |
| `literature` | leaf | `LB` | `<path d="M32 4C54 8 60 30 52 48C46 58 30 62 12 56C4 36 10 10 32 4Z"/>` |
| `item_writer` | rounded square | `WR` | `<rect x="6" y="6" width="52" height="52" rx="14"/>` |
| `language_reviewer` | diamond | `ED` | `<polygon points="32,3 61,32 32,61 3,32"/>` |
| `content_panel` | hexagon | `PN` | `<polygon points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5"/>` |
| `structural_screening` | pentagon | `AN` | `<polygon points="32,3 61,24 50,58 14,58 3,24"/>` |
| `simulation` | octagon | `RH` | `<polygon points="21,4 43,4 60,21 60,43 43,60 21,60 4,43 4,21"/>` |
| `reporter` | document | `RP` | `<path d="M14 4H40L52 16V60H14Z"/>` |

The geometry is a proposal. The owner checks the eight shapes in the gallery at gate G-A-QA (OD-VIS-3 covers the names, monograms and shapes together). `SEAT_SHAPE_GEOMETRY` holds the SVG as data (a tag name and attributes), not as a string of markup, so React builds the element and no HTML string is parsed.

Test `seat-shapes.test.ts`: every Stage_Name has a shape and a monogram; the eight shapes are pairwise different; monograms are two uppercase ASCII letters and pairwise different; the stage list in the test is typed `readonly StageName[]` and compared with `Object.keys`, so a stage added later fails the test.

### `MemberSeat` (`src/components/atoms/MemberSeat.tsx`)

```ts
export type MemberSeatProps = {
  stage: StageName;
  state: SeatState;
  size?: "sm" | "md" | "lg";   // size-8, size-11, size-16; default "md"
  className?: string;          // for a responsive override such as "size-9 min-[760px]:size-12"
};
```

Markup: `<span data-slot="member-seat" data-stage data-state aria-hidden="true" class="relative inline-grid place-items-center shrink-0 ...">` containing the `<svg viewBox="0 0 64 64" focusable="false">` with the shape and a `<text>` for the monogram (`font-display`, `text-anchor="middle"`, `dominant-baseline="central"`), and, for the four badge states, a small circle `<span>` with the lucide icon. A `working` seat also has `<span class="seat-ring">` (the ping ring).

| State | Shape fill | Outline | Monogram colour | Badge |
| --- | --- | --- | --- | --- |
| `idle` | none | `border` colour, dashed | `muted-foreground` | none |
| `working` | `accent-mark` | none | `on-accent` | none (ring instead) |
| `asking` | `waiting` | 2 px `waiting-ink` | `ink-on-waiting` | `MessageCircleQuestion` on an ink disc |
| `done` | `seat-done` | none | `foreground` | `Check` on a `kept` disc with `on-kept` icon |
| `answered` | `muted` | none | `muted-foreground` | none |
| `cancelled` | `muted` | none | `muted-foreground` | `Ban` |
| `failed` | none | 2 px `dropped` | `foreground` | `CircleX` in `dropped` |

Shape fill and outline use Tailwind classes on the SVG child (`fill-accent-mark`, `stroke-waiting-ink`), so they follow the tokens in both modes. No face, no skull, no seasonal motif. Name and role are not in the seat.

## `CommitteeBench` (`src/components/molecules/CommitteeBench.tsx`)

```ts
export type CommitteeBenchItem = {
  key: StageName;
  memberName: string;   // committee.members.<stage>.name, resolved by the server
  roleName: string;     // stage_names.<stage>
  statusLabel: string;  // run_page.attempt_status.* or run_page.answered_label
  tone: Tone;
  status: StageDisplayStatus;
};
export type CommitteeBenchProps = {
  heading: string;                 // run_page.stages_heading ("Steps")
  currentStepLabel: string;        // run_page.current_step_label
  currentStage: StageName | null;
  items: CommitteeBenchItem[];
  compact?: boolean;               // Tier B (task 12.4); ignored in Tier A
};
```

Structure:

```
<section data-slot="committee-bench" aria-label={heading}>
  <h2>{heading}</h2>
  <div class="relative">
    <div aria-hidden class="bench-line" ><div style={{ width: share% }}/></div>   // only from 760 px
    <ol class="grid grid-cols-1 gap-3 min-[760px]:grid-cols-8">
      <li aria-current={current ? "step" : undefined} data-stage data-state>
        <MemberSeat .../>
        <span>{memberName}</span> <span>{roleName}</span>
        {current ? <span>{currentStepLabel}</span> : null}
        <RunStateChip label={statusLabel} tone={tone} icon={iconFor(status)} />
      </li>
```

- `iconFor` reuses the icon map of `StageList.tsx`. To avoid a second copy, task 7.1 moves `STATUS_ICONS` and `iconFor` from `StageList.tsx` into a new `src/components/molecules/stage-status-icons.ts` and both files import it; `StageList` tests stay unchanged.
- `<ol>` has one `<li>` per item in the given order. Below 760 px each `<li>` is a row: seat left, text stack right. From 760 px each `<li>` is a column with the seat on top.
- `share` = number of items whose `seatStateFor(status)` is `done` or `answered`, divided by `items.length`, as a percentage. The number is not shown.
- No `<li>` text is hidden in Tier A. Seats are decorative. The current row is marked by `aria-current="step"` and by the visible `currentStepLabel`, as `StageList` does now.
- Overflow: every text span has `[overflow-wrap:anywhere]`; the grid children have `min-w-0`.

## `FloorCard` (`src/components/molecules/FloorCard.tsx`)

```ts
export type FloorCardProps = {
  stage: StageName;
  memberName: string;
  roleName: string;
  eyebrow: string;          // run_page.current_step_label
  state: SeatState;         // "working" or "asking"
  statusLabel: string;
  children?: ReactNode;     // QuestionPanel when asking
  stepProgress?: ReactNode; // Tier B (task 12.2): TemplateText with MonoNumber
};
```

Markup: `<section data-slot="floor-card" data-state aria-labelledby={id}>`, a header with a large `MemberSeat`, the eyebrow, the member name in an `<h2 id>` at `text-title` and `font-display`, the role name, and the status chip. When `state` is `working`, a `<span class="typing-dots" aria-hidden><i/><i/><i/></span>` follows the status chip. `children` render below the header. The card uses `bg-card`, `shadow-card`, `rounded-xl`.

Heading structure on the run page (one `h1`, `h2` per section): h1 title, `CommitteeBench` h2, `FloorCard` h2 (member name), `QuestionPanel` h2 (`run_page.question_heading`) inside it. A question card therefore has two h2 in a row. To avoid a flat, repetitive outline, `QuestionPanel` keeps its `h2` (its tests query it) and the `FloorCard` member name is rendered as a `<p>` styled like a title when `children` is present, and as the `h2` only when the card has no children (working). A test asserts exactly one heading per card.

## `QuestionPanel` restyle

Edits are class strings only, in `src/components/organisms/QuestionPanel.tsx`:

| Element | Today | After |
| --- | --- | --- |
| outer `<section>` | `rounded-lg border p-4` | `rounded-lg border-l-4 border-waiting-ink bg-waiting/15 p-4 text-foreground` |
| question `<p>` | `text-sm` | `font-serif text-read` (plus the existing wrap classes) |
| everything else | unchanged | unchanged |

State, handlers, ids, `useLayoutEffect` and the form stay as they are. Amber is never alone: the rule is `waiting-ink`, the text is `foreground` (P8, P19).

## `RunScreen` wiring

New prop and the changed JSX (everything else in the file stays):

```tsx
export type RunScreenProps = { /* existing props */ committee: CommitteeLabels };
// CommitteeLabels = { memberNames: Record<StageName, string> }  (type in committee-labels.ts, type-only import)

const items: CommitteeBenchItem[] = view.stages.map((stage) => ({
  key: stage.name,
  memberName: lookup(committee.memberNames, stage.name, "committee.memberNames"),
  roleName: lookup(labels.stageNames, stage.name, "labels.stageNames"),
  statusLabel: stage.status === "answered" ? labels.answeredLabel
             : lookup(labels.attemptStatus, stage.status, "labels.attemptStatus"),
  tone: lookup(STAGE_STATUS_TONE, stage.status, "STAGE_STATUS_TONE"),
  status: stage.status,
}));
const asking = question !== null ? items.find((i) => i.key === question.stage) : undefined;
const working = question === null && !cancelPending && !isTerminalStatus(view.status)
  && view.currentStage !== null
  ? items.find((i) => i.key === view.currentStage) : undefined;
```

JSX order (FR-VIS-32): back link, h1, request, status chip, `answer_sent`, stub notice, poll error, `CommitteeBench`, then

```tsx
{asking !== undefined && question !== null ? (
  <FloorCard stage={asking.key} memberName={asking.memberName} roleName={asking.roleName}
             eyebrow={labels.currentStepLabel} state="asking" statusLabel={asking.statusLabel}>
    <QuestionPanel key={question.id} /* unchanged props */ />
  </FloorCard>
) : working !== undefined ? (
  <FloorCard stage={working.key} memberName={working.memberName} roleName={working.roleName}
             eyebrow={labels.currentStepLabel} state="working"
             statusLabel={view.preparingNextQuestion ? labels.preparingNextQuestion : working.statusLabel} />
) : null}
```

then `BriefPanel`, `TerminalPanel`, `CancelControl`, cancel message, unchanged. The existing duplicate `currentStepLabel` text is shown once: the bench shows it on the current row, the floor card shows it as its eyebrow. This is the same label in two places, as `StageList` plus the floor concept implies; if the owner finds it repeated at gate G-A-QA, the eyebrow is dropped (one prop).

`lookup` is the existing helper in the file (throws naming the key, uses `Object.hasOwn`).

### `committeeLabels()` (`src/lib/run-screen/committee-labels.ts`)

```ts
import "server-only";
export type CommitteeLabels = { memberNames: Record<StageName, string> };
export function committeeLabels(): CommitteeLabels {
  return { memberNames: Object.fromEntries(
    STAGE_ORDER.map((s) => [s, copy(`committee.members.${s}.name` as CopyKeyPath)])) as Record<StageName, string> };
}
```

The type assertion on the template key is replaced in the task by an explicit `satisfies Record<StageName, CopyKeyPath>` table of the eight keys, so a missing key is a compile error and no cast is needed. A client file imports only the type. A `null` key makes `copy()` throw a `ConfigError` naming it; `page.tsx` calls the function inside `withConfigErrorSurfaced`, before `getRunView`, the same place `runScreenLabels()` is called.

## Tier B designs

- **`MinutesList`** (`molecules/MinutesList.tsx`): props `{ heading, items: Array<{ key, memberName, roleName, statusLabel, tone, status, summary?: string | null }> }`. Renders an `<ol>` of the items whose `status !== "not_started"`. Summary shows only for a non-empty string; it is text, not HTML.
- **`LadderGauge`** (`molecules/LadderGauge.tsx`): props `{ tier: number }`. Five pips; pips 1 to `min(tier, 3)` filled (index from 1), a gap element after pip 3, pips 4 and 5 use class `rung-hatched`. Calls `assertValidityTier(tier)`. `aria-hidden`. The ladder bound 3 is a structural constant with the comment "rungs 4 and 5 need human data (PRD section 8)".
- **`ValidityLadderFull`**: class changes only. Rungs 4 and 5 `rung-hatched`; the `human-gate` `<li>` keeps `role="separator"` and `data-slot="validity-human-gate"` and gets a solid 2 px rule instead of dashed. Optional prop `maxRungNote?: string` is rendered inside the rung-3 `<li>` after the label, so rung order and every existing attribute stay. `globals.css` gains `.rung-hatched { background-image: repeating-linear-gradient(45deg, ...) }` with colours from `--border` and `--muted`; the pattern prints.
- **`MeasureBox`/`RoleToggle`**: described in FR-VIS-45 and FR-VIS-46. `RoleToggle` keeps `RadioGroup` and `RadioGroupItem`; each tile is a `<Label htmlFor>` wrapping icon, role label and description, with the radio visually inside the tile. Descriptions arrive as `descriptions?: { scientist: string; business: string }`.
- **`NavLink`** (`atoms/NavLink.tsx`): `{ href, children }`, `next/link`, tinted pill, underline, `ArrowRight` icon `aria-hidden`.
- **Terminal outcome (FR-VIS-50)**: `RunScreen` hides the chip when `isTerminalStatus(view.status)` and `OD-VIS-5` is yes, moves `<TerminalPanel>` above the bench, passes `cancelledBody` (a `TemplateText` of `run_page.cancelled_stage_template` with `{stage}` = the role name of the slot whose status is `cancelled`) and `tabIndex={-1}` plus a ref focus after a cancel result. `TerminalPanel` gets the optional prop `cancelledBody?: ReactNode`; when it is given for `kind: "cancelled"` the body is shown under the label. No `view.ts` or `project.ts` change.

## Tier C designs

- **`CommitteeTable`**: props `{ heading, members: Array<{ key: StageName; memberName: string }> }`. Eight `MemberSeat`s (state `idle`, filled neutral class variant `seat-static`) positioned on an ellipse with CSS (`translate` from the index: fixed angles, a constant array of eight pairs of percentages typed `as const`), and a 4 by 2 grid below 960 px. The ellipse positions are layout constants, not owner values.
- **`ThemeToggle`**: client; props `{ label: string }`; `aria-pressed` reflects `dark`; stores `"light" | "dark"` in `localStorage` under the key `tc-theme`; `THEME_SCRIPT` reads that key first. Rendered by `layout.tsx` in a fixed corner container, with `label` from `copy("theme.toggle_label")`.
- **Lists**: class changes plus `line-clamp-3` on the request text cell. `RunList` ordering function untouched.

## Correctness properties

Pure functions, tested with examples. Property tests use fast-check only where a function is pure and the input space is large; this spec has one such function (`seatStateFor` is a total map over ten values, so examples cover it fully).

1. **Total map.** For each value in `STAGE_DISPLAY_STATUS_VALUES`, `seatStateFor` returns a member of `SEAT_STATES`. For any other string it throws an error naming it.
2. **Distinct seats.** The eight shapes are pairwise different; the eight monograms are pairwise different.
3. **No meaning by colour alone.** For every `CommitteeBench` item, the rendered `<li>` text contains the item's `statusLabel`.
4. **One current row.** With `currentStage` set to a key, exactly one `<li>` has `aria-current="step"`; with `null`, none.
5. **Contrast.** Every pair of the table "Contrast pairs" meets its minimum in `:root` and `.dark`.
6. **Motion safety.** Every `animation` declaration of this spec lies inside `@media (prefers-reduced-motion: no-preference)`.
7. **Print light.** In the print block every variable equals its `:root` value.

## Testing strategy

All component tests use `// @vitest-environment jsdom`, `@testing-library/react`, TEST ONLY strings, and no network. No test edits a committed file of `app-config/`. vitest runs with `npx vitest run <path>` (never watch mode).

| Test file | Covers |
| --- | --- |
| `src/lib/visual/__tests__/seat-state.test.ts` | Property 1 |
| `src/lib/visual/__tests__/seat-shapes.test.ts` | Property 2 |
| `src/lib/visual/__tests__/theme-script.test.ts` | FR-VIS-10: dark, light, later change, constant string |
| `src/lib/visual/__tests__/oklch.ts` (helper, not a test) | colour maths for the contrast test |
| `src/lib/visual/__tests__/oklch.test.ts` | the maths against known WCAG ratios (black on white 21, mid grey) |
| `src/app/__tests__/globals-css.test.ts` | FR-VIS-01 to FR-VIS-08: variables present in both modes, no `--color-accent:` in static `@theme`, `@theme inline` maps, print block, motion block, all contrast pairs P1 to P24 |
| `src/app/__tests__/layout-source.test.ts` | FR-VIS-09, FR-VIS-10: source scan for the four families, variable names, `suppressHydrationWarning`, a single `dangerouslySetInnerHTML` whose value is `THEME_SCRIPT` |
| `src/components/atoms/__tests__/member-seat.test.tsx` | FR-VIS-14 to FR-VIS-16: hidden from the tree, `data-state`, badge per state, one shape per stage, no text other than the monogram |
| `src/components/atoms/__tests__/atoms.test.tsx` (edit) | `RunStateChip` active tone uses `accent-mark`; `StatusLabel` draft has no `waiting` class |
| `src/components/molecules/__tests__/committee-bench.test.tsx` | FR-VIS-17 to FR-VIS-21, Properties 3 and 4, a `bg-waiting` class on the asked row's chip |
| `src/components/molecules/__tests__/floor-card.test.tsx` | FR-VIS-24 to FR-VIS-26, FR-VIS-28: one heading, typing indicator `aria-hidden`, no live region |
| `src/components/organisms/__tests__/question-panel.test.tsx` | unchanged; must pass without an edited assertion (FR-VIS-27) |
| `src/components/organisms/__tests__/RunScreen.test.tsx` (edit) | fixtures gain `committee`; new cases: bench replaces the list, floor card with question, floor card while running, none at terminal, `answer_sent` and cancel flows unchanged |
| `src/components/molecules/__tests__/run-screen-molecules.test.tsx` | unchanged (`StageList` still tested) |
| `src/app/runs/__tests__/run-page.test.tsx` (edit) | temp config sets the eight member keys (TEST ONLY); one case where a key is unset rejects naming it |
| `src/app/dev/components/gallery.test.tsx` (edit) | new samples carry TEST ONLY; seats in every state; ten statuses covered |

Tier B and C tests are named in their tasks. The 360 px and screen-reader checks are manual owner checks at gates; jsdom does not lay out CSS, so no test claims to verify "no horizontal scroll".

## Shared-file conflicts with report-and-review, and the order that avoids them

Execution order of the six specs (decided in the consistency pass of 3 Dec 2026): item-pool, content-panel, structural-and-rehearsal, report-and-review, catalog-respondent, visual-committee. visual-committee runs last, so report-and-review's `TerminalPanel.tsx`, `view.ts`, `project.ts`, `globals.css` print block and `run_page.succeeded_body` removal are already in place, and catalog-respondent's changes to `src/app/page.tsx`, `CatalogCard.tsx` (citation line) and the `catalog.*` keys are in place when Tier B tasks 11.3 and 15.x restyle those files. Those tasks read the files as they are and keep the citation line and the search form. The statements below about "either order" still hold if the owner changes the order.

- `globals.css`: this spec rewrites the token region and adds two marked regions. report-and-review appends one `@media print` layout block. Different regions of the file. Whoever lands second rebases and keeps both. After the rebase, the test `globals-css.test.ts` guards the token region and the report-and-review print test guards its block.
- `TerminalPanel.tsx`, `view.ts`, `project.ts`: report-and-review changes the `succeeded` variant. This spec's only touch is the optional `cancelledBody` prop in Tier B task 12.3, which is scheduled after report-and-review's task 11.3 or rebased on it. Tier A touches none of the three.
- `ValidityLadderFull.tsx`: Tier B restyle, behaviour frozen (FR-VIS-43). The report header tests (`aria-current`, order, `data-slot`) stay green.
- `copy.ts` and `copy-text.yaml`: disjoint key groups (`committee`, `theme`, new `validity_ladder` (existing group; `heading` and `max_rung_note` added), `run_page`, `catalog`, `measure` keys here; `report`, `review` there). The `run_page.succeeded_body` removal belongs to report-and-review.
- `samples.ts` and the gallery `page.tsx`: append-only.
- Tier A depends on nothing from report-and-review. The report page, once built, inherits the tokens and fonts automatically; its `data-print` rules and print layout are not affected by the token swap except through FR-VIS-06.

## Risks

- **Token swap changes the look of every page** (radius, indigo, fonts). That is the purpose of OD-VIS-1. The 360 px overflow check at gate G-A-QA covers wider fonts.
- **`next build` needs network for Google Fonts.** The task does not build. The owner builds once at gate G-FONT.
- **Copy keys are `null` until the owner approves names.** The run page fails (by design, FR-VIS-31) between task 8.1 and the gate if the order is broken. The task order prevents it: 8.1 needs 6.2.
- **Existing tests that touch moved elements.** `RunScreen.test.tsx` fixtures need the new prop; no assertion about behaviour changes in Tier A. In Tier B (task 12.3) the status-chip-at-terminal assertions change by design; the task lists them.
- **Honesty.** The seats show stage progress only. A finished simulation seat is "Done", the same as any other seat; no text or icon says validated.
