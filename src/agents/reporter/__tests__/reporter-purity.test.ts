/**
 * Source scan of src/agents/reporter/ (report-and-review task 7.2,
 * FR-REP-02, FR-REP-03, FR-REP-09, FR-REP-41, FR-REP-43).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname, "..");

function sourceFiles(): { name: string; text: string }[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".ts"))
    .map((name) => ({ name, text: readFileSync(join(DIR, name), "utf8") }));
}

/** Text of `import ... from "x"` and `import("x")` module specifiers. */
function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(
    /^\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/gm,
  )) {
    out.push(m[1]);
  }
  for (const m of text.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    out.push(m[1]);
  }
  return out;
}

/** The text without comment lines (comments may name a table to say it is not read). */
function code(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
}

describe("reporter purity", () => {
  const files = sourceFiles();

  it("scans a non-empty set of files", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("imports no model, prompt, structured-output, vendor SDK or pipeline module", () => {
    const forbidden = [
      /models/,
      /prompt-registry/,
      /structured/,
      /^@strands-agents/,
      /^openai/,
      /^@anthropic-ai/,
      /^@google/,
      /pipeline/,
      /^@\/pipeline/,
    ];
    for (const { name, text } of files) {
      for (const spec of specifiers(text)) {
        // content-panel, structural and simulation schemas are allowed (their file names are not "structured").
        if (/^\.\.\/(structural|simulation|content-panel)\/schemas$/.test(spec)) continue;
        for (const pattern of forbidden) {
          expect(pattern.test(spec), `${name} imports ${spec}`).toBe(false);
        }
      }
    }
  });

  it("only pool-port.ts imports the item pool or the literature module", () => {
    for (const { name, text } of files) {
      if (name === "pool-port.ts") continue;
      for (const spec of specifiers(text)) {
        expect(/\/pool\/|\/literature\//.test(spec), `${name} imports ${spec}`).toBe(false);
      }
    }
  });

  it("makes no fetch call and reads no respondent data", () => {
    for (const { name, text } of files) {
      const c = code(text);
      expect(/\bfetch\s*\(/.test(c), `${name} calls fetch`).toBe(false);
      expect(/human_responses/.test(c), `${name} reads human_responses`).toBe(false);
      expect(/response_count/.test(c), `${name} reads response_count`).toBe(false);
    }
  });

  it("writes validity_tier nowhere", () => {
    for (const { name, text } of files) {
      // `p_validity_tier` is the argument of the attach RPC, the only allowed mention.
      expect(/(?<!p_)validity_tier/.test(code(text)), `${name} mentions validity_tier`).toBe(false);
    }
  });

  it("writes no word of validity or diagnosis in a string literal", () => {
    const banned = /["'`][^"'`\n]*\b(valid|validated|validity|reliable|diagnosis|diagnostic|pilot)\b[^"'`\n]*["'`]/i;
    for (const { name, text } of files) {
      // Comments and identifiers are not literals; the scan looks at quoted text only.
      const code = text
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      expect(banned.test(code), `${name} has a banned word in a string`).toBe(false);
    }
  });
});
