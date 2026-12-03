/**
 * Source scan of the simulation code (structural-and-rehearsal task 17.5;
 * FR-SIM-02, FR-SIM-27, FR-SIM-28, FR-SIM-29).
 *
 * Scans `src/agents/simulation/**` (without tests, `__tests__/` and `live/`)
 * and the template `src/agents/prompts/persona_simulator.md`. Rules:
 * - no import from `src/pipeline/` (failures are thrown as `SimulationFailure`);
 * - `pool-port.ts` is the only file importing `pool/*` and the literature
 *   schemas;
 * - no vendor or model name outside config;
 * - no `??` or `||` on a `simulation.*` read (or the `labels.simulation` copy read);
 * - no `Math.random`;
 * - no `human_responses`, `response_count`, `aggregate`, `catalog` or
 *   `respondent_feedback`;
 * - no "validation", "validated" or "pilot" for the rehearsal;
 * - no network or Supabase client creation at import time.
 *
 * `agents-source-scan.test.ts` keeps no folder list (it scans all of `src/`),
 * so there is nothing to register there.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// Helpers follow `src/agents/structural/__tests__/structural-source-scan.test.ts`
// (a test file is not imported, because that would run its suites again).
function blankComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(
      /(^|[^:"'`\\])\/\/[^\n]*/g,
      (m, p1: string) => p1 + " ".repeat(m.length - p1.length),
    );
}

function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split("\n").length;
}

function findWholeWords(text: string, words: readonly string[]): string[] {
  const hits: string[] = [];
  for (const word of words) {
    const re = new RegExp(
      `(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`,
      "i",
    );
    text.split(/\r?\n/).forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} [${word}] ${line.trim()}`);
    });
  }
  return hits;
}

function collectNameValues(
  node: unknown,
  out: Set<string> = new Set(),
): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) collectNameValues(item, out);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (
        ["vendor", "model", "provider"].includes(key) &&
        typeof value === "string" &&
        value.trim() !== ""
      ) {
        out.add(value.trim());
      } else {
        collectNameValues(value, out);
      }
    }
  }
  return out;
}

function blankModuleSpecifiers(text: string): string {
  return text.replace(/from\s+["'][^"']*["']/g, (m) =>
    m.replace(/[^\n]/g, " "),
  );
}

/** Lines that import from `src/pipeline/` (relative or alias specifier). */
function findPipelineImports(text: string): string[] {
  const re =
    /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'](?:@\/pipeline\/|(?:\.\.?\/)+pipeline\/|src\/pipeline\/)/;
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/** Lines that import `pool/*` or the literature schemas (relative or alias specifier). */
function findPoolOrLiteratureSchemaImports(text: string): string[] {
  const re =
    /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'](?:@\/agents\/|(?:\.\.?\/)+(?:agents\/)?|src\/agents\/)(?:pool\/|literature\/schemas)/;
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

const KEY_PREFIXES = ["simulation.", "labels.simulation"];

/** A `get(` read of a guarded key whose statement uses `??` or `||`, or whose variable gets one later. */
function findConfigFallbacks(source: string): string[] {
  const code = blankComments(source);
  const hits: string[] = [];
  for (const m of code.matchAll(/(?<![\w$])(?<![\w$)\]]\.)get\s*\(/g)) {
    const offset = m.index as number;
    let start = offset;
    while (start > 0 && !";{}".includes(code[start - 1] as string)) start--;
    let end = code.indexOf(";", offset);
    if (end === -1) end = code.length;
    const statement = code.slice(start, end);
    if (!KEY_PREFIXES.some((p) => statement.includes(p))) continue;
    const where = `line ${lineOf(code, offset)}`;
    if (/\?\?|\|\|/.test(statement))
      hits.push(`${where} ?? or || in statement: ${statement.trim()}`);
    const decl = /(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*$/.exec(
      code.slice(start, offset).replace(/\s+/g, " "),
    );
    if (decl) {
      const name = decl[1] as string;
      const use = new RegExp(
        `\\b${name}\\s*(?:\\?\\?|\\|\\|)|(?:\\?\\?|\\|\\|)\\s*${name}\\b`,
      ).exec(code);
      if (use)
        hits.push(
          `${where} fallback on '${name}' at line ${lineOf(code, use.index)}`,
        );
    }
  }
  return hits;
}

const CLIENT_CALL =
  /\b(?:createClient|createServerClient|createBrowserClient|createServiceClient|fetch)\s*\(|\bnew\s+(?:WebSocket|XMLHttpRequest)\b|@supabase\/supabase-js/;

/** Top-level (unindented) lines that create a network or Supabase client. */
function findImportTimeClients(text: string): string[] {
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      // A type-only import is erased at build time and creates no client.
      if (/^import\s+type\b/.test(line)) return;
      if (/^\S/.test(line) && CLIENT_CALL.test(line))
        hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

function findPatterns(text: string, re: RegExp): string[] {
  const hits: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
  });
  return hits;
}

const MATH_RANDOM = /Math\s*\.\s*random/;
const HUMAN_RESPONSES = /human_responses/;
const FORBIDDEN_TERMS = /response_count|aggregate|catalog|respondent_feedback/i;
const VALIDATION_WORDS = /(?<![\w-])(?:validation|validated|pilot)(?![\w-])/i;

function vendorKeys(factoryText: string): string[] {
  const start = factoryText.indexOf("const VENDOR_KEY_MAP = {");
  const end = factoryText.indexOf("} as const satisfies", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return [...factoryText.slice(start, end).matchAll(/^ {2}(\w+): \{/gm)].map(
    (m) => m[1] as string,
  );
}

const SIM_DIR = fileURLToPath(new URL("..", import.meta.url));
const AGENTS_DIR = path.resolve(SIM_DIR, "..");
const REPO_ROOT = path.resolve(AGENTS_DIR, "..", "..");
const TEMPLATE = "agents/prompts/persona_simulator.md";
const POOL_PORT = "agents/simulation/pool-port.ts";

interface Scanned {
  /** Path relative to `src/`, forward slashes. */
  readonly rel: string;
  readonly text: string;
}

function isTestFile(name: string): boolean {
  return /\.(test|spec)\.ts$/.test(name);
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "__tests__" || e.name === "live") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.isFile() && !isTestFile(e.name)) out.push(full);
  }
  return out;
}

function rel(file: string): string {
  return path
    .relative(path.join(REPO_ROOT, "src"), file)
    .split(path.sep)
    .join("/");
}

function load(): { code: Scanned[]; all: Scanned[] } {
  const code = walk(SIM_DIR)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ rel: rel(f), text: fs.readFileSync(f, "utf8") }));
  const templatePath = path.join(
    REPO_ROOT,
    "src",
    ...TEMPLATE.split("/").slice(0),
  );
  const template: Scanned = {
    rel: TEMPLATE,
    text: fs.readFileSync(templatePath, "utf8"),
  };
  return { code, all: [...code, template] };
}

describe("simulation source scan: real tree", () => {
  const { code, all } = load();

  it("scans the simulation folder and the template, and skips tests and live/", () => {
    expect(code.some((f) => f.rel === POOL_PORT)).toBe(true);
    expect(code.some((f) => f.rel === "agents/simulation/rehearsal.ts")).toBe(
      true,
    );
    expect(all.some((f) => f.rel === TEMPLATE)).toBe(true);
    expect(code.some((f) => f.rel.includes("/__tests__/"))).toBe(false);
    expect(code.some((f) => f.rel.includes("/live/"))).toBe(false);
    expect(code.some((f) => /\.test\.ts$/.test(f.rel))).toBe(false);
  });

  it("no import from src/pipeline/", () => {
    const v = code.flatMap((f) =>
      findPipelineImports(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("pool-port.ts is the only file importing pool/* or the literature schemas", () => {
    const portHits = findPoolOrLiteratureSchemaImports(
      code.find((f) => f.rel === POOL_PORT)?.text ?? "",
    );
    expect(portHits.length).toBeGreaterThan(0);
    const v = code
      .filter((f) => f.rel !== POOL_PORT)
      .flatMap((f) =>
        findPoolOrLiteratureSchemaImports(f.text).map((h) => `${f.rel}: ${h}`),
      );
    expect(v).toEqual([]);
  });

  it("no vendor or model name outside config", () => {
    const factory = fs.readFileSync(
      path.join(AGENTS_DIR, "models", "factory.ts"),
      "utf8",
    );
    const keys = vendorKeys(factory);
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const names = [
      ...new Set([...keys, ...collectNameValues(parse(yamlText))]),
    ];
    expect(names.length).toBeGreaterThan(0);
    const v = all.flatMap((f) =>
      findWholeWords(blankModuleSpecifiers(f.text), names).map(
        (h) => `${f.rel}: ${h}`,
      ),
    );
    expect(v).toEqual([]);
  });

  it("no ?? or || on a simulation.* read", () => {
    const reads = code.flatMap((f) =>
      KEY_PREFIXES.some((p) => f.text.includes(p)) ? [f.rel] : [],
    );
    expect(reads).toContain("agents/simulation/rehearsal.ts");
    const v = code.flatMap((f) =>
      findConfigFallbacks(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no network or Supabase client creation at import time", () => {
    const v = code.flatMap((f) =>
      findImportTimeClients(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no Math.random", () => {
    const v = code.flatMap((f) =>
      findPatterns(blankComments(f.text), MATH_RANDOM).map(
        (h) => `${f.rel}: ${h}`,
      ),
    );
    expect(v).toEqual([]);
  });

  it("no human_responses", () => {
    const v = all.flatMap((f) =>
      findPatterns(f.text, HUMAN_RESPONSES).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no response_count, aggregate, catalog or respondent_feedback", () => {
    const v = all.flatMap((f) =>
      findPatterns(f.text, FORBIDDEN_TERMS).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it('no "validation", "validated" or "pilot" for the rehearsal', () => {
    const v = all.flatMap((f) =>
      findPatterns(f.text, VALIDATION_WORDS).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });
});

describe("simulation source scan: mechanisms on injected samples", () => {
  it("pipeline imports are flagged; comments and other folders are not", () => {
    expect(
      findPipelineImports(`import { a } from "../../pipeline/x";`),
    ).toHaveLength(1);
    expect(
      findPipelineImports(`import { A } from "@/pipeline/outcomes";`),
    ).toHaveLength(1);
    expect(findPipelineImports(`// from "@/pipeline/outcomes"`)).toEqual([]);
    expect(findPipelineImports(`import { a } from "../pool/x";`)).toEqual([]);
  });

  it("pool and literature schema imports are flagged; other literature files are not", () => {
    expect(
      findPoolOrLiteratureSchemaImports(`import { a } from "../pool/record";`),
    ).toHaveLength(1);
    expect(
      findPoolOrLiteratureSchemaImports(
        `import type { L } from "../literature/schemas";`,
      ),
    ).toHaveLength(1);
    expect(
      findPoolOrLiteratureSchemaImports(`export { x } from "../pool/schemas";`),
    ).toHaveLength(1);
    expect(
      findPoolOrLiteratureSchemaImports(
        `import { a } from "@/agents/pool/ids";`,
      ),
    ).toHaveLength(1);
    expect(
      findPoolOrLiteratureSchemaImports(`// from "../pool/record"`),
    ).toEqual([]);
    expect(
      findPoolOrLiteratureSchemaImports(
        `import { a } from "../literature/data-block";`,
      ),
    ).toEqual([]);
    expect(
      findPoolOrLiteratureSchemaImports(`import { a } from "./pool-port";`),
    ).toEqual([]);
  });

  it("config fallbacks are flagged for simulation.* keys; other keys and plain uses are not", () => {
    const bad = [
      `const a = get("procedure", "simulation.k", c) ?? 3;`,
      `const a = get("copy", "labels.simulation", c) || "";`,
      `const a = get("procedure", "simulation.k", c);\nuse(a ?? 1);`,
    ];
    for (const s of bad) expect(findConfigFallbacks(s), s).not.toEqual([]);
    const good = [
      `const t = get("procedure", "simulation.k", c);\n// x ?? y\nconst m = s === null ? null : s >= t;`,
      `const v = get("procedure", "other.k", c) ?? 1;`,
    ];
    for (const s of good) expect(findConfigFallbacks(s), s).toEqual([]);
  });

  it("import-time clients are flagged at top level only", () => {
    expect(
      findImportTimeClients(`const c = createClient(url, key);`),
    ).toHaveLength(1);
    expect(findImportTimeClients(`await fetch(u);`)).toHaveLength(1);
    expect(
      findImportTimeClients(
        `import { createClient } from "@supabase/supabase-js";`,
      ),
    ).toHaveLength(1);
    expect(
      findImportTimeClients(
        `import type { SupabaseClient } from "@supabase/supabase-js";`,
      ),
    ).toEqual([]);
    expect(
      findImportTimeClients(`function f() {\n  return createClient(u, k);\n}`),
    ).toEqual([]);
  });

  it("term patterns match", () => {
    expect(findPatterns("x = Math.random()", MATH_RANDOM)).toHaveLength(1);
    expect(findPatterns("x = Math.floor(1)", MATH_RANDOM)).toEqual([]);
    expect(findPatterns("from human_responses", HUMAN_RESPONSES)).toHaveLength(
      1,
    );
    expect(findPatterns("const Catalog = 1", FORBIDDEN_TERMS)).toHaveLength(1);
    expect(findPatterns("aggregated", FORBIDDEN_TERMS)).toHaveLength(1);
    expect(findPatterns("response_count", FORBIDDEN_TERMS)).toHaveLength(1);
    expect(findPatterns("a pilot study", VALIDATION_WORDS)).toHaveLength(1);
    expect(findPatterns("Validated", VALIDATION_WORDS)).toHaveLength(1);
    expect(findPatterns("invalidated_flag", VALIDATION_WORDS)).toEqual([]);
  });
});
