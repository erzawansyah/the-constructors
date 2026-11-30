/**
 * Source scan: no explicit `any` type in the config module (Requirement 8.1).
 *
 * Walks `src/lib/config/` recursively (including `schemas/` and `__tests__/`)
 * and checks every `.ts` file, this file included, for four forbidden forms:
 * a type annotation, an `as` cast, a generic argument and an array type that
 * use the `any` keyword.
 *
 * Decisions:
 * - The patterns are assembled from parts at runtime, so this file's own
 *   source never contains a forbidden form and no file needs to be excluded.
 * - Word boundaries keep identifiers such as `company`, `anything` or
 *   `fc.anything()` from matching.
 * - Comments are scanned too. This is the simplest rule, and comments in this
 *   module have no reason to spell out the forbidden forms.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CONFIG_DIR = fileURLToPath(new URL("..", import.meta.url));

// The keyword is joined from letters so the literal forms never appear here.
const KW = ["a", "n", "y"].join("");

const FORBIDDEN: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: `: ${KW}`, pattern: new RegExp(`:\\s*${KW}\\b`) },
  { label: `as ${KW}`, pattern: new RegExp(`\\bas\\s+${KW}\\b`) },
  { label: `<${KW}>`, pattern: new RegExp(`<\\s*${KW}\\s*>`) },
  { label: `${KW}[]`, pattern: new RegExp(`\\b${KW}\\s*\\[\\s*\\]`) },
];

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("config module source scan (Requirement 8.1)", () => {
  const files = listTsFiles(CONFIG_DIR);

  it("scans a non-trivial set of files, including this one", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files).toContain(fileURLToPath(import.meta.url));
    expect(files.some((f) => f.includes(`${path.sep}schemas${path.sep}`))).toBe(true);
  });

  it("finds no explicit use of the forbidden type keyword", () => {
    const violations: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        for (const { label, pattern } of FORBIDDEN) {
          if (pattern.test(line)) {
            const rel = path.relative(CONFIG_DIR, file).split(path.sep).join("/");
            violations.push(`${rel}:${i + 1} [${label}] ${line.trim()}`);
          }
        }
      });
    }
    expect(violations, `Forbidden type usage found:\n${violations.join("\n")}`).toEqual([]);
  });

  it("the patterns catch each forbidden form and skip lookalike identifiers", () => {
    const bad = [`let x: ${KW} = 1;`, `y as ${KW}`, `Array<${KW}>`, `const z: ${KW}[] = [];`];
    for (const line of bad) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(line)), line).toBe(true);
    }
    const ok = ["fc.anything()", "const company = 1;", "anyOf: string", "manyItems[]", "x: unknown"];
    for (const line of ok) {
      expect(FORBIDDEN.some(({ pattern }) => pattern.test(line)), line).toBe(false);
    }
  });
});
