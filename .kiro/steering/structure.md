---
inclusion: always
---

# Project Structure

## Directory map

| Path                  | Holds                                                                                           | Owner spec                                    | State                                             |
| --------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------- |
| `r-service/`          | plumber statistics service, its tests and `CONTRACT.md`                                         | `r-statistics-spike`                          | built                                             |
| `app-config/`         | Runtime YAML: `psychometric-procedure.yaml`, `model-config.yaml`, `copy-text.yaml`, `pipeline-runtime.yaml`, `README.md` | `config-structure`                            | planned                                           |
| `src/lib/config/`     | Config loader, schemas, `/ega` config builder                                                   | `config-structure`                            | planned                                           |
| `src/app/`            | Next.js App Router pages and API routes                                                         | `config-structure` (scaffold), later UI specs | planned                                           |
| `supabase/`           | `migrations/`, `seed.sql`, `tests/database/` (pgTAP), `README.md`                               | `supabase-schema`                             | planned                                           |
| `src/lib/supabase/`   | Supabase client factories (browser and service role)                                            | `supabase-schema`                             | planned                                           |
| `src/lib/r-service/`  | Typed client for the R service                                                                  | `structural-and-rehearsal`                    | built                                             |
| `src/lib/embeddings/` | Embedding client (batching, vector checks) and provider adapters (`providers.ts`, the second SDK import site) | `structural-and-rehearsal`                    | built                                             |
| `src/agents/structural/` | Structural screening stage: core, selection, schemas, pool port, real dependencies           | `structural-and-rehearsal`                    | built                                             |
| `src/agents/simulation/` | Technical rehearsal stage (simulation, not validation): seeded latent and persona sampling, persona answers, ordinal data, CFA recovery, sim store, pool port, schemas, core (`rehearsal.ts`), real dependencies and the `live/` script | `structural-and-rehearsal`                    | built                                             |
| `src/agents/`         | One folder per agent stage (`src/agents/interviewer/`, `src/agents/literature/`, `src/agents/item-writer/`, `src/agents/language-reviewer/`)                | agent specs                                   | planned                                           |
| `src/agents/pool/`    | Shared item pool store, record, coverage planner, dropped-items writer and data blocks, used by `item-writer/`, `language-reviewer/` and later stages | `item-pool`                                   | built                                             |
| `src/agents/content-panel/` | Content panel stage: pure indices (I-CVI, S-CVI/Ave, modified kappa), verdict, comparison targets, schemas, pool port, core, real dependencies and the `live/` script | `content-panel`                               | built                                             |
| `src/agents/reporter/` | Reporter stage core: tier from evidence, run report, draft scale, source loader, pool port, schemas, real dependencies (no model call) | `report-and-review`                           | built                                             |
| `src/lib/report/`     | Report read model, labels, metric formatting                                                    | `report-and-review`                           | built                                             |
| `src/lib/review/`     | Pure review helpers for the draft scale (items, publish checks, edit classification, action state) | `report-and-review`                           | built                                             |
| `src/agents/prompts/` | Runtime prompt templates, versioned                                                             | agent specs                                   | planned                                           |
| `src/pipeline/`       | Background worker, orchestrator, stage registry and stub stages                                 | `pipeline-skeleton`                           | built                                             |
| `.kiro/`              | Steering, specs, hooks, MCP settings                                                            | —                                             | committed                                         |
| `notes/`              | Owner's private PRD and journal                                                                 | —                                             | git-ignored                                       |

Check the table against the file tree before relying on a planned path; the owning spec decides the final layout.

## Runtime vs dev-time

| Path                  | Purpose                                             | Committed                      |
| --------------------- | --------------------------------------------------- | ------------------------------ |
| `.kiro/`              | Development harness: steering, specs, hooks         | yes, never add to `.gitignore` |
| `app-config/`         | Runtime thresholds, model choices, user-facing copy, `app-config/pipeline-runtime.yaml` | yes                            |
| `src/agents/prompts/` | Runtime prompt templates                            | yes                            |
| `notes/`              | Private PRD and journal                             | no                             |

**Why the split:** the running app must never depend on `.kiro/`. Runtime rules live in `app-config/` and `src/agents/prompts/`; steering explains how to work with them and references them, never duplicates them. Product code and tests read no file under `.kiro/`.

## Specs

- Active spec folders: `.kiro/specs/r-statistics-spike/`, `.kiro/specs/config-structure/`, `.kiro/specs/supabase-schema/`, `.kiro/specs/pipeline-skeleton/`, `.kiro/specs/interviewer-agent/`, `.kiro/specs/literature-agent/`, `.kiro/specs/content-panel/`. New specs use a kebab-case folder named after the feature.
- The flat files `.kiro/specs/01-…md` to `04-…md` are early drafts kept for history. Do not implement from them.

## Steering

- File names are kebab-case and name the domain (`r-service.md`, `testing.md`), with no numeric prefix.
- One domain per file. Always-on files stay short; domain guidance uses `fileMatch` or `auto`; workflows use `manual`.
- Use a steering file reference (hash, double square brackets, `file:` and a relative path) only for files that exist. Name planned files by plain path in backticks, so no unresolved-reference marker appears.
- Never write that file-reference syntax in prose or examples, even inside backticks: Kiro resolves it anywhere in a steering file.
- Never reference anything under `notes/` with a file reference. The folder is git-ignored and file references follow ignore rules.
