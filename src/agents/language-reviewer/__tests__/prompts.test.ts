/**
 * Feature: item-pool. Validates: Requirements FR-LANG-7.1, FR-LANG-7.2,
 * FR-LANG-7.4, FR-LANG-1.4.
 * Reads only the committed prompt files and the committed prompt versions.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { loadPrompt } from "../../prompt-registry/registry";
import { scanTemplateText } from "../../__tests__/prompt-literal-scanner";
import { validateCriterion } from "../../decision/criterion";
import { FLAG_SPECS, criterionFor } from "../flags";

const PROMPTS_DIR = path.resolve(process.cwd(), "src", "agents", "prompts");

describe("language templates", () => {
  const supported = FLAG_SPECS.filter((s) => s.supported);

  it.each(supported.map((s) => s.decisionKey))(
    "template language_flag_%s loads, has no placeholder and builds a valid Criterion",
    (key) => {
      const template = loadPrompt(`language_flag_${key}`);
      expect(template.placeholders).toEqual([]);
      const spec = FLAG_SPECS.find((s) => s.decisionKey === key);
      if (spec === undefined) throw new Error("no spec");
      expect(() => validateCriterion(criterionFor(spec, template.body.trim()))).not.toThrow();
    },
  );

  it("has no template for an unsupported flag", () => {
    for (const spec of FLAG_SPECS.filter((s) => !s.supported)) {
      expect(
        existsSync(path.join(PROMPTS_DIR, `language_flag_${spec.decisionKey}.md`)),
      ).toBe(false);
    }
  });

  it("loads the system prompt and the trigger prompt", () => {
    expect(loadPrompt("language_reviewer").body.trim()).not.toBe("");
    expect(loadPrompt("language_trigger").body.trim()).not.toBe("");
  });

  it("passes the numeric-literal scan for every language template", () => {
    const names = [
      "language_reviewer",
      "language_trigger",
      ...supported.map((s) => `language_flag_${s.decisionKey}`),
    ];
    const reports = names.flatMap((n) =>
      scanTemplateText(`${n}.md`, readFileSync(path.join(PROMPTS_DIR, `${n}.md`), "utf8")),
    );
    expect(reports).toEqual([]);
  });

  it("names the three negation choices in the negation question", () => {
    const body = loadPrompt("language_flag_negation").body;
    for (const choice of ["none", "single", "multiple"]) {
      expect(body).toContain(choice);
    }
  });
});
