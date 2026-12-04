<p align="center">
  <img src="docs/images/readme-banner.png" alt="The Constructors: the eight committee members drawn as colour pillars" width="100%">
</p>

<h1 align="center">The Constructors</h1>

<p align="center">
  <strong>An AI psychometric committee.</strong><br>
  Describe what you want to measure in one sentence. Eight AI agents take the seats of a scale-development team:
  they interview you, search the literature, write and screen items, rehearse the analysis, and hand you a draft
  scale with a report of every decision.
</p>

<p align="center">
  <a href="https://app.constructors.site"><img alt="Open the app" src="https://img.shields.io/badge/Open%20the%20app-%E2%86%92-4B32D6?style=for-the-badge&labelColor=1B1F3B"></a>
  <a href="https://constructors.site/docs/"><img alt="Read the docs" src="https://img.shields.io/badge/Read%20the%20docs-%E2%86%92-18B9A8?style=for-the-badge&labelColor=1B1F3B"></a>
  <a href="https://youtu.be/2m6aD0LHT9o"><img alt="Watch the demo (2:44)" src="https://img.shields.io/badge/Watch%20the%20demo-2%3A44-FF7A59?style=for-the-badge&logo=youtube&logoColor=white&labelColor=1B1F3B"></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-9AD94A?style=for-the-badge&labelColor=1B1F3B"></a>
  <a href="#how-this-was-built-with-kiro"><img alt="Built with Kiro" src="https://img.shields.io/badge/Built%20with-Kiro-8B6CFF?style=for-the-badge&labelColor=1B1F3B"></a>
  <a href="https://kiroween.devpost.com"><img alt="Kiroween 2026, Frankenstein category" src="https://img.shields.io/badge/Kiroween%202026-Frankenstein-FF7A59?style=for-the-badge&labelColor=1B1F3B"></a>
</p>

<p align="center">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-1B1F3B?style=flat-square&logo=nextdotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3D4BD8?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres%20%C2%B7%20RLS-157A4A?style=flat-square&logo=supabase&logoColor=white">
  <img alt="R 4.6 with EGAnet and lavaan" src="https://img.shields.io/badge/R%204.6-EGAnet%20%C2%B7%20lavaan-1F6FC4?style=flat-square&logo=r&logoColor=white">
  <img alt="Strands Agents" src="https://img.shields.io/badge/Strands%20Agents-1.26-C93E80?style=flat-square">
  <img alt="Tests: Vitest, fast-check, pgTAP, hedgehog" src="https://img.shields.io/badge/tests-Vitest%20%C2%B7%20fast--check%20%C2%B7%20pgTAP%20%C2%B7%20hedgehog-4A4F6E?style=flat-square">
</p>

![The start screen: a text box asking what you want to measure, a choice between Scientist and Business, and a Generate button](landing/public/docs/f01-landing.png)

> Every scale from the committee is a screening draft, not a validated or diagnostic instrument. The judges are
> language models, not human experts, and the last check runs on simulated respondents, which makes it a technical
> rehearsal, not validation.

## Contents

- [How a scale is built](#how-a-scale-is-built)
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

## How a scale is built

```mermaid
flowchart TD
  you(["You: one sentence and a role, Scientist or Business"])

  subgraph S1["1 · Define the construct"]
    direction LR
    iv["<b>The Interviewer</b><br/>writes the brief"]
    lb["<b>The Librarian</b><br/>OpenAlex, Crossref,<br/>Semantic Scholar"]
    early(["Ends early: use the<br/>published scale"])
    iv --> lb
    lb -.->|"a published<br/>scale fits"| early
  end

  subgraph S2["2 · Write and screen items"]
    direction LR
    wr["<b>The Writer</b><br/>item pool per<br/>dimension"]
    ed["<b>The Editor</b><br/>language flags"]
    pn["<b>The Panel</b><br/>3 judges,<br/>I-CVI and k*"]
    an["<b>The Analyst</b><br/>UVA, bootEGA,<br/>NMI in R"]
    wr --> ed --> pn -->|"rung 1"| an
    pn -.->|"rewrite round"| wr
    an -.->|"too few items"| wr
  end

  subgraph S3["3 · Rehearse and report"]
    direction LR
    rh["<b>The Rehearser</b><br/>simulated respondents,<br/>CFA in R"]
    rp["<b>The Reporter</b><br/>draft scale and<br/>full report"]
    rh -->|"rung 3"| rp
  end

  subgraph S4["4 · Publish"]
    direction LR
    rv(["You review, edit<br/>and publish"])
    rs(["Respondents take it<br/>by link or catalog"])
    hd["Rung 4: human data<br/>Rung 5: norms"]
    rv --> rs -->|"real answers only"| hd
  end

  you --> S1
  S1 --> S2
  S2 -->|"rung 2"| S3
  S3 --> S4

  classDef person fill:#F1EFFA,stroke:#1B1F3B,stroke-width:1.5px,color:#1B1F3B
  classDef iv fill:#E9E3FF,stroke:#8B6CFF,stroke-width:2px,color:#1B1F3B
  classDef lb fill:#FFE3DA,stroke:#FF7A59,stroke-width:2px,color:#1B1F3B
  classDef wr fill:#F8E6D6,stroke:#D98C4A,stroke-width:2px,color:#1B1F3B
  classDef ed fill:#CFF3EE,stroke:#18B9A8,stroke-width:2px,color:#1B1F3B
  classDef pn fill:#FFE0EE,stroke:#FF6FAE,stroke-width:2px,color:#1B1F3B
  classDef an fill:#DCEEFF,stroke:#4AA8FF,stroke-width:2px,color:#1B1F3B
  classDef rh fill:#E7F6D3,stroke:#9AD94A,stroke-width:2px,color:#1B1F3B
  classDef rp fill:#DFE2FF,stroke:#3D4BD8,stroke-width:2px,color:#1B1F3B
  classDef asks stroke:#FFC83D,stroke-width:4px
  classDef human fill:#FFFFFF,stroke:#1B1F3B,stroke-width:2px,stroke-dasharray:6 4,color:#1B1F3B
  classDef side fill:#FFFFFF,stroke:#7D8199,stroke-width:1.5px,color:#1B1F3B

  class you,rv,rs person
  class iv iv
  class lb lb
  class wr wr
  class ed ed
  class pn pn
  class an an
  class rh rh
  class rp rp
  class iv,lb,pn,an asks
  class hd human
  class early side

  style S1 fill:#FBFAFF,stroke:#E4E1F2,color:#1B1F3B
  style S2 fill:#FBFAFF,stroke:#E4E1F2,color:#1B1F3B
  style S3 fill:#FBFAFF,stroke:#E4E1F2,color:#1B1F3B
  style S4 fill:#FBFAFF,stroke:#E4E1F2,color:#1B1F3B
```

Boxes with a yellow border can pause the run and ask you: the Interviewer about the brief, the Librarian about
terms, time frame or an existing scale, and the Panel and the Analyst when a dimension has too few items left.
Dotted arrows are loops back to the Writer and the early end. Every item dropped by the Editor, the Panel or the
Analyst is listed in the report with its stage, reason, metric value and threshold. A run stops at rung 3; rungs 4
and 5 need real respondents.

## The committee

Each member is one pipeline stage with its own prompt, model and checks. The order is fixed. The Panel can send items
back to the Writer for rewriting.

| Member | Stage | What it does |
| --- | --- | --- |
| The Interviewer | Interview | Asks what you want to measure, who will answer and what it is for, then writes a brief. Clinical topics are redirected (Business) or flagged (Scientist). |
| The Librarian | Literature research | Searches OpenAlex, Crossref and Semantic Scholar, grounds the construct in published work, and tells you first if an existing scale already fits. |
| The Writer | Item writing | Writes a pool of short, single-idea items for each part of the construct. |
| The Editor | Language review | Checks every item against closed-choice flags, one decision per flag: double-barreled, jargon, negations, unclear reference and others. |
| The Panel | LLM content screening | Three judges from two model vendors (Anthropic and OpenAI) rate each item's relevance. Items are kept or dropped by I-CVI and a chance-adjusted kappa (k\*). |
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
  W --> M[Model APIs<br/>Anthropic, OpenAI]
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
- API keys for Anthropic and OpenAI. The Panel uses judges from both vendors, and OpenAI also provides the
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
| `GOOGLE_API_KEY` | worker | optional; only if a judge in `model-config.yaml` uses Google |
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

- The judges are language models from two vendors, not independent human experts.
- Structural screening analyses item text embeddings, not human answers. It is not factor analysis of real data.
- The rehearsal uses simulated respondents. It checks that the analysis runs; it says nothing about how real people
  will answer.
- Scales are in English only.
- Business output is a draft for review by a qualified professional, not a selection-ready hiring test.

## License

MIT, see [LICENSE](LICENSE).
