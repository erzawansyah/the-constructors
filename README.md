# The Constructors

An AI psychometric committee. You describe what you want to measure in one sentence. Eight AI agents then take the
seats of a scale-development team: they interview you, search the literature, write and screen items, rehearse the
analysis, and hand you a draft scale with a report of every decision.

**Live app:** https://app.constructors.site · **Docs:** https://constructors.site/docs/ · **License:** MIT

![The start screen: a text box asking what you want to measure, a choice between Scientist and Business, and a Generate button](landing/public/docs/f01-landing.png)

> Every scale from the committee is a screening draft, not a validated or diagnostic instrument. The judges are
> language models, not human experts, and the last check runs on simulated respondents, which makes it a technical
> rehearsal, not validation.

## Contents

- [The committee](#the-committee)
- [What a run produces](#what-a-run-produces)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Tests](#tests)
- [Deployment](#deployment)
- [Project layout](#project-layout)
- [How this was built with Kiro](#how-this-was-built-with-kiro)
- [Limitations](#limitations)

## The committee

Each member is one pipeline stage with its own prompt, model and checks. The order is fixed. The Panel can send items
back to the Writer for rewriting.

| Member | Stage | What it does |
| --- | --- | --- |
| The Interviewer | Interview | Asks what you want to measure, who will answer and what it is for, then writes a brief. Clinical topics are redirected (Business) or flagged (Scientist). |
| The Librarian | Literature research | Searches OpenAlex, Crossref and Semantic Scholar, grounds the construct in published work, and tells you first if an existing scale already fits. |
| The Writer | Item writing | Writes a pool of short, single-idea items for each part of the construct. |
| The Editor | Language review | Checks every item against closed-choice flags, one decision per flag: double-barreled, jargon, negations, unclear reference and others. |
| The Panel | LLM content screening | Judges from three model vendors rate each item's relevance. Items are kept or dropped by I-CVI and a chance-adjusted kappa (k\*). |
| The Analyst | Structural semantic screening | Embeds the items and runs EGA in R: UVA removes redundant items, bootEGA removes unstable ones, and NMI compares the result with the intended structure. |
| The Rehearser | Technical rehearsal | Generates simulated respondents and fits a CFA to check that the analysis path runs. A smoke test, not validation. |
| The Reporter | Report | Assembles the draft scale and a report with every result, dropped item, decision, model and settings version. |

When a choice belongs to you (the meaning of a term, a dimension that ran out of items, an existing scale that may
already fit), the run pauses and asks. The Scientist role gets more questions in theoretical terms; the Business role
gets fewer, in job language.

After the run you can edit items, publish the scale, and share a link. Respondents take it one item per screen and see
their own scores when the creator allows it.

### The validity ladder

| Rung | Label | Reached by |
| --- | --- | --- |
| 1 | Passed LLM content screening | a run |
| 2 | Passed structural semantic screening | a run |
| 3 | Passed technical rehearsal (smoke test) | a run |
| 4 | Human data | real respondents only |
| 5 | Norms | real respondents only |

A finished run stops at rung 3. Simulated data never moves a scale past it.

## What a run produces

A full test run on 4 Dec 2026, in the Business role, asked for a scale of remote-work self-management habits with three
dimensions. It took about 33 minutes and about US$1.59 in model calls. That run's numbers:

- The Librarian asked two questions (what "habit" means here, and whether to keep the time frame).
- The Panel kept 41 of 43 items after one rewrite round.
- EGA raised NMI against the intended structure from 0.62 to 0.75 and selected 15 items, 5 per dimension.
- The rehearsal ran 150 simulated respondents, and the CFA converged.

The report lists each dropped item with the stage, the reason, the metric value and the threshold it was held to.

## Architecture

```mermaid
flowchart LR
  B[Browser] --> C[Caddy]
  C --> L[Landing and docs<br/>static HTML]
  C --> A[Next.js app]
  A <--> S[(Supabase<br/>Postgres, Auth, RLS)]
  W[Worker<br/>Node + Strands Agents] <--> S
  W --> M[Model APIs<br/>Anthropic, Google, OpenAI]
  W --> P[Literature APIs<br/>OpenAlex, Crossref,<br/>Semantic Scholar]
  W --> R[R service<br/>plumber, EGAnet, lavaan]
```

- **Next.js app** (`src/app`): the request form, run page, report, review and publish, the catalog and the respondent
  flow. Model calls happen in the worker, not in the web app.
- **Worker** (`src/pipeline/worker.ts`): claims queued runs from Postgres and executes the stages in order. A run takes
  tens of minutes and waits on you between stages, so it runs outside the web request cycle. Its progress is stored in
  the database, so a restarted worker resumes the run.
- **R service** (`r-service/`): EGA and CFA use the reference R packages (EGAnet, lavaan) rather than ports. The worker
  calls it over HTTP with a shared token.
- **Supabase**: schema, row-level security policies and RPC functions live in `supabase/migrations`, with pgTAP tests
  in `supabase/tests`.
- **Landing and docs** (`landing/`): a static site built from Markdown at build time. Numbers in the docs (thresholds,
  judge count, flag count) are read from `app-config/`, so the docs cannot drift from the settings.

## Getting started

This runs the whole stack on one machine against a local Supabase.

### Prerequisites

- Node.js 22 or later, and npm
- Docker Desktop (the local Supabase stack runs in Docker)
- R 4.6 with the packages in `r-service/README.md`, or Docker to run the R service in a container
- API keys for Anthropic, Google and OpenAI. The Panel uses all three vendors, and OpenAI also provides the
  embeddings.

### 1. Install

```bash
git clone https://github.com/erzawansyah/the-constructors.git
cd the-constructors
npm ci
```

### 2. Start the database

```bash
npx supabase start      # first run pulls images and takes a few minutes
npx supabase db reset   # applies every migration, then supabase/seed.sql
npx supabase status     # prints the local URL and keys
```

Local sign-up needs no email confirmation.

### 3. Create `.env.local`

Create `.env.local` in the repository root. It is git-ignored; never commit it.

| Variable | Used by | Value |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | app, worker | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | app, worker | the local `sb_publishable_...` key from `supabase status` |
| `SUPABASE_SECRET_KEY` | app, worker | the local `sb_secret_...` key from `supabase status` |
| `R_SERVICE_URL` | worker | `http://localhost:8000` |
| `R_SERVICE_TOKEN` | worker, R service | any random string, the same in both places |
| `ANTHROPIC_API_KEY` | worker | your key |
| `GOOGLE_API_KEY` | worker | your key |
| `OPENAI_API_KEY` | worker | your key |
| `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY` | worker | optional; higher rate limits |
| `LITERATURE_CONTACT_EMAIL` | worker | optional; sent to Crossref only |

### 4. Start the R service

```bash
Rscript r-service/install_packages.R
R_SERVICE_TOKEN=<same token> Rscript r-service/api.R      # listens on 127.0.0.1:8000
```

Or in Docker: `docker build -t constructors-r-service r-service`, then run it with `-p 8000:8000`,
`-e R_SERVICE_HOST=0.0.0.0` and the same `R_SERVICE_TOKEN`.

Check it from the app side with `npm run r:health`.

### 5. Start the app and the worker

In two terminals:

```bash
npm run dev       # http://localhost:3000
npm run worker    # claims and runs queued runs
```

### 6. Try it

1. Open http://localhost:3000, sign up, and describe what you want to measure.
2. Choose Scientist or Business and press Generate. The run page shows each member as it works, and asks when a choice
   is yours.
3. To fill the catalog with the two open-licensed seed scales (Mini-IPIP and IPIP Self-Discipline), run
   `npm run catalog:seed` for a dry run, then `npm run catalog:seed -- --confirm-write`.

A full run takes about half an hour. For a faster end-to-end check, `npm run config:fast` builds a reduced test profile
(fewer items per dimension, one revision round, two judges, fewer bootstrap iterations and simulated respondents) in
a temporary folder and prints the command that starts the worker with it.

## Configuration

Behaviour lives in `app-config/`, not in code. A key left `null` stops the app with an error that names the key, so
nothing runs on a value nobody decided.

| File | Holds |
| --- | --- |
| `psychometric-procedure.yaml` | Thresholds and method settings: I-CVI and k\* cut-offs, UVA wTO threshold, bootEGA stability, simulation size, feedback tiers. Owner-edited only. |
| `model-config.yaml` | The model, temperature, token limit and timeout for each stage, the Panel's judges, and prompt versions |
| `copy-text.yaml` | Every user-facing text in the app |
| `pipeline-runtime.yaml` | Worker timing, retry and loop limits, and UI limits |

`app-config/README.md` documents each key. Every run report records the version (hash) of each settings file it used.

## Tests

```bash
npm run typecheck
npm test                    # unit and property-based tests (Vitest, fast-check)
npm run test:integration    # against the local Supabase stack
npx supabase test db        # pgTAP: schema, RLS and RPC functions
Rscript r-service/tests/run_all.R   # R service, including hedgehog property tests
npx vitest run landing      # landing build, placeholders and copy rules
```

Correctness properties from the specs (pipeline order, resume after restart, threshold handling, copy rules) are
tested with property-based tests. `npm test` includes about 3,000 tests. `gate.property.test.ts` can hit its timeout
under full parallel load; it passes when run on its own.

## Deployment

Production runs with Docker Compose on one VPS: Caddy, the app, the worker and the R service, behind a Cloudflare
Tunnel, with Supabase Cloud as the database. The VPS publishes no ports. Setup, configuration and the commands are in
[docs/deployment.md](docs/deployment.md).

## Project layout

```text
.kiro/              specs, steering, hooks and MCP settings used to build the app in Kiro
app-config/         behaviour as data: procedure, models, copy, runtime
catalog-seed/       open-licensed published scales for the catalog
deploy/             Caddyfiles, Compose overrides and env templates
landing/            static landing and docs site (content in Markdown, built at deploy time)
r-service/          plumber API for EGA and CFA, with its own tests
scripts/            owner scripts (fast test profile, health checks, backfill)
src/agents/         one folder per committee member, plus shared decision and model code
src/pipeline/       worker, stage order, resume state
src/app/            Next.js routes
src/components/     atoms, molecules, organisms, templates
src/lib/            config loader, Supabase clients, copy, visual data
supabase/           migrations, seed and pgTAP tests
```

Good places to start reading:

- `src/pipeline/worker.ts`: how a run is claimed and moved through the stages
- `src/agents/decision/`: how an agent turns a model call into a typed decision
- `r-service/CONTRACT.md`: the request and response schema of the statistics service
- `app-config/psychometric-procedure.yaml`: every threshold the committee holds items to

## How this was built with Kiro

The application was developed in [Kiro](https://kiro.dev), one spec per feature. Everything Kiro used is in `.kiro/`.

- **Specs** (`.kiro/specs/`): 16 specs, each with EARS requirements, a design with numbered correctness properties,
  and a task list. They run from the R statistics spike and the Supabase schema, through each agent, to the run screen,
  the report and the visual design. Each correctness property has its own property-based test task.
  `reporter-output-not-persisted` is a bugfix spec written after a full test run exposed the bug.
- **Steering** (`.kiro/steering/`): 15 files.
  - Always included: `product`, `core-rules`, `structure`, `tech`.
  - Included by file match: `app-config`, `r-service`, `strands-agents`, `supabase-database`, `testing`,
    `ui-components`.
  - Included automatically by topic: `psychometrics-item-writing`, `psychometrics-screening`, `user-facing-copy`.
  - Manual: `audit-pipeline` (used as a slash command) and `journal`.
- **Hooks** (`.kiro/hooks/`):
  - `config-guard`, PreToolUse on write: blocks agent edits to `psychometric-procedure.yaml`, because thresholds are
    the owner's decisions.
  - `guard`, PreToolUse on shell and write: blocks `git add/commit/push`, secrets in file content, and `.env` writes.
  - `journal-remind`, on Stop: asks the agent to append a journal entry when a turn made real progress.
- **MCP** (`.kiro/settings/mcp.json`): Context7, for current library documentation.

## Limitations

- The judges are language models from three vendors, not independent human experts.
- Structural screening analyses item text embeddings, not human answers. It is not factor analysis of real data.
- The rehearsal uses simulated respondents. It checks that the analysis runs; it says nothing about how real people
  will answer.
- Scales are in English only.
- Business output is a draft for review by a qualified professional, not a selection-ready hiring test.

## License

MIT, see [LICENSE](LICENSE).
