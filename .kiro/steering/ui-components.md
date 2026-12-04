---
inclusion: fileMatch
fileMatchPattern: ["src/components/**", "src/app/**"]
---

# UI Components

Rules for every component under `src/components/` and every route under `src/app/`. The approved spec is `.kiro/specs/ui-shell/` (requirements.md, design.md). The creator run screen now exists (`src/app/runs/[id]`, spec `.kiro/specs/run-screen/`) and follows this same structure; later UI specs do too.

## Atomic layers

Every component lives in exactly one layer:

- **tokens** — colours live in `:root` and `.dark` in `src/app/globals.css` and are mapped in `@theme inline`: "Committee in Color": lavender-tinted base, navy foreground, `accent-mark` indigo (`oklch(0.467 0.233 279.3)` light, `oklch(0.742 0.142 288.9)` dark), green for kept or passed, red-orange for dropped, amber for waiting on the user (amber keeps that one meaning; no member colour is yellow); radius `1.5rem` (cards 24 px, large panels 28 px, buttons pill), soft navy-tinted card shadow. Rethink Sans for UI text, Fraunces for display, headings and question text (loaded with the `opsz`, `SOFT` and `WONK` axes and no `weight` key; h1–h3 use `"SOFT" 60, "WONK" 1`, page titles the `display` utility), DM Mono for every metric number. Dark mode: a saved choice wins, otherwise the system setting and its later changes. `THEME_SCRIPT` in `layout.tsx` sets `.dark` before first paint from localStorage key `theme` (the same key as the landing site) or `prefers-color-scheme`; the `ThemeToggle` atom in the page header flips the class and saves `"dark"` or `"light"`. This replaces the earlier "system preference only" decision (owner, 4 Dec 2026).
- **atoms** — `src/components/atoms/`.
- **molecules** — `src/components/molecules/`.
- **organisms** — `src/components/organisms/`.
- **templates** — `src/components/templates/` (`PageShell`, `CenteredCard`, and `PageErrorView`, the shared client view for segment error pages, which renders inside `PageShell`). `PageShell` always renders the site header (`SiteHeader`: brand, the page's `header` content as navigation, theme toggle) and footer (`SiteFooter`: brand line, the page's `footer` content, the source link), both hidden in print. Their texts (`site.*`) are read once by the root layout through `siteChrome()` and passed down by the client `SiteChromeProvider`; `useSiteChrome()` throws when the provider is missing, so tests and gallery samples that render the frame wrap it with TEST ONLY texts (`src/components/templates/__tests__/site-chrome-fixture.tsx`).
- **pages** — the routes in `src/app/`.

shadcn/ui components stay in `src/components/ui/` exactly as the CLI generates them; atoms wrap them rather than editing them.

## Presentational atoms and molecules

Atoms and molecules receive every displayed text and value through props. They never call the copy helper, the config loader or Supabase, and they do no data fetching. Pages and server organisms read copy and data, then pass plain props down.

Final prop shapes for the validity badge:

- `TierBadge` (atom): `{ tier, before, after }`. It renders `before`, the rung number through `MonoNumber`, then `after`. It does not validate the tier or split templates.
- `ValidityBadge` (molecule): `{ tier, label, template }`. `template` is the raw, unfilled `badge.rung_template`; `label` is the resolved rung label. The molecule validates the tier (an integer 0 to 5, otherwise it throws naming the value), splits the template around `{rung}` and renders `TierBadge`.

## Raw templates, not filled text

A molecule that shows a number inside a sentence takes the raw copy template (placeholders unfilled) plus the numbers, and renders the numbers through `MonoNumber`. Examples: `ValidityBadge`, `ProgressBar` (`template`, `templateName`, `placeholders`), `CatalogCard` (count and badge templates), `DimensionFeedback`. `TemplateText` is the shared renderer with props `{ templateName, template, values }`: one node per placeholder, and it throws naming a placeholder that has no value. Do not pre-fill a template that holds a metric number on the server; the number would then render outside `MonoNumber`.

## Server by default, client only for interaction

Mark a component `"use client"` only when it uses state, event handlers or browser APIs (role toggle, Likert option selection, item navigation, the share-link copy button, auth form, the respondent flow wrapper). A client component must not import the copy helper, anything under `src/agents/`, or the service-role client (`src/lib/supabase/admin.ts` / `service-role.ts`). An import-graph test enforces this over every client module.

A client component cannot call `copy()`, so every text it shows arrives by props from a server page or server organism.

## Error boundaries

`src/lib/config/surface-config-error.ts` turns a `ConfigError` into a plain `Error` carrying the loader's own message, so the key name is visible in development and the digest matches the server log in production. Server pages wrap their config and copy reads with it.

Each route segment has its own `error.tsx` (`src/app/error.tsx`, `dashboard`, `runs/[id]`, `s/[token]`). Every one must carry `"use client"` itself, because Next.js requires the directive on the file; importing a client view is not enough. Each file only passes `{ error, reset }` to `PageErrorView` in `src/components/templates/`, which shows the error message built in code, never copy text.

Approved exceptions:

- The share URL origin in the dashboard share-link code comes from the `x-forwarded-host` / `host` and `x-forwarded-proto` request headers.
- `PageErrorView` keeps the hard-coded `aria-label="Retry"`, because `error.tsx` must be a client component and cannot read copy.

## Scale-controlled keys

Item ids, dimension names, option values, `dimension_scores`, percentiles and selections come from scale data and can be `"__proto__"`. Build any map from them with `Object.fromEntries` or `Map`, and look up with `Object.hasOwn`. Never use plain assignment, `in` or bare property access on such a map.

## Session refresh proxy

`src/proxy.ts` is the Next.js 16 proxy (the former middleware). It sits in `src/`, next to `src/app`, because Next.js reads it only beside the `app` folder. It delegates to `updateSession` in `src/lib/supabase/proxy.ts`, which refreshes the session cookies and redirects signed-out requests for `/dashboard/**` and `/runs/**` to `/sign-in?next=<path and query>`. Do not add a second `proxy.ts` or a `middleware.ts`.

## Every metric number through MonoNumber

Rung numbers, response counts, the norms target, progress counts, scores and percentages render through the one `MonoNumber` atom (DM Mono). Never format a metric number inline.

## Copy comes from copy-text.yaml, on the server

Every user-visible string comes from a copy key through the server-side `copy()` helper, except data read from the database (scale, construct, item and option text, citations) and the TEST ONLY sample props of the component gallery. Templates that hold numbers are read raw with `get("copy", key)` and passed down (see the raw-template section). Honesty-bearing wording stays `null` until the owner writes it; see `user-facing-copy.md`.

## Report and review components (report-and-review)

- Report page: `src/app/runs/[id]/report/` (server-rendered, one route, anchored sections, print view through `@media print` and `data-print="hide"`). Report organisms live in `src/components/organisms/report/`; `ReportSection`, `ReportTable`, `MetricValue`, `PrintButton` and `ItemLabelChip` are molecules. Every text arrives by props from `reportLabels()` in `src/lib/report/labels.ts`; metric numbers go through `MetricValue` and `MonoNumber`, and a `null` value shows `report.not_computed`, never 0.
- Review: the draft branch of `src/app/dashboard/scales/[id]/page.tsx` (`DraftReview.tsx`) shows the editable review page for a draft scale, using `ReviewHeader`, `ReviewItems`, `ItemEditRow`, `RenameScaleForm`, `DimensionWarning` and `PublishForm`. This draft branch supersedes ui-shell Requirement 10.5 for drafts (a draft has no `data_policy`, so it no longer throws). Published scales keep the read-only `ScaleDetail`, now with the "changed after screening" and "added" labels.
- Review actions are Server Actions in `src/app/actions/scale-review.ts`. They return machine codes; the page maps each code to copy text and passes the texts down.

## Component gallery

`/dev/components` renders the atoms, molecules and organisms with TEST ONLY sample props in development and returns the not-found response in production. Sample props live in `samples.ts` and interactive samples in `GalleryInteractive.tsx`, both beside the page.

## Mobile-friendly

Every page renders without horizontal scrolling at a viewport width of 360 CSS pixels. No Halloween styling: no seasonal colors, fonts, imagery or icons. Icons are lucide.
