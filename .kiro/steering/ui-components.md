---
inclusion: fileMatch
fileMatchPattern: ["src/components/**", "src/app/**"]
---

# UI Components

Rules for every component under `src/components/` and every route under `src/app/`. The approved spec is `.kiro/specs/ui-shell/` (requirements.md, design.md). Later UI specs (the creator run screen) follow this same structure.

## Atomic layers

Every component lives in exactly one layer:

- **tokens** — Tailwind v4 theme variables in `src/app/globals.css` (`@theme`): neutral white/grey base, indigo-600 accent, green for kept or passed, muted red for dropped, amber for waiting on the user. Geist for UI text, Geist Mono for every metric number.
- **atoms** — `src/components/atoms/`.
- **molecules** — `src/components/molecules/`.
- **organisms** — `src/components/organisms/`.
- **templates** — `src/components/templates/`.
- **pages** — the routes in `src/app/`.

shadcn/ui components stay in `src/components/ui/` exactly as the CLI generates them; atoms wrap them rather than editing them.

## Presentational atoms and molecules

Atoms and molecules receive every displayed text and value through props. They never call the copy helper, the config loader or Supabase, and they do no data fetching. Pages and server organisms read copy and data, then pass plain props down.

## Server by default, client only for interaction

Mark a component `"use client"` only when it uses state, event handlers or browser APIs (role toggle, Likert option selection, item navigation, the share-link copy button, auth form). A client component must not import the copy helper, anything under `src/agents/`, or the service-role client (`src/lib/supabase/admin.ts` / `service-role.ts`). An import-graph test enforces this over every client module.

## Every metric number through MonoNumber

Rung numbers, response counts, the norms target, progress counts, scores and percentages render through the one `MonoNumber` atom (Geist Mono). Never format a metric number inline.

## Copy comes from copy-text.yaml, on the server

Every user-visible string comes from a copy key through the server-side `copy()` helper, except data read from the database (scale, construct, item and option text, citations) and the TEST ONLY sample props of the component gallery. Honesty-bearing wording stays `null` until the owner writes it; see `user-facing-copy.md`.

## Component gallery

`/dev/components` renders the atoms, molecules and organisms with TEST ONLY sample props in development and returns the not-found response in production.

## Mobile-friendly

Every page renders without horizontal scrolling at a viewport width of 360 CSS pixels. No Halloween styling: no seasonal colors, fonts, imagery or icons. Icons are lucide.
