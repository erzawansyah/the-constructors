/**
 * Numeric-literal scan of the prompt templates.
 *
 * Feature: agent-foundation. Validates: Requirements 9.9, 9.10.
 * Scanner fixtures are in-memory strings; the committed prompts folder is
 * only read.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PROMPT_STAGES } from "@/lib/config";

import {
  NUMERIC_LITERAL_ALLOWLIST,
  findNumericLiterals,
  scanTemplateText,
} from "./prompt-literal-scanner";

const PROMPTS_DIR = path.resolve(process.cwd(), "src", "agents", "prompts");
const header = (version: string): string => `---\nversion: ${version}\n---\n`;

describe("prompt numeric-literal scan", () => {
  it("keeps the allowlist empty", () => {
    expect(NUMERIC_LITERAL_ALLOWLIST).toEqual([]);
  });

  it("has a prompts folder", () => {
    expect(existsSync(PROMPTS_DIR)).toBe(true);
    expect(statSync(PROMPTS_DIR).isDirectory()).toBe(true);
  });

  it("names every *.md file after a Prompt_Stage", () => {
    const stages: readonly string[] = PROMPT_STAGES;
    const unknown = readdirSync(PROMPTS_DIR)
      .filter((f) => f.endsWith(".md"))
      .filter((f) => !stages.includes(f.slice(0, -".md".length)));
    expect(unknown).toEqual([]);
  });

  it("finds no numeric literal in any committed template", () => {
    const reports = readdirSync(PROMPTS_DIR)
      .filter((f) => f.endsWith(".md"))
      .flatMap((f) =>
        scanTemplateText(f, readFileSync(path.join(PROMPTS_DIR, f), "utf8")),
      );
    expect(reports).toEqual([]);
  });

  describe("scanner on in-memory bodies", () => {
    it("reports integers, decimals and grouped numbers in order", () => {
      expect(
        findNumericLiterals("Keep 3 items, drop 0.5, cap 1,000 or 2.5.1."),
      ).toEqual(["3", "0.5", "1,000", "2.5.1"]);
    });

    it("ignores digits inside placeholder names", () => {
      expect(findNumericLiterals("Use {{limit_2}} and {{a1}} here.")).toEqual(
        [],
      );
    });

    it("does not join digits across a placeholder", () => {
      expect(findNumericLiterals("1{{x}}2")).toEqual(["1", "2"]);
    });

    it("ignores digits in the header and formats reports as path: 'literal'", () => {
      const text = header("0.1.0") + "Rate {{item}} from 1 to 5.";
      expect(scanTemplateText("interviewer.md", text)).toEqual([
        "interviewer.md: '1'",
        "interviewer.md: '5'",
      ]);
    });

    it("reports nothing for a digit-free body", () => {
      expect(
        scanTemplateText("a.md", header("1.2.3") + "Plain text {{x}}."),
      ).toEqual([]);
    });

    it("skips literals present in a given allowlist", () => {
      expect(
        scanTemplateText("a.md", header("1") + "one 7 two 8", ["7"]),
      ).toEqual(["a.md: '8'"]);
    });
  });
});
