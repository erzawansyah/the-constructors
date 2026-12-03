---
inclusion: always
---

# Technology Stack

Prefer this stack over alternatives. Package versions are pinned in `package.json` / `package-lock.json` and `r-service/PACKAGE_VERSIONS.md`, not in steering, so this file does not go stale on upgrade.

## Stack

| Area                    | Choice                                                             | Why                                                                               |
| ----------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| App                     | Next.js (App Router) + TypeScript, `"strict": true`                | One codebase for creator UI, respondent pages and API routes                      |
| Runtime                 | Node.js ≥ 22                                                       | Required by the Strands Agents TypeScript SDK                                     |
| Agents                  | Strands Agents TypeScript SDK (`@strands-agents/sdk`)              | Model calls, decision models, structured output inside agent stages; see `strands-agents.md` |
| Structured data         | Zod                                                                | Validates agent output and config; also the Strands structured-output schema type |
| Config parsing          | `yaml` (eemeli/yaml)                                               | YAML 1.2, duplicate keys are errors (config-structure design D2)                  |
| TS tests                | vitest (`vitest run`), fast-check                                  | See `testing.md`                                                                  |
| Database, auth, sharing | Supabase Cloud (free plan), local Supabase CLI for development     | See `supabase-database.md`                                                        |
| Statistics              | R service (plumber) with EGAnet, lavaan, igraph                    | See `r-service.md` and `r-service/CONTRACT.md`                                    |
| Literature tools        | HTTP clients for Crossref, OpenAlex, Semantic Scholar (candidates) | Runtime tools, not MCP servers                                                    |
| Dev docs                | Context7 MCP                                                       | Check library APIs before writing code against them                               |

**Model vendors are decided.** Vendor and model names appear only as values in `app-config/model-config.yaml`. Never write a vendor or model name in code, prompts, comments or steering. The model factory module (one file) may import provider classes from their SDK subpaths and map a vendor key to its class; model ids are never in code, including in the factory. The second SDK import site is `src/lib/embeddings/providers.ts` (one file), which may import the vendor SDKs for embeddings under the same rule: vendor keys map to classes there, and no vendor or model name or model id appears in code.

## Deployment

- **The owner's VPS runs the Next.js app, the pipeline worker and the R service.**
- The R service binds to `127.0.0.1`; the app and worker reach it at `R_SERVICE_URL` (localhost). The port is not exposed. A bearer token (`R_SERVICE_TOKEN`) is the second layer: when set, the R service rejects requests without it, except `/health`.
- Supabase runs as a Supabase Cloud project; there is no database on the VPS. The VPS also runs the keep-alive call to `ping()`.
- The pipeline runs as a background job in the worker; the UI polls status (NFR-4).
- **Pipeline orchestration is a plain worker loop in `src/pipeline/`; there is no Strands Graph for the pipeline.** Mid-pipeline questions use the project's `interrupts` table and the `answer_interrupt` RPC. The Strands SDK is used only inside agent stages, for model calls, decision models and an in-stage interview loop. Runtime limits, intervals and timeouts live in `app-config/pipeline-runtime.yaml`, read through the config loader.
- **Why:** the Graph's AND-join never ran a loop-back edge, and `Interrupt` is type-only in SDK 1.26.0. Evidence: see "Smoke test evidence" in `.kiro/specs/pipeline-skeleton/design.md`.

## Environment variables

Every service URL, port, key and directory comes from an environment variable. `.env.example` lists names with placeholders only.

| Variable                                                           | Used by                                |
| ------------------------------------------------------------------ | -------------------------------------- |
| `R_SERVICE_URL`                                                    | App and worker (R client)              |
| `R_SERVICE_HOST`, `R_SERVICE_PORT`, `R_SERVICE_CORS`               | R service                              |
| `R_SERVICE_TOKEN`                                                  | Worker and R service (same value; never in code, logs or fixtures) |
| `APP_CONFIG_DIR`                                                   | Config loader (default `./app-config`) |
| `PROMPTS_DIR`                                                      | Prompt registry (default `./src/agents/prompts`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server                     |
| `SUPABASE_SECRET_KEY`                                              | Server and worker only                 |
| `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `OPENAI_API_KEY`            | Model factory (server and worker only) |
| `OPENALEX_API_URL`, `CROSSREF_API_URL`, `SEMANTIC_SCHOLAR_API_URL`, `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `LITERATURE_CONTACT_EMAIL` | Literature_Tools (server and worker only) |

`LITERATURE_CONTACT_EMAIL` is sent to Crossref only. `OPENALEX_API_KEY` is sent as a bearer header.

Anti-pattern: `fetch("http://localhost:8000/ega")`. Pattern: ``fetch(`${process.env.R_SERVICE_URL}/ega`)`` behind the client in `src/lib/r-service/`.
