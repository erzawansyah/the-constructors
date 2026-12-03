/**
 * The committed interviewer question prompt (in-app interviewer fix 2).
 * Reads the committed template and config; nothing is modified.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPromptVersion } from "@/lib/config";
import { checkFragmentVersions } from "../prompts";

const template = fs.readFileSync(
  path.join(process.cwd(), "src/agents/prompts/interviewer.md"),
  "utf8",
);

describe("committed interviewer prompt", () => {
  it("asks only for the choice when options are offered", () => {
    expect(template).toMatch(/asks only for the choice/);
    expect(template).toMatch(/details are asked in a later turn/);
  });

  it("labels a 'something else' option exactly", () => {
    expect(template).toContain('"Other (I will describe it)"');
  });

  it("has a version above 0.1.0 that matches model-config.yaml", () => {
    const header = /^---\s*\r?\nversion:\s*(\S+)/.exec(template);
    expect(header?.[1]).toBeDefined();
    expect(header?.[1]).not.toBe("0.1.0");
    expect(getPromptVersion("interviewer")).toBe(header?.[1]);
  });

  it("keeps every fragment at its parent's version", () => {
    expect(() => checkFragmentVersions()).not.toThrow();
  });
});
