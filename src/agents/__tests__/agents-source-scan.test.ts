/**
 * Source scan of `src/agents/` (agent-foundation Requirements 2.1, 2.9, 2.10,
 * 12.1 to 12.5, 15.3, 17.5, 17.7).
 *
 * Scans every file under `src/agents/` except `__tests__/` (tests may name
 * fixtures and forbidden forms to prove the scanners work). Rules:
 * - no explicit `any` (the four forms of `src/lib/config/__tests__/no-any.test.ts`);
 * - no Supported_Vendor_Key as a whole word outside `models/factory.ts`;
 * - no committed `vendor` / `model` / `provider` value of `model-config.yaml`
 *   in any file (all values are null today, so the mechanism is also proven on
 *   an injected sample set);
 * - no `??`, `||` or default parameter in an expression that reads `get(`,
 *   `getByPath(`, `getJudges(` or `structured_output_attempts`;
 * - no `.kiro` or `notes` path and no `SUPABASE_SECRET_KEY`;
 * - only `models/factory.ts` imports `@strands-agents/sdk/models/`;
 * - only `structured/structured-call.ts` and `structured/tool-loop-call.ts` construct `Agent` or pass
 *   `structuredOutputSchema` to `invoke(`.
 *
 * Patterns are assembled from parts so this file never contains a form that
 * another scan rejects. Vendor keys are read from the factory source, so no
 * vendor name is written here.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const AGENTS_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = path.resolve(AGENTS_DIR, "..", "..");
const FACTORY = "models/factory.ts";
const STRUCTURED_CALL = "structured/structured-call.ts";
const TOOL_LOOP_CALL = "structured/tool-loop-call.ts";

interface SourceFile {
  /** Path relative to `src/agents/`, with forward slashes. */
  readonly rel: string;
  readonly text: string;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function loadFiles(): SourceFile[] {
  return listFiles(AGENTS_DIR).map((full) => ({
    rel: path.relative(AGENTS_DIR, full).split(path.sep).join("/"),
    text: fs.readFileSync(full, "utf8"),
  }));
}

/** Replaces comments with spaces of the same length (newlines kept) so offsets stay valid. */
export function blankComments(text: string): string {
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---- Rule 12.1: no explicit any ------------------------------------------

const KW = ["a", "n", "y"].join("");
const ANY_FORMS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: `: ${KW}`, pattern: new RegExp(`:\\s*${KW}\\b`) },
  { label: `as ${KW}`, pattern: new RegExp(`\\bas\\s+${KW}\\b`) },
  { label: `<${KW}>`, pattern: new RegExp(`<\\s*${KW}\\s*>`) },
  { label: `${KW}[]`, pattern: new RegExp(`\\b${KW}\\s*\\[\\s*\\]`) },
];

export function findExplicitAny(text: string): string[] {
  const hits: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const { label, pattern } of ANY_FORMS) {
      if (pattern.test(line))
        hits.push(`line ${i + 1} [${label}] ${line.trim()}`);
    }
  });
  return hits;
}

// ---- Rules 12.2 / 12.3: names as whole words ------------------------------

export function findWholeWords(
  text: string,
  words: readonly string[],
): string[] {
  const hits: string[] = [];
  for (const word of words) {
    const re = new RegExp(`(?<![\\w-])${escapeRegExp(word)}(?![\\w-])`, "i");
    text.split(/\r?\n/).forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} [${word}] ${line.trim()}`);
    });
  }
  return hits;
}

function vendorKeysFromFactory(factoryText: string): string[] {
  const start = factoryText.indexOf("const VENDOR_KEY_MAP = {");
  const end = factoryText.indexOf("} as const satisfies", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const body = factoryText.slice(start, end);
  return [...body.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1] as string);
}

const NAME_KEYS: ReadonlySet<string> = new Set(["vendor", "model", "provider"]);

/** String values of `vendor` / `model` / `provider` keys anywhere in a parsed YAML tree. */
export function collectNameValues(
  node: unknown,
  out: Set<string> = new Set(),
): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) collectNameValues(item, out);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (
        NAME_KEYS.has(key) &&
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

// ---- Rules 12.4 / 17.5: no fallback on config reads -----------------------

const READ_CALL =
  /(?<![.\w$])(?:get|getByPath|getJudges)\s*\(|structured_output_attempts|STRUCTURED_OUTPUT_ATTEMPTS_KEY/g;

/** Offsets of the statement around `offset`: from the previous `;`, `{` or `}` to the next `;`. */
function statementAround(
  code: string,
  offset: number,
): { start: number; end: number } {
  let start = offset;
  while (start > 0 && !";{}".includes(code[start - 1] as string)) start--;
  let end = code.indexOf(";", offset);
  if (end === -1) end = code.length;
  return { start, end };
}

export function findConfigReadFallbacks(source: string): string[] {
  const code = blankComments(source);
  const hits: string[] = [];
  for (const m of code.matchAll(READ_CALL)) {
    const offset = m.index as number;
    const { start, end } = statementAround(code, offset);
    const statement = code.slice(start, end);
    const where = `line ${lineOf(code, offset)} [${m[0].trim()}]`;
    if (/\?\?|\|\|/.test(statement))
      hits.push(`${where} ?? or || in statement: ${statement.trim()}`);
    // Default parameter: the read call is the default value inside an open parameter list.
    const before = code.slice(start, offset);
    const opens =
      (before.match(/\(/g) ?? []).length - (before.match(/\)/g) ?? []).length;
    if (opens > 0 && /[^=!<>]=\s*$/.test(before) && !/=>\s*$/.test(before)) {
      hits.push(`${where} default parameter: ${statement.trim()}`);
    }
    // A variable that receives the read must not get a fallback later in the file.
    const decl = /(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*$/.exec(
      before.replace(/\s+/g, " "),
    );
    if (decl) {
      const name = escapeRegExp(decl[1] as string);
      const use = new RegExp(
        `\\b${name}\\s*(?:\\?\\?|\\|\\|)|(?:\\?\\?|\\|\\|)\\s*${name}\\b`,
      ).exec(code);
      if (use)
        hits.push(
          `${where} fallback on '${decl[1]}' at line ${lineOf(code, use.index)}`,
        );
    }
  }
  return hits;
}

// ---- Rules 2.1 / 17.7 -----------------------------------------------------

const SDK_PROVIDER_IMPORT = /["']@strands-agents\/sdk\/models\//;
const AGENT_CONSTRUCTION = /\bnew\s+Agent\s*\(/;
const STRUCTURED_INVOKE = /\.invoke\s*\([^;]*structuredOutputSchema/;

// ---- Rules 12.5 / 15.3 ----------------------------------------------------

const FORBIDDEN_PATHS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: ".kiro", pattern: /(?<![\w])\.kiro\b/ },
  { label: "notes path", pattern: /(?:^|["'`/\\(])notes[/\\]/ },
  { label: "SUPABASE_SECRET_KEY", pattern: /SUPABASE_SECRET_KEY/ },
];

// ---- Requirements 1.9 / 1.16 ----------------------------------------------

const SRC_DIR = path.resolve(AGENTS_DIR, "..");
const RESET_NAME = "resetRejectedPairsForTests";

function listAllFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listAllFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** A test file lives in a `__tests__` folder or has a `.test.` / `.spec.` name. */
export function isTestFile(rel: string): boolean {
  return /(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.[tj]sx?$/.test(rel);
}

/** Lines that call the reset function; the declaration `function <name>(` is not a call. */
export function findResetCalls(text: string): string[] {
  const hits: string[] = [];
  const re = new RegExp(`(?<!function\\s)\\b${RESET_NAME}\\s*\\(`);
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/**
 * Blanks the VENDOR_KEY_MAP body (the one place a vendor key spelling is
 * allowed) and the module specifier of imports (the SDK fixes the provider
 * subpath name). Offsets and newlines are kept.
 */
export function blankVendorKeyMapAndImports(factoryText: string): string {
  const start = factoryText.indexOf("const VENDOR_KEY_MAP = {");
  const end = factoryText.indexOf("} as const satisfies", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const blank = (m: string): string => m.replace(/[^\n]/g, " ");
  const withoutBody =
    factoryText.slice(0, start) +
    blank(factoryText.slice(start, end)) +
    factoryText.slice(end);
  return withoutBody.replace(/from\s+["'][^"']*["']/g, blank);
}

describe("src/agents source scan: real tree", () => {
  const files = loadFiles();
  const factory = files.find((f) => f.rel === FACTORY);

  it("scans a non-trivial set of files and excludes __tests__", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(factory).toBeDefined();
    expect(files.some((f) => f.rel.startsWith("__tests__/"))).toBe(false);
    expect(files.some((f) => f.rel === STRUCTURED_CALL)).toBe(true);
  });

  it("12.1: no explicit any in any .ts file", () => {
    const violations = files
      .filter((f) => f.rel.endsWith(".ts"))
      // Comments are blanked: prose such as "Step 6: any other error" is not a type.
      .flatMap((f) =>
        findExplicitAny(blankComments(f.text)).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("12.2: no Supported_Vendor_Key as a whole word outside models/factory.ts", () => {
    const keys = vendorKeysFromFactory((factory as SourceFile).text);
    expect(keys.length).toBeGreaterThanOrEqual(1);
    const violations = files
      .filter((f) => f.rel !== FACTORY)
      .flatMap((f) =>
        findWholeWords(f.text, keys).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("12.3: no committed model-config.yaml model id or vendor value in any file (vendor keys allowed only in the VENDOR_KEY_MAP body)", () => {
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const values = [...collectNameValues(parse(yamlText))];
    const violations = files.flatMap((f) =>
      findWholeWords(
        f.rel === FACTORY ? blankVendorKeyMapAndImports(f.text) : f.text,
        values,
      ).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("1.9: resetRejectedPairsForTests is called only from test files", () => {
    const violations = listAllFiles(SRC_DIR)
      .filter((full) => full.endsWith(".ts") || full.endsWith(".tsx"))
      .map((full) => ({
        rel: path.relative(SRC_DIR, full).split(path.sep).join("/"),
        text: fs.readFileSync(full, "utf8"),
      }))
      .filter((f) => !isTestFile(f.rel))
      .flatMap((f) => findResetCalls(f.text).map((h) => `${f.rel}: ${h}`));
    expect(violations).toEqual([]);
  });

  it("12.4 / 17.5: no ??, || or default parameter on config reads", () => {
    const violations = files
      .filter((f) => f.rel.endsWith(".ts"))
      .flatMap((f) =>
        findConfigReadFallbacks(f.text).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("12.5 / 15.3: no .kiro or notes path and no SUPABASE_SECRET_KEY in code", () => {
    const violations: string[] = [];
    for (const f of files.filter((x) => x.rel.endsWith(".ts"))) {
      const code = blankComments(f.text);
      for (const { label, pattern } of FORBIDDEN_PATHS) {
        const m = pattern.exec(code);
        if (m) violations.push(`${f.rel}:${lineOf(code, m.index)} [${label}]`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("2.1: only models/factory.ts imports @strands-agents/sdk/models/", () => {
    const importers = files
      .filter((f) => SDK_PROVIDER_IMPORT.test(blankComments(f.text)))
      .map((f) => f.rel);
    expect(importers).toEqual([FACTORY]);
  });

  it("17.7: only structured/structured-call.ts and structured/tool-loop-call.ts construct Agent or passes structuredOutputSchema to invoke(", () => {
    const constructors = files
      .filter((f) => AGENT_CONSTRUCTION.test(blankComments(f.text)))
      .map((f) => f.rel);
    const invokers = files
      .filter((f) => STRUCTURED_INVOKE.test(blankComments(f.text)))
      .map((f) => f.rel);
    expect([...constructors].sort()).toEqual([STRUCTURED_CALL, TOOL_LOOP_CALL]);
    expect([...invokers].sort()).toEqual([STRUCTURED_CALL, TOOL_LOOP_CALL]);
  });
});

// ---- interviewer-agent Requirements 7.11, 9.5, 9.7, 11.15 ------------------

const INTERVIEWER_DIR = "interviewer/";
const LIVE_MAIN = "src/agents/interviewer/live/main.ts";
const INTERVIEWER_TABLE_NAMES = [
  "agent_decisions",
  "scales",
  "validity_tier",
] as const;

/** Lines that call `runStructuredCall(` (declarations and imports excluded). */
export function findRunStructuredCalls(text: string): string[] {
  const hits: string[] = [];
  const re = /(?<![\w.])runStructuredCall\s*\(/;
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line) && !/function\s+runStructuredCall/.test(line))
        hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/** Lines that name `agent_decisions`, `scales` or `validity_tier` as a whole word (comments skipped). */
export function findInterviewerTableNames(text: string): string[] {
  const re = new RegExp(
    `(?<![\\w-])(?:${INTERVIEWER_TABLE_NAMES.join("|")})(?![\\w-])`,
  );
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

describe("src/agents/interviewer source scan", () => {
  const files = loadFiles().filter((f) => f.rel.startsWith(INTERVIEWER_DIR));

  it("scans the interviewer files", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("9.5: runStructuredCall is not called under src/agents/interviewer/ (only runTracedStructuredCall)", () => {
    const violations = files
      .filter((f) => f.rel.endsWith(".ts"))
      .flatMap((f) =>
        findRunStructuredCalls(f.text).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("7.11 / 9.7: no interviewer file writes agent_decisions, scales or validity_tier", () => {
    const violations = files
      .filter((f) => f.rel.endsWith(".ts"))
      .flatMap((f) =>
        findInterviewerTableNames(f.text).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("11.15: no test or hook file references src/agents/interviewer/live/main.ts", () => {
    const candidates = [
      ...listAllFiles(SRC_DIR).map((full) => path.relative(REPO_ROOT, full)),
      ...(fs.existsSync(path.join(REPO_ROOT, ".kiro", "hooks"))
        ? listAllFiles(path.join(REPO_ROOT, ".kiro", "hooks")).map((full) =>
            path.relative(REPO_ROOT, full),
          )
        : []),
    ]
      .map((rel) => rel.split(path.sep).join("/"))
      .filter((rel) => rel.startsWith(".kiro/hooks/") || isTestFile(rel))
      // This scan names the path to forbid it.
      .filter(
        (rel) => rel !== "src/agents/__tests__/agents-source-scan.test.ts",
      );
    const violations = candidates.filter((rel) =>
      fs.readFileSync(path.join(REPO_ROOT, rel), "utf8").includes(LIVE_MAIN),
    );
    expect(violations).toEqual([]);
  });

  it("mechanisms: the call and table scans flag samples and skip lookalikes", () => {
    expect(findRunStructuredCalls("await runStructuredCall({})")).toHaveLength(
      1,
    );
    expect(findRunStructuredCalls("await runTracedStructuredCall({})")).toEqual(
      [],
    );
    expect(findRunStructuredCalls("// runStructuredCall({})")).toEqual([]);
    expect(findInterviewerTableNames(`from("scales")`)).toHaveLength(1);
    expect(findInterviewerTableNames("const validity_tier = 1;")).toHaveLength(
      1,
    );
    expect(
      findInterviewerTableNames("const scaleCount = 1; // scales"),
    ).toEqual([]);
  });
});

describe("src/agents source scan: mechanisms on injected samples", () => {
  it("any: catches the four forms and skips lookalikes", () => {
    for (const line of [
      `let x: ${KW} = 1;`,
      `y as ${KW}`,
      `Array<${KW}>`,
      `const z: ${KW}[] = [];`,
    ]) {
      expect(findExplicitAny(line), line).not.toEqual([]);
    }
    for (const line of ["const company = 1;", "anyOf: string", "x: unknown"]) {
      expect(findExplicitAny(line), line).toEqual([]);
    }
  });

  it("whole-word names: matches case-insensitively, skips substrings and hyphenated words", () => {
    expect(findWholeWords("use Zzvendor here", ["zzvendor"])).toHaveLength(1);
    expect(findWholeWords("zzvendors and my-zzvendor", ["zzvendor"])).toEqual(
      [],
    );
  });

  it("collectNameValues reads vendor/model/provider strings and ignores null and other keys", () => {
    const tree = parse(
      [
        "stages:",
        "  a: { vendor: zzvendor, model: zzmodel-1, temperature: 0.1 }",
        "  b: { vendor: null, model: '' }",
        "judges:",
        "  - { vendor: zzvendor2, model: zzmodel-2 }",
        "embedding: { provider: zzprovider, model: zzmodel-3 }",
        "other: { name: zzignored }",
      ].join("\n"),
    );
    expect([...collectNameValues(tree)].sort()).toEqual(
      [
        "zzmodel-1",
        "zzmodel-2",
        "zzmodel-3",
        "zzprovider",
        "zzvendor",
        "zzvendor2",
      ].sort(),
    );
    const sample = "const m = 'zzmodel-2'; // x";
    expect(findWholeWords(sample, [...collectNameValues(tree)])).toHaveLength(
      1,
    );
  });

  it("config-read fallbacks: flags ??, ||, default parameters and later fallbacks; accepts plain reads", () => {
    const bad = [
      `const a = get("model", "k") ?? 3;`,
      `const a = get("model", "k") || 3;`,
      `const a = x || getByPath("model", "k");`,
      `const a = (getJudges(o) ?? []);`,
      `const n = get("model", "structured_output_attempts", c) ?? 1;`,
      `function f(n = get("model", "k")) { return n; }`,
      `const n = get("model", "k");\nuse(n || 2);`,
      `const a = x ?? STRUCTURED_OUTPUT_ATTEMPTS_KEY;`,
    ];
    for (const src of bad)
      expect(findConfigReadFallbacks(src), src).not.toEqual([]);
    const good = [
      `const a = get("model", "k", c);\nuse(a);`,
      `const m = byPair.get(key) ?? [];`,
      `// get("x") ?? 1\nconst a = get("model", "k");`,
      `const k = STRUCTURED_OUTPUT_ATTEMPTS_KEY;\nuse(k);`,
    ];
    for (const src of good)
      expect(findConfigReadFallbacks(src), src).toEqual([]);
  });

  it("1.9 / 1.16 helpers: reset calls and vendor-map blanking behave", () => {
    expect(findResetCalls(`${RESET_NAME}();`)).toHaveLength(1);
    expect(findResetCalls(`export function ${RESET_NAME}(): void {}`)).toEqual(
      [],
    );
    expect(findResetCalls(`// ${RESET_NAME}()`)).toEqual([]);
    expect(isTestFile("decision/__tests__/a.ts")).toBe(true);
    expect(isTestFile("x/a.test.ts")).toBe(true);
    expect(isTestFile("decision/decide.ts")).toBe(false);
    const factory = [
      `import { M } from "@x/zzvendor";`,
      "const VENDOR_KEY_MAP = {",
      "  zzvendor: { k: 1 },",
      "} as const satisfies Record<string, unknown>;",
      "const other = 'zzvendor';",
    ].join("\n");
    const hits = findWholeWords(blankVendorKeyMapAndImports(factory), [
      "zzvendor",
    ]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain("line 5");
  });

  it("agent-construction and provider-import patterns match what they should", () => {
    expect(AGENT_CONSTRUCTION.test("const a = new Agent({ })")).toBe(true);
    expect(AGENT_CONSTRUCTION.test("new MyAgent()")).toBe(false);
    expect(
      STRUCTURED_INVOKE.test(
        "await a.invoke(i, {\n structuredOutputSchema: s })",
      ),
    ).toBe(true);
    expect(
      STRUCTURED_INVOKE.test("a.invoke(i);\nconst structuredOutputSchema = 1;"),
    ).toBe(false);
    expect(
      SDK_PROVIDER_IMPORT.test(`from "@strands-agents/sdk/models/x"`),
    ).toBe(true);
    expect(SDK_PROVIDER_IMPORT.test(`from "@strands-agents/sdk"`)).toBe(false);
    expect(
      FORBIDDEN_PATHS.every(
        ({ pattern }) => !pattern.test("const notes = 1; snotes/"),
      ),
    ).toBe(true);
    expect(FORBIDDEN_PATHS[0]?.pattern.test(`path.join(".kiro", "x")`)).toBe(
      true,
    );
    expect(FORBIDDEN_PATHS[1]?.pattern.test(`"notes/PRD.md"`)).toBe(true);
  });
});

// ---- literature-agent Requirements 1.5, 2.16, 9.8, 15.7, 15.12 -------------

const LITERATURE_DIR = "literature/";
const LITERATURE_LIVE_MAIN = "src/agents/literature/live/main.ts";
const LIMITER_RESET_NAME = "resetLimitersForTests";
const CATALOG_RPC = "upsert_external_scale";
const SELF_SCAN = "src/agents/__tests__/agents-source-scan.test.ts";

/** DOI shape: `10.` + 4 to 9 digits + `/` + suffix. */
const DOI_PATTERN = /\b10\.\d{4,9}\/[^\s"'`<>)]+/;
/** Author-year citation shape: `Name et al. (2019)`, `Name and Name, 2019`, `Name (2019)`. */
const AUTHOR_YEAR_PATTERN =
  /\b[A-Z][a-z]+(?:\s+et\s+al\.?,?\s*\(?|\s+(?:and|&)\s+[A-Z][a-z]+,?\s*\(?|\s*\()(?:19|20)\d{2}\b/;
const LITERATURE_FORBIDDEN_NAMES = ["validity_tier", "scale_id"] as const;
/** The app-built `scales` table as a data target: `.from("scales")`, or a SQL write verb followed by it. */
const SCALES_TABLE_TARGET =
  /\.from\s*\(\s*["'`](?:public\.)?scales["'`]|\b(?:insert\s+into|update|delete\s+from|upsert\s+into)\s+(?:public\.)?scales\b/i;

/** Lines that target the `scales` table (comments skipped). */
export function findScalesTableTargets(text: string): string[] {
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (SCALES_TABLE_TARGET.test(line))
        hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

function srcRel(full: string): string {
  return path.relative(SRC_DIR, full).split(path.sep).join("/");
}

/** Non-test source files under `src/` (.ts, .tsx, .md) as `{ rel, text }`, `rel` relative to `src/`. */
function loadSrcNonTest(): SourceFile[] {
  return listAllFiles(SRC_DIR)
    .map((full) => ({ rel: srcRel(full), full }))
    .filter(({ rel }) => /\.(ts|tsx|md)$/.test(rel) && !isTestFile(rel))
    .map(({ rel, full }) => ({ rel, text: fs.readFileSync(full, "utf8") }));
}

/** Replaces module specifiers (`from "x"`) with spaces; offsets and newlines kept. */
function blankModuleSpecifiers(text: string): string {
  return text.replace(/from\s+["'][^"']*["']/g, (m) =>
    m.replace(/[^\n]/g, " "),
  );
}

/**
 * The only file besides models/factory.ts allowed to spell vendor keys and
 * import vendor SDKs (OD-SS-7, FR-STRUCT-06). Path relative to `src/`.
 */
const EMBEDDING_PROVIDERS = "lib/embeddings/providers.ts";

/** Scan names for providers.ts: every name except the vendor keys. */
function embeddingProviderNames(
  names: readonly string[],
  vendorKeys: readonly string[],
): string[] {
  const allowed = new Set(vendorKeys.map((k) => k.toLowerCase()));
  return names.filter((n) => !allowed.has(n.toLowerCase()));
}

/** Lines with a DOI or an author-year citation; `.ts` comments are blanked first (code and prompts are checked). */
export function findCitationPatterns(text: string, isCode: boolean): string[] {
  const hits: string[] = [];
  (isCode ? blankComments(text) : text).split(/\r?\n/).forEach((line, i) => {
    if (DOI_PATTERN.test(line) || AUTHOR_YEAR_PATTERN.test(line))
      hits.push(`line ${i + 1} ${line.trim()}`);
  });
  return hits;
}

/** Lines that call `<name>(`; a `function <name>(` declaration is not a call. */
export function findNamedCalls(text: string, name: string): string[] {
  const re = new RegExp(`(?<!function\\s)(?<![\\w.])${name}\\s*\\(`);
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/** Lines naming one of `names` as a whole word (comments skipped). */
export function findWholeWordLines(
  text: string,
  names: readonly string[],
): string[] {
  const re = new RegExp(`(?<![\\w-])(?:${names.join("|")})(?![\\w-])`);
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

/** Lines that import from `src/pipeline/` (relative or alias specifier). */
export function findPipelineImports(text: string): string[] {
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

/** Lines that build a URL by concatenation or a template with interpolation, or hold a literal `http(s)://` URL. */
export function findUrlConcatenation(text: string): string[] {
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      const urlish = /url|href|endpoint|baseurl|https?:\/\//i.test(line);
      const concat = /["'`]\s*\+|\+\s*["'`]/.test(line);
      // A template that joins an interpolation and a path segment builds a URL.
      const pathTemplate = /`[^`]*(?:\/\$\{|\$\{[^}]*\}\/)[^`]*`/.test(line);
      if (/https?:\/\/[\w.-]+/.test(line) || pathTemplate || (urlish && concat))
        hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

describe("src/agents/literature source scan", () => {
  const files = loadFiles().filter((f) => f.rel.startsWith(LITERATURE_DIR));
  const literature = files.filter((f) => f.rel.endsWith(".ts"));

  it("scans the literature files", () => {
    expect(literature.length).toBeGreaterThan(10);
    expect(files.some((f) => f.rel === "literature/tools/http-client.ts")).toBe(
      true,
    );
    expect(files.some((f) => f.rel === "literature/catalog-writer.ts")).toBe(
      true,
    );
  });

  it("1.5: no DOI and no author-year citation in src/, src/agents/prompts/ or supabase/migrations/ outside test fixtures", () => {
    const violations = loadSrcNonTest().flatMap((f) =>
      findCitationPatterns(f.text, f.rel.endsWith(".ts")).map(
        (h) => `src/${f.rel}: ${h}`,
      ),
    );
    const migrations = path.join(REPO_ROOT, "supabase", "migrations");
    const sql = fs.existsSync(migrations)
      ? fs
          .readdirSync(migrations)
          .filter((n) => n.endsWith(".sql"))
          .flatMap((n) =>
            findCitationPatterns(
              fs.readFileSync(path.join(migrations, n), "utf8"),
              false,
            ).map((h) => `supabase/migrations/${n}: ${h}`),
          )
      : [];
    expect([...violations, ...sql]).toEqual([]);
  });

  it("2.16: no vendor key or model-config name outside models/factory.ts in any non-test file under src/", () => {
    const factoryText = (
      loadFiles().find((f) => f.rel === FACTORY) as SourceFile
    ).text;
    const keys = vendorKeysFromFactory(factoryText);
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const names = [...keys, ...collectNameValues(parse(yamlText))];
    const violations = loadSrcNonTest()
      .filter((f) => f.rel !== `agents/${FACTORY}`)
      .flatMap((f) =>
        // Module specifiers are fixed by their packages (for example a font subpath).
        findWholeWords(
          blankModuleSpecifiers(f.text),
          f.rel === EMBEDDING_PROVIDERS
            ? embeddingProviderNames(names, keys)
            : names,
        ).map((h) => `src/${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  // OD-SS-7 / FR-STRUCT-06: the one allowance is src/lib/embeddings/providers.ts,
  // for vendor keys and vendor SDK imports only. It must hold no model id and no
  // other model-config.yaml name (model ids arrive as arguments). client.ts and
  // every other file stay fully scanned by the rule above.
  it("2.16 / OD-SS-7: providers.ts holds no model id or model-config name (vendor keys and SDK imports allowed)", () => {
    const factoryText = (
      loadFiles().find((f) => f.rel === FACTORY) as SourceFile
    ).text;
    const keys = vendorKeysFromFactory(factoryText);
    const yamlText = fs.readFileSync(
      path.join(REPO_ROOT, "app-config", "model-config.yaml"),
      "utf8",
    );
    const names = embeddingProviderNames(
      [...keys, ...collectNameValues(parse(yamlText))],
      keys,
    );
    const target = loadSrcNonTest().find((f) => f.rel === EMBEDDING_PROVIDERS);
    expect(target).toBeDefined();
    const text = blankModuleSpecifiers((target as SourceFile).text);
    expect(findWholeWords(text, names)).toEqual([]);
    // No string literal that looks like a model id (digit plus dash or dot) unless it is a vendor key.
    const spelled = [...text.matchAll(/["']([a-z][a-z0-9_.-]*)["']/g)].map(
      (m) => m[1] as string,
    );
    const modelLike = spelled.filter(
      (s) => /\d/.test(s) && /[-.]/.test(s) && !keys.includes(s),
    );
    expect(modelLike).toEqual([]);
  });

  it("2.16 / OD-SS-7: the providers.ts allowance is narrow (mechanism on injected samples)", () => {
    const keys = ["zzvendor"];
    const names = embeddingProviderNames(
      ["zzvendor", "zzmodel-1", "zzprovider"],
      keys,
    );
    expect([...names].sort()).toEqual(["zzmodel-1", "zzprovider"]);
    expect(findWholeWords("const k = 'zzvendor';", names)).toEqual([]);
    expect(findWholeWords("const m = 'zzmodel-1';", names)).toHaveLength(1);
    // Any other file keeps the full name list, vendor keys included.
    expect(
      findWholeWords("const k = 'zzvendor';", ["zzvendor", "zzmodel-1"]),
    ).toHaveLength(1);
    expect(EMBEDDING_PROVIDERS).toBe("lib/embeddings/providers.ts");
  });

  it("9.8: resetLimitersForTests is called only from test files", () => {
    const violations = listAllFiles(SRC_DIR)
      .filter((full) => /\.tsx?$/.test(full))
      .map((full) => ({
        rel: srcRel(full),
        text: fs.readFileSync(full, "utf8"),
      }))
      .filter((f) => !isTestFile(f.rel))
      .flatMap((f) =>
        findNamedCalls(f.text, LIMITER_RESET_NAME).map(
          (h) => `src/${f.rel}: ${h}`,
        ),
      );
    expect(violations).toEqual([]);
  });

  it("15.7: no literature file names validity_tier or scale_id, or targets the scales table", () => {
    const violations = literature.flatMap((f) =>
      [
        ...findWholeWordLines(f.text, LITERATURE_FORBIDDEN_NAMES),
        ...findScalesTableTargets(f.text),
      ].map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("15.7: only catalog-writer.ts names upsert_external_scale", () => {
    const namers = literature
      .filter((f) => blankComments(f.text).includes(CATALOG_RPC))
      .map((f) => f.rel);
    expect(namers).toEqual(["literature/catalog-writer.ts"]);
  });

  it("15.12: no fetch( outside tools/http-client.ts and real-deps.ts", () => {
    const allowed = new Set([
      "literature/tools/http-client.ts",
      "literature/real-deps.ts",
    ]);
    const violations = literature
      .filter((f) => !allowed.has(f.rel))
      .flatMap((f) =>
        findNamedCalls(f.text, "fetch").map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("15.12: no string concatenation into a URL and no literal URL in tools/", () => {
    // http-client.ts is the one module that builds URLs (new URL + searchParams).
    const tools = literature.filter(
      (f) =>
        f.rel.startsWith("literature/tools/") &&
        f.rel !== "literature/tools/http-client.ts",
    );
    expect(tools.length).toBeGreaterThan(3);
    const violations = tools.flatMap((f) =>
      findUrlConcatenation(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("15.12: src/agents/literature/ imports nothing from src/pipeline/", () => {
    const violations = literature.flatMap((f) =>
      findPipelineImports(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("15.12: no test or hook file references src/agents/literature/live/main.ts", () => {
    const hooksDir = path.join(REPO_ROOT, ".kiro", "hooks");
    const candidates = [
      ...listAllFiles(SRC_DIR).map((full) => path.relative(REPO_ROOT, full)),
      ...(fs.existsSync(hooksDir)
        ? listAllFiles(hooksDir).map((full) => path.relative(REPO_ROOT, full))
        : []),
    ]
      .map((rel) => rel.split(path.sep).join("/"))
      .filter((rel) => rel.startsWith(".kiro/hooks/") || isTestFile(rel))
      .filter((rel) => rel !== SELF_SCAN);
    const violations = candidates.filter((rel) =>
      fs
        .readFileSync(path.join(REPO_ROOT, rel), "utf8")
        .includes(LITERATURE_LIVE_MAIN),
    );
    expect(violations).toEqual([]);
  });

  it("mechanisms: the literature scans flag samples and skip lookalikes", () => {
    const doi = ["10", ".1234/zz.5"].join("");
    expect(findCitationPatterns(`const d = "${doi}";`, true)).toHaveLength(1);
    expect(
      findCitationPatterns("Zzname et al. (2019) said", false),
    ).toHaveLength(1);
    expect(findCitationPatterns("// Zzname et al. (2019)", true)).toEqual([]);
    expect(findCitationPatterns("version 10.5 and 2019", true)).toEqual([]);
    expect(
      findNamedCalls(`${LIMITER_RESET_NAME}();`, LIMITER_RESET_NAME),
    ).toHaveLength(1);
    expect(
      findNamedCalls(
        `export function ${LIMITER_RESET_NAME}() {}`,
        LIMITER_RESET_NAME,
      ),
    ).toEqual([]);
    expect(findNamedCalls("await fetch(u)", "fetch")).toHaveLength(1);
    expect(findNamedCalls("this.fetchFn(u)", "fetch")).toEqual([]);
    expect(findNamedCalls("x.fetch(u)", "fetch")).toEqual([]);
    expect(
      findWholeWordLines("const scale_id = 1;", LITERATURE_FORBIDDEN_NAMES),
    ).toHaveLength(1);
    expect(findScalesTableTargets(`client.from("scales")`)).toHaveLength(1);
    expect(
      findScalesTableTargets("insert into public.scales (a)"),
    ).toHaveLength(1);
    expect(findScalesTableTargets(`const T = "public.scales";`)).toEqual([]);
    expect(
      findWholeWordLines(
        "const external_scales = 1;",
        LITERATURE_FORBIDDEN_NAMES,
      ),
    ).toEqual([]);
    expect(
      findPipelineImports(`import { a } from "../../pipeline/x";`),
    ).toHaveLength(1);
    expect(
      findPipelineImports(`import { a } from "@/pipeline/x";`),
    ).toHaveLength(1);
    expect(findPipelineImports(`import { a } from "../decision/x";`)).toEqual(
      [],
    );
    expect(findUrlConcatenation(`const url = base + "/works";`)).toHaveLength(
      1,
    );
    expect(findUrlConcatenation("const u = `${base}/works`;")).toHaveLength(1);
    expect(findUrlConcatenation("const x = new URL(path, base);")).toEqual([]);
  });
});

// ---- item-pool FR-LANG-8.4 ---------------------------------------------------

const POOL_DIRS = ["item-writer/", "language-reviewer/", "pool/"] as const;
const FLAGS_FILE = "language-reviewer/flags.ts";

/** Lines with a quoted string literal equal to one of `names` (comments skipped). */
export function findQuotedNames(
  text: string,
  names: readonly string[],
): string[] {
  const re = new RegExp(`["'\`](?:${names.join("|")})["'\`]`);
  const hits: string[] = [];
  blankComments(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (re.test(line)) hits.push(`line ${i + 1} ${line.trim()}`);
    });
  return hits;
}

describe("src/agents item-pool source scan (FR-LANG-8.4)", () => {
  const files = loadFiles().filter(
    (f) => POOL_DIRS.some((d) => f.rel.startsWith(d)) && f.rel.endsWith(".ts"),
  );

  it("scans the item-writer, language-reviewer and pool files", () => {
    for (const d of POOL_DIRS)
      expect(
        files.some((f) => f.rel.startsWith(d)),
        d,
      ).toBe(true);
    expect(files.some((f) => f.rel === FLAGS_FILE)).toBe(true);
  });

  it("runStructuredCall is not called under item-writer/, language-reviewer/ or pool/", () => {
    const violations = files.flatMap((f) =>
      findRunStructuredCalls(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("no file there names scales, validity_tier or agent_decisions", () => {
    const violations = files.flatMap((f) =>
      findInterviewerTableNames(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("no file there imports from src/pipeline/", () => {
    const violations = files.flatMap((f) =>
      findPipelineImports(f.text).map((h) => `${f.rel}: ${h}`),
    );
    expect(violations).toEqual([]);
  });

  it("no flag-name literal from FLAG_SPECS appears outside flags.ts (brief key and context kind excepted)", async () => {
    const { FLAG_SPECS } = await import("../language-reviewer/flags");
    const names = [
      ...new Set(FLAG_SPECS.flatMap((s) => [s.decisionKey, ...s.covers])),
    ];
    expect(names.length).toBeGreaterThan(10);
    // `time_frame` is also the brief checklist key and the FlagSpec.context
    // kind; these files use it in that sense, not as a flag name.
    const NOT_A_FLAG_NAME: Record<string, string[]> = {
      "interviewer/brief-schema.ts": ["time_frame"],
      "language-reviewer/prompts.ts": ["time_frame"],
      "pool/data-block.ts": ["time_frame"],
    };
    const violations = loadFiles()
      .filter((f) => f.rel.endsWith(".ts") && f.rel !== FLAGS_FILE)
      .flatMap((f) =>
        findQuotedNames(
          f.text,
          names.filter((n) => !NOT_A_FLAG_NAME[f.rel]?.includes(n)),
        ).map((h) => `${f.rel}: ${h}`),
      );
    expect(violations).toEqual([]);
  });

  it("mechanisms: the flag-name scan flags a quoted name and skips comments and lookalikes", () => {
    expect(findQuotedNames(`const k = "jargon";`, ["jargon"])).toHaveLength(1);
    expect(findQuotedNames(`// "jargon"`, ["jargon"])).toEqual([]);
    expect(findQuotedNames(`const k = "jargon_x";`, ["jargon"])).toEqual([]);
  });
});
