/**
 * Source scan of the Content_Panel (content-panel task 6.5; FR-PANEL-02,
 * FR-PANEL-38).
 *
 * Scans `src/agents/content-panel/**` without `__tests__/` and `live/`, and the
 * two `content_panel_*.md` templates. Rules:
 * - no import from `src/pipeline/`;
 * - only `pool-port.ts` imports `src/agents/pool/*`;
 * - no vendor or model name (vendor keys come from the factory source, model
 *   names from `model-config.yaml`; none is written here);
 * - no `??` or `||` on a `content_panel.*` read;
 * - no network or Supabase client creation at import time;
 * - no phrase "content validity".
 *
 * Comparisons such as the `>=` marked TODO(owner) in `panel.ts` are not
 * fallbacks and are not flagged.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// The helpers below follow `src/agents/__tests__/agents-source-scan.test.ts`
// (a test file is not imported, because that would run its suites again).
function blankComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(
      /(^|[^:"'`\\])\/\/[^\n]*/g,
      (m, p1: string) => p1 + " ".repeat(m.length - p1.length),
    );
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

const PANEL_DIR = fileURLToPath(new URL("..", import.meta.url));
const AGENTS_DIR = path.resolve(PANEL_DIR, "..");
const REPO_ROOT = path.resolve(AGENTS_DIR, "..", "..");
const PROMPTS_DIR = path.join(AGENTS_DIR, "prompts");
const PORT = "pool-port.ts";

interface Scanned {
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

function load(): { code: Scanned[]; templates: Scanned[] } {
  const code = walk(PANEL_DIR)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({
      rel: path.relative(PANEL_DIR, f).split(path.sep).join("/"),
      text: fs.readFileSync(f, "utf8"),
    }));
  const templates = fs
    .readdirSync(PROMPTS_DIR)
    .filter((n) => /^content_panel_.*\.md$/.test(n))
    .map((n) => ({
      rel: `prompts/${n}`,
      text: fs.readFileSync(path.join(PROMPTS_DIR, n), "utf8"),
    }));
  return { code, templates };
}

function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split("\n").length;
}

/** Lines that import from `src/agents/pool/` (relative specifier), comments skipped. */
function findPoolImports(text: string): string[] {
  const re =
    /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'](?:\.\.?\/)+(?:agents\/)?pool\//;
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/** A `get(` read of a `content_panel.*` key whose statement uses `??` or `||`, or whose variable gets one later. */
function findContentPanelFallbacks(source: string): string[] {
  const code = blankComments(source);
  const hits: string[] = [];
  for (const m of code.matchAll(/(?<![.\w$])get\s*\(/g)) {
    const offset = m.index as number;
    let start = offset;
    while (start > 0 && !";{}".includes(code[start - 1] as string)) start--;
    let end = code.indexOf(";", offset);
    if (end === -1) end = code.length;
    const statement = code.slice(start, end);
    if (!statement.includes("content_panel.")) continue;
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

function findContentValidity(text: string): string[] {
  const hits: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (/content[\s_-]+validity/i.test(line))
      hits.push(`line ${i + 1} ${line.trim()}`);
  });
  return hits;
}

function vendorKeys(): string[] {
  const factory = fs.readFileSync(
    path.join(AGENTS_DIR, "models", "factory.ts"),
    "utf8",
  );
  const start = factory.indexOf("const VENDOR_KEY_MAP = {");
  const end = factory.indexOf("} as const satisfies", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return [...factory.slice(start, end).matchAll(/^ {2}(\w+): \{/gm)].map(
    (m) => m[1] as string,
  );
}

describe("content-panel source scan: real tree", () => {
  const { code, templates } = load();
  const all = [...code, ...templates];

  it("scans the panel files and both templates, and skips tests and live/", () => {
    expect(code.length).toBeGreaterThan(5);
    expect(code.some((f) => f.rel === PORT)).toBe(true);
    expect(code.some((f) => f.rel.startsWith("__tests__/"))).toBe(false);
    expect(code.some((f) => f.rel.startsWith("live/"))).toBe(false);
    expect(templates.map((t) => t.rel).sort()).toEqual([
      "prompts/content_panel_distinctiveness.md",
      "prompts/content_panel_relevance.md",
    ]);
  });

  it("no import from src/pipeline/", () => {
    const v = code.flatMap((f) =>
      findPipelineImports(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("only pool-port.ts imports src/agents/pool/*", () => {
    const importers = code
      .filter((f) => findPoolImports(f.text).length > 0)
      .map((f) => f.rel);
    expect(importers).toEqual([PORT]);
  });

  it("no vendor key or model-config name in any panel file or template", () => {
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const names = [...vendorKeys(), ...collectNameValues(parse(yamlText))];
    expect(names.length).toBeGreaterThan(0);
    const v = all.flatMap((f) =>
      findWholeWords(
        f.text.replace(/from\s+["'][^"']*["']/g, (m) =>
          m.replace(/[^\n]/g, " "),
        ),
        names,
      ).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no ?? or || on a content_panel.* read", () => {
    const v = code.flatMap((f) =>
      findContentPanelFallbacks(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it("no network or Supabase client creation at import time", () => {
    const v = code.flatMap((f) =>
      findImportTimeClients(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });

  it('no phrase "content validity"', () => {
    const v = all.flatMap((f) =>
      findContentValidity(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(v).toEqual([]);
  });
});

describe("content-panel source scan: mechanisms on injected samples", () => {
  it("pool imports are flagged; the port import is not", () => {
    expect(findPoolImports(`import { a } from "../pool/ids";`)).toHaveLength(1);
    expect(
      findPoolImports(`export type { A } from "../pool/coverage";`),
    ).toHaveLength(1);
    expect(findPoolImports(`import { a } from "./pool-port";`)).toEqual([]);
    expect(findPoolImports(`// from "../pool/ids"`)).toEqual([]);
  });

  it("pipeline imports are flagged", () => {
    expect(
      findPipelineImports(`import { a } from "../../pipeline/x";`),
    ).toHaveLength(1);
  });

  it("content_panel fallbacks are flagged; comparisons and TODO comments are not", () => {
    const bad = [
      `const a = get("procedure", "content_panel.k", c) ?? 3;`,
      `const a = get("procedure", "content_panel.k", c) || 3;`,
      `const a = get("procedure", "content_panel.k", c);\nuse(a ?? 1);`,
    ];
    for (const s of bad)
      expect(findContentPanelFallbacks(s), s).not.toEqual([]);
    const good = [
      `const t = get("procedure", "content_panel.k", c);\n// TODO(owner): x ?? y\nconst m = s === null ? null : s >= t;`,
      `const id = ctx.stageResultId ?? null;`,
    ];
    for (const s of good) expect(findContentPanelFallbacks(s), s).toEqual([]);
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

  it('"content validity" is flagged in any case and spacing', () => {
    expect(findContentValidity("shows Content  Validity")).toHaveLength(1);
    expect(findContentValidity("content validation")).toEqual([]);
  });
});
