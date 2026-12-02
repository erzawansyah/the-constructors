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
 * - only `structured/structured-call.ts` constructs `Agent` or passes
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

  it("17.7: only structured/structured-call.ts constructs Agent or passes structuredOutputSchema to invoke(", () => {
    const constructors = files
      .filter((f) => AGENT_CONSTRUCTION.test(blankComments(f.text)))
      .map((f) => f.rel);
    const invokers = files
      .filter((f) => STRUCTURED_INVOKE.test(blankComments(f.text)))
      .map((f) => f.rel);
    expect(constructors).toEqual([STRUCTURED_CALL]);
    expect(invokers).toEqual([STRUCTURED_CALL]);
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
