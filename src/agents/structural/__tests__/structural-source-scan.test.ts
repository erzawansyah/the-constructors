/**
 * Source scan of the structural screening code (structural-and-rehearsal
 * task 7.5; FR-STRUCT-06, FR-STRUCT-18, FR-STRUCT-37, FR-STRUCT-38).
 *
 * Scans `src/agents/structural/**` (without `__tests__/` and `live/`),
 * `src/lib/r-service/**` and `src/lib/embeddings/**` (without `__tests__/`).
 * Rules:
 * - no import from `src/pipeline/` (same rule as the content panel);
 * - no vendor or model name, except vendor keys and vendor SDK imports in the
 *   one adapter map file `src/lib/embeddings/providers.ts` (OD-SS-7);
 * - no `??` or `||` on a `structural_screening.*`, `embedding.*` or
 *   `r_service.*` read;
 * - no network or Supabase client creation at import time;
 * - no `cfi`, `rmsea`, `srmr` and no "factor analysis". The one allowance is
 *   the field names of the `/cfa` response in `src/lib/r-service/schemas.ts`,
 *   which mirror `r-service/CONTRACT.md`; the structural stage never reads
 *   them (they are printed for the simulation report, never judged);
 * - no `human_responses`;
 * - no `Math.random`.
 *
 * The agents-source-scan keeps no folder list for these rules (it scans all of
 * `src/`), so there is nothing to register there.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// Helpers follow `src/agents/content-panel/__tests__/content-panel-source-scan.test.ts`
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

const KEY_PREFIXES = ["structural_screening.", "embedding.", "r_service."];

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

const FIT_INDEX = /(?<![\w-])(?:cfi|rmsea|srmr)(?![\w-])/i;
const FACTOR_ANALYSIS = /factor[\s]+analysis/i;
const HUMAN_RESPONSES = /human_responses/;
const MATH_RANDOM = /Math\s*\.\s*random/;

function vendorKeys(factoryText: string): string[] {
  const start = factoryText.indexOf("const VENDOR_KEY_MAP = {");
  const end = factoryText.indexOf("} as const satisfies", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return [...factoryText.slice(start, end).matchAll(/^ {2}(\w+): \{/gm)].map(
    (m) => m[1] as string,
  );
}

const STRUCTURAL_DIR = fileURLToPath(new URL("..", import.meta.url));
const AGENTS_DIR = path.resolve(STRUCTURAL_DIR, "..");
const REPO_ROOT = path.resolve(AGENTS_DIR, "..", "..");
const LIB_DIR = path.join(REPO_ROOT, "src", "lib");

const PROVIDERS = "lib/embeddings/providers.ts";
const FIT_ALLOWED = "lib/r-service/schemas.ts";

interface Scanned {
  /** Path relative to `src/`, forward slashes. */
  readonly rel: string;
  readonly text: string;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "__tests__" || e.name === "live") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.isFile()) out.push(full);
  }
  return out;
}

function load(): Scanned[] {
  const roots = [
    STRUCTURAL_DIR,
    path.join(LIB_DIR, "r-service"),
    path.join(LIB_DIR, "embeddings"),
  ];
  return roots.flatMap((root) =>
    walk(root)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => ({
        rel: path
          .relative(path.join(REPO_ROOT, "src"), f)
          .split(path.sep)
          .join("/"),
        text: fs.readFileSync(f, "utf8"),
      })),
  );
}

describe("structural source scan: real tree", () => {
  const files = load();

  it("scans the three folders and skips tests and live/", () => {
    for (const prefix of [
      "agents/structural/",
      "lib/r-service/",
      "lib/embeddings/",
    ])
      expect(
        files.some((f) => f.rel.startsWith(prefix)),
        prefix,
      ).toBe(true);
    expect(files.some((f) => f.rel.includes("/__tests__/"))).toBe(false);
    expect(files.some((f) => f.rel.includes("/live/"))).toBe(false);
    expect(files.some((f) => f.rel === PROVIDERS)).toBe(true);
    expect(files.some((f) => f.rel === FIT_ALLOWED)).toBe(true);
  });

  it("no import from src/pipeline/", () => {
    const v = files.flatMap((f) =>
      findPipelineImports(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no vendor or model name outside the adapter map file; providers.ts holds vendor keys only", () => {
    const factory = fs.readFileSync(
      path.join(AGENTS_DIR, "models", "factory.ts"),
      "utf8",
    );
    const keys = vendorKeys(factory);
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const all = [...new Set([...keys, ...collectNameValues(parse(yamlText))])];
    expect(all.length).toBeGreaterThan(0);
    const v = files.flatMap((f) => {
      const names =
        f.rel === PROVIDERS ? all.filter((n) => !keys.includes(n)) : all;
      return findWholeWords(blankModuleSpecifiers(f.text), names).map(
        (h) => `${f.rel}: ${h}`,
      );
    });
    expect(v).toEqual([]);
  });

  it("no ?? or || on a structural_screening.*, embedding.* or r_service.* read", () => {
    const v = files.flatMap((f) =>
      findConfigFallbacks(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no network or Supabase client creation at import time", () => {
    const v = files.flatMap((f) =>
      findImportTimeClients(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no cfi, rmsea or srmr (only the /cfa response fields in r-service/schemas.ts)", () => {
    const v = files
      .filter((f) => f.rel !== FIT_ALLOWED)
      .flatMap((f) =>
        findPatterns(f.text, FIT_INDEX).map((h) => `${f.rel}: ${h}`),
      );
    expect(v).toEqual([]);
  });

  it('no "factor analysis"', () => {
    const v = files.flatMap((f) =>
      findPatterns(f.text, FACTOR_ANALYSIS).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no reference to human_responses", () => {
    const v = files.flatMap((f) =>
      findPatterns(f.text, HUMAN_RESPONSES).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no Math.random", () => {
    const v = files.flatMap((f) =>
      findPatterns(blankComments(f.text), MATH_RANDOM).map(
        (h) => `${f.rel}: ${h}`,
      ),
    );
    expect(v).toEqual([]);
  });
});

describe("structural source scan: mechanisms on injected samples", () => {
  it("pipeline imports are flagged, including a type-only failure-class import", () => {
    expect(
      findPipelineImports(`import { a } from "../../pipeline/x";`),
    ).toHaveLength(1);
    expect(
      findPipelineImports(`import { A } from "@/pipeline/outcomes";`),
    ).toHaveLength(1);
    expect(findPipelineImports(`// from "@/pipeline/outcomes"`)).toEqual([]);
    expect(findPipelineImports(`import { a } from "../pool/x";`)).toEqual([]);
  });

  it("config fallbacks are flagged for all three prefixes; spreads, comparisons and other keys are not", () => {
    const bad = [
      `const a = get("procedure", "structural_screening.k", c) ?? 3;`,
      `const a = get("model", "embedding.k", c) || 3;`,
      `const a = get("runtime", "r_service.k", c);\nuse(a ?? 1);`,
      `const a = [...get("procedure", "structural_screening.k", c) ?? []];`,
    ];
    for (const s of bad) expect(findConfigFallbacks(s), s).not.toEqual([]);
    const good = [
      `const a = [...get("procedure", "structural_screening.k", c)];`,
      `const t = get("model", "embedding.k", c);\n// x ?? y\nconst m = s === null ? null : s >= t;`,
      `const id = ctx.stageResultId ?? null;`,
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
      findImportTimeClients(`function f() {\n  return createClient(u, k);\n}`),
    ).toEqual([]);
  });

  it("fit-index, factor-analysis, human_responses and Math.random patterns match", () => {
    expect(findPatterns("rmsea: 1", FIT_INDEX)).toHaveLength(1);
    expect(findPatterns("const CFI = 1", FIT_INDEX)).toHaveLength(1);
    expect(findPatterns("cfi_ok", FIT_INDEX)).toEqual([]);
    expect(findPatterns("Factor  Analysis", FACTOR_ANALYSIS)).toHaveLength(1);
    expect(findPatterns("from human_responses", HUMAN_RESPONSES)).toHaveLength(
      1,
    );
    expect(findPatterns("x = Math.random()", MATH_RANDOM)).toHaveLength(1);
    expect(findPatterns("x = Math.floor(1)", MATH_RANDOM)).toEqual([]);
  });
});
