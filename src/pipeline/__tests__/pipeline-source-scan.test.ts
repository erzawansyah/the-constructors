/**
 * Source scan and boundary tests for `src/pipeline/` (pipeline-skeleton
 * Requirements 1.10, 2.7, 2.8, 4.4, 4.6, 4.7, 15.4, 16.12).
 *
 * Mirrors `src/agents/__tests__/agents-source-scan.test.ts` and reuses
 * `src/agents/__tests__/import-graph.ts`. Rules:
 * - nothing reachable from `worker.ts`, `orchestrator.ts` or `stages/**`
 *   imports the Model_Factory, Decision_Helper, Structured_Call_Helper, an R
 *   service client, an `@strands-agents/sdk/models/*` subpath, `server-only`,
 *   `src/lib/supabase/admin.ts` or `src/lib/copy/copy.ts`;
 * - the same walk must not reach `src/lib/config/surface-config-error.ts`
 *   (tasks.md rule: the worker never imports it);
 * - no Stub_Stage module names `scales`, `dropped_items`, `agent_calls` or
 *   `share_links` as a table;
 * - outside `supabase/migrations/` (and test files), no source file contains
 *   `pipeline.transition_cause`;
 * - no `"use client"` module reaches `traceability.ts`, `claim.ts`,
 *   `worker.ts`, `admin.ts` or `service-role.ts`.
 *
 * The client-boundary extension is kept here (new file only) instead of in
 * `client-boundary.test.ts`; see the task report.
 * Strings that other scans reject are assembled from parts.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  type FileMap,
  buildGraph,
  findChain,
  findClientModules,
  findViolations,
  formatViolation,
} from "../../agents/__tests__/import-graph";
import { STAGE_REGISTRY } from "../registry";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function walk(
  dir: string,
  skip: (rel: string, isDir: boolean) => boolean,
): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(ROOT, full).split("\\").join("/");
    if (skip(rel, entry.isDirectory())) continue;
    if (entry.isDirectory()) out.push(...walk(full, skip));
    else out.push(rel);
  }
  return out;
}

const isTestPath = (rel: string): boolean =>
  rel.split("/").includes("__tests__") || /\.test\.[cm]?[tj]sx?$/.test(rel);

function loadSrc(): FileMap {
  const files = new Map<string, string>();
  for (const rel of walk(
    join(ROOT, "src"),
    (r, d) => !d && !/\.(ts|tsx)$/.test(r),
  )) {
    files.set(rel, readFileSync(join(ROOT, rel), "utf8"));
  }
  return files;
}

const SDK_MODELS_PREFIX = "@strands-agents/sdk/models/";

/** Exact forbidden nodes (files and bare packages). */
const FORBIDDEN_EXACT: readonly string[] = [
  "src/agents/models/factory.ts",
  "src/agents/decision/decide.ts",
  "src/agents/structured/structured-call.ts",
  "server-only",
  "src/lib/supabase/admin.ts",
  "src/lib/copy/copy.ts",
];
const R_CLIENT_PREFIX = "src/lib/r-service/";
/** Pure zod schemas of the R service (no client, no fetch); stage output schemas may import them. */
const R_SCHEMAS_FILE = "src/lib/r-service/schemas.ts";
const isRClientFile = (n: string): boolean =>
  n.startsWith(R_CLIENT_PREFIX) && n !== R_SCHEMAS_FILE;

/** Forbidden set for a graph: exact names plus every R client file and SDK models subpath in it. */
function forbiddenFor(
  files: FileMap,
  extra: readonly string[] = [],
): Set<string> {
  const graph = buildGraph(files);
  const nodes = new Set<string>(graph.keys());
  for (const edges of graph.values()) for (const e of edges) nodes.add(e);
  const set = new Set<string>([...FORBIDDEN_EXACT, ...extra]);
  for (const n of nodes) {
    if (n.startsWith(SDK_MODELS_PREFIX) || isRClientFile(n)) set.add(n);
  }
  return set;
}

/**
 * Real stage modules (interviewer-agent Decision D11). Each may reach the agent
 * helpers; the walk from the worker, orchestrator and stubs stops at them, and
 * a second walk from each one checks the narrower forbidden set below.
 */
export const REAL_STAGE_MODULES: readonly string[] = [
  "src/pipeline/stages/interviewer.ts",
  "src/pipeline/stages/literature.ts", // literature-agent LD16
  "src/pipeline/stages/item_writer.ts", // item-pool
  "src/pipeline/stages/language_reviewer.ts", // item-pool
  "src/pipeline/stages/content_panel.ts", // content-panel
  "src/pipeline/stages/structural_screening.ts", // structural-and-rehearsal
  "src/pipeline/stages/simulation.ts", // structural-and-rehearsal
  "src/pipeline/stages/reporter.ts", // report-and-review
];

/** Copy of the file map in which each real stage module has no imports (the walk stops there). */
function withRealStagesAsLeaves(files: FileMap): FileMap {
  const out = new Map(files);
  for (const p of REAL_STAGE_MODULES) if (out.has(p)) out.set(p, "");
  return out;
}

function pipelineStarts(files: FileMap): string[] {
  return [...files.keys()]
    .filter(
      (p) =>
        p === "src/pipeline/worker.ts" ||
        p === "src/pipeline/orchestrator.ts" ||
        (p.startsWith("src/pipeline/stages/") && !isTestPath(p)),
    )
    .sort();
}

/** Forbidden for a real stage module: no `server-only`, admin client, server-only copy, surface error, R client. */
function forbiddenForRealStage(
  files: FileMap,
  allowRClient = false,
): Set<string> {
  const graph = buildGraph(files);
  const set = new Set<string>([
    "server-only",
    "src/lib/supabase/admin.ts",
    "src/lib/copy/copy.ts",
    "src/lib/config/surface-config-error.ts",
  ]);
  if (allowRClient) return set;
  for (const [node, edges] of graph) {
    if (isRClientFile(node)) set.add(node);
    for (const e of edges) if (isRClientFile(e)) set.add(e);
  }
  return set;
}

const STUB_TABLES = [
  "scales",
  "dropped_items",
  "agent_calls",
  "share_links",
] as const;

/** Quoted table names, `.from("<table>")`, or SQL write verbs followed by a table name. */
export function findTableWrites(source: string): string[] {
  const hits: string[] = [];
  const names = STUB_TABLES.join("|");
  const quoted = new RegExp(`["'\`](?:public\\.)?(${names})["'\`]`);
  const sql = new RegExp(
    `\\b(?:insert\\s+into|update|delete\\s+from|upsert\\s+into)\\s+(?:public\\.)?(${names})\\b`,
    "i",
  );
  source.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (quoted.test(line) || sql.test(line))
      hits.push(`line ${i + 1}: ${line.trim()}`);
  });
  return hits;
}

const TRANSITION_CAUSE = ["pipeline", "transition_cause"].join(".");

function scanTransitionCause(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(
      ([rel]) => !rel.startsWith("supabase/migrations/") && !isTestPath(rel),
    )
    .filter(([, text]) => text.includes(TRANSITION_CAUSE))
    .map(([rel]) => rel)
    .sort();
}

describe("src/pipeline source scan: real tree", () => {
  const files = loadSrc();
  const starts = pipelineStarts(files);

  it("scans a non-empty file list including the three entry points and every stage", () => {
    expect(files.size).toBeGreaterThan(0);
    expect(starts).toContain("src/pipeline/worker.ts");
    expect(starts).toContain("src/pipeline/orchestrator.ts");
    expect(
      starts.filter((p) => p.startsWith("src/pipeline/stages/")).length,
    ).toBeGreaterThanOrEqual(8);
  });

  it("nothing reachable from worker, orchestrator or stages reaches a forbidden module (4.6, 4.7)", () => {
    // The walk stops at real stage modules; they get their own walk below.
    // Their dynamic `import("../outcomes")` is an edge like any other and
    // the walk tolerates the cycle through the registry.
    const stubStarts = starts.filter((p) => !REAL_STAGE_MODULES.includes(p));
    const violations = findViolations(
      withRealStagesAsLeaves(files),
      stubStarts,
      forbiddenFor(files),
    );
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("nothing reachable from worker, orchestrator or stages reaches surface-config-error.ts", () => {
    const violations = findViolations(
      withRealStagesAsLeaves(files),
      starts.filter((p) => !REAL_STAGE_MODULES.includes(p)),
      new Set(["src/lib/config/surface-config-error.ts"]),
    );
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("each real stage module exists and reaches no server-only, admin client, copy.ts, surface-config-error.ts or R client (D11)", () => {
    for (const p of REAL_STAGE_MODULES) expect(files.has(p), p).toBe(true);
    // structural_screening and simulation call the R service by design (structural-and-rehearsal).
    const rUsers = [
      "src/pipeline/stages/structural_screening.ts",
      "src/pipeline/stages/simulation.ts",
    ];
    // The walk from the other stages reaches it through the registry; stop there.
    const withoutRUsers = new Map(files);
    for (const p of rUsers) withoutRUsers.set(p, "");
    const violations = [
      ...findViolations(
        withoutRUsers,
        REAL_STAGE_MODULES.filter((p) => !rUsers.includes(p)),
        forbiddenForRealStage(files),
      ),
      ...findViolations(files, rUsers, forbiddenForRealStage(files, true)),
    ];
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("REAL_STAGE_MODULES names exactly the registry stages whose isStub is false", () => {
    const real = Object.values(STAGE_REGISTRY)
      .filter((s) => !s.isStub)
      .map((s) => `src/pipeline/stages/${s.name}.ts`)
      .sort();
    expect([...REAL_STAGE_MODULES].sort()).toEqual(real);
  });

  it("no Stub_Stage module writes to scales, dropped_items, agent_calls or share_links (4.6)", () => {
    const stubFiles = [...files].filter(
      ([p]) =>
        p.startsWith("src/pipeline/stages/") &&
        !isTestPath(p) &&
        !REAL_STAGE_MODULES.includes(p),
    );
    // simulation, structural_screening, reporter, stub-common, test-variants (content_panel is a real stage since content-panel 7.1, structural_screening since structural-and-rehearsal 8.1)
    // stub-common and test-variants remain once simulation and the reporter are real.
    expect(stubFiles.length).toBeGreaterThanOrEqual(2);
    const violations = stubFiles.flatMap(([p, text]) =>
      findTableWrites(text).map((h) => `${p}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("outside supabase/migrations no source file contains the transition-cause setting (2.7, 2.8)", () => {
    const all = new Map<string, string>();
    const skip = (r: string, d: boolean): boolean =>
      d
        ? r === "supabase/migrations" ||
          r === "supabase/tests" ||
          r.endsWith("/node_modules") ||
          r === "supabase/.temp" ||
          r === "src/.next"
        : !/\.(ts|tsx|mts|js|mjs|sql|ya?ml|json|sh)$/.test(r);
    for (const dir of ["src", "supabase", "scripts", "app-config"]) {
      for (const rel of walk(join(ROOT, dir), skip)) {
        all.set(rel, readFileSync(join(ROOT, rel), "utf8"));
      }
    }
    expect(all.size).toBeGreaterThan(0);
    expect(scanTransitionCause(all)).toEqual([]);
  });
});

describe("src/pipeline client boundary (1.10, 15.4)", () => {
  const files = loadSrc();
  const PRIVILEGED: ReadonlySet<string> = new Set([
    "src/pipeline/traceability.ts",
    "src/pipeline/claim.ts",
    "src/pipeline/worker.ts",
    "src/lib/supabase/admin.ts",
    "src/lib/supabase/service-role.ts",
  ]);

  it("the worker-side files exist", () => {
    for (const p of PRIVILEGED) expect(files.has(p), p).toBe(true);
  });

  it('no "use client" module reaches traceability, claim, worker, admin or service-role', () => {
    const violations = findViolations(
      files,
      findClientModules(files),
      PRIVILEGED,
    );
    expect(violations.map(formatViolation)).toEqual([]);
  });

  it("pipeline-run.ts keeps its privileged imports on the server side", () => {
    const action = "src/app/actions/pipeline-run.ts";
    expect(files.has(action)).toBe(true);
    const chain = findChain(
      buildGraph(files),
      action,
      new Set(["src/pipeline/worker.ts"]),
    );
    expect(chain).toBeNull();
  });
});

describe("failure path on in-memory graphs with known violations", () => {
  const files: FileMap = new Map([
    ["src/pipeline/worker.ts", 'import "./helper";\n'],
    [
      "src/pipeline/helper.ts",
      'import { b } from "@/agents/models/factory";\n',
    ],
    [
      "src/agents/models/factory.ts",
      `import { M } from "${SDK_MODELS_PREFIX}zz";\nimport "server-only";\n`,
    ],
    ["src/pipeline/orchestrator.ts", 'import "./clean";\n'],
    ["src/pipeline/clean.ts", "export const c = 1;\n"],
    ["src/pipeline/stages/s.ts", 'import "@/lib/r-service/client";\n'],
    ["src/lib/r-service/client.ts", "export const r = 1;\n"],
  ]);

  it("reports the chain from worker.ts to the Model_Factory and not the clean orchestrator", () => {
    const violations = findViolations(
      files,
      ["src/pipeline/worker.ts", "src/pipeline/orchestrator.ts"],
      forbiddenFor(files),
    );
    expect(violations.map(formatViolation)).toEqual([
      "src/pipeline/worker.ts -> src/pipeline/helper.ts -> src/agents/models/factory.ts",
    ]);
  });

  it("flags an SDK models subpath and an R service client file", () => {
    const forbidden = forbiddenFor(files);
    expect(forbidden.has(`${SDK_MODELS_PREFIX}zz`)).toBe(true);
    expect(
      findViolations(files, ["src/pipeline/stages/s.ts"], forbidden).map(
        formatViolation,
      ),
    ).toEqual(["src/pipeline/stages/s.ts -> src/lib/r-service/client.ts"]);
  });

  it("table-write scan flags quoted names and SQL verbs and skips comments", () => {
    for (const line of [
      `client.from("scales").insert(x);`,
      "await sql`insert into dropped_items values (1)`;",
      `const t = 'agent_calls';`,
      `delete from public.share_links`,
    ]) {
      expect(findTableWrites(line), line).not.toEqual([]);
    }
    for (const line of [
      "// writes no scales",
      "const scaleCount = 1;",
      `from("stage_results")`,
    ]) {
      expect(findTableWrites(line), line).toEqual([]);
    }
  });

  it("transition-cause scan flags a file outside migrations only", () => {
    const sample = new Map<string, string>([
      [
        "supabase/migrations/20260101_x.sql",
        `select set_config('${TRANSITION_CAUSE}', 'x', true);`,
      ],
      ["src/pipeline/bad.ts", `const k = "${TRANSITION_CAUSE}";`],
      ["src/pipeline/__tests__/ok.test.ts", `"${TRANSITION_CAUSE}"`],
    ]);
    expect(scanTransitionCause(sample)).toEqual(["src/pipeline/bad.ts"]);
  });

  it("client scan flags a client module that reaches the worker", () => {
    const g: FileMap = new Map([
      ["src/app/w.tsx", '"use client";\nimport "@/pipeline/claim";\n'],
      ["src/pipeline/claim.ts", "export const c = 1;\n"],
    ]);
    const v = findViolations(
      g,
      findClientModules(g),
      new Set(["src/pipeline/claim.ts"]),
    );
    expect(v.map(formatViolation)).toEqual([
      "src/app/w.tsx -> src/pipeline/claim.ts",
    ]);
  });
});
