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
import { renderItemDecisionInput, renderItemsDecisionInput } from "../prompts";
import { testReport } from "../../item-writer/__tests__/helpers";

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

// Context blocks of item-pool D-IP12 (FR-LANG-1.6).
const CONTEXT_BLOCK_OF: Readonly<Record<string, string>> = {
  direction: "construct",
  direction_mixed: "construct",
  jargon: "population",
  reading_load: "population",
  endorsement_extreme: "population",
  time_frame: "time_frame",
  indicator_fit: "indicator",
};
const BLOCK_TAGS = ["construct", "population", "time_frame", "indicator"];
const tagsIn = (text: string) =>
  BLOCK_TAGS.filter((t) => text.includes(`<${t}>`));
describe("context blocks of the decisions (D-IP12)", () => {
  const report = testReport();
  const item = { itemId: "it-1", text: "TEST ONLY item", dimensionId: "d1", indicatorId: "d1.i1" };
  const itemSpecs = FLAG_SPECS.filter((s) => s.supported && s.level === "item");
  it.each(itemSpecs.map((s) => s.decisionKey))(
    "item decision %s receives exactly its own context block",
    (key) => {
      const spec = FLAG_SPECS.find((s) => s.decisionKey === key);
      if (spec === undefined) throw new Error("no spec");
      const text = renderItemDecisionInput({ spec, report, item });
      const want = CONTEXT_BLOCK_OF[key];
      expect(tagsIn(text)).toEqual(want === undefined ? [] : [want]);
      expect(text).toContain("<item>");
    },
  );
  it("direction gets the framework definition and the item's dimension; population gets the target population", () => {
    const direction = FLAG_SPECS.find((s) => s.decisionKey === "direction");
    const jargon = FLAG_SPECS.find((s) => s.decisionKey === "jargon");
    if (direction === undefined || jargon === undefined) throw new Error("no spec");
    const dim = report.framework.dimensions.find((d) => d.id === "d1");
    const construct = renderItemDecisionInput({ spec: direction, report, item });
    expect(construct).toContain(report.framework.definition.text);
    expect(construct).toContain(dim?.name ?? "MISSING");
    expect(construct).toContain(dim?.definition.text ?? "MISSING");
    const population = renderItemDecisionInput({ spec: jargon, report, item });
    expect(population).toContain(report.brief.checklist.target_population);
  });
  it("direction_mixed gets the framework definition only; other wide decisions get no context block", () => {
    const items = [{ itemId: "it-1", text: "TEST ONLY item" }];
    const mixed = FLAG_SPECS.find((s) => s.decisionKey === "direction_mixed");
    const redundancy = FLAG_SPECS.find((s) => s.decisionKey === "surface_redundancy");
    if (mixed === undefined || redundancy === undefined) throw new Error("no spec");
    const text = renderItemsDecisionInput(items, { spec: mixed, report });
    expect(tagsIn(text)).toEqual(["construct"]);
    expect(text).toContain(report.framework.definition.text);
    for (const d of report.framework.dimensions) {
      expect(text).not.toContain(d.definition.text);
    }
    expect(tagsIn(renderItemsDecisionInput(items, { spec: redundancy, report }))).toEqual([]);
    expect(tagsIn(renderItemsDecisionInput(items))).toEqual([]);
  });
  it.each(["direction", "direction_mixed", "jargon", "reading_load", "endorsement_extreme"])(
    "template language_flag_%s names its context block and stays one closed true/false criterion",
    (key) => {
      const body = loadPrompt(`language_flag_${key}`).body;
      expect(body).toContain(`${CONTEXT_BLOCK_OF[key]} block`);
      expect(body).toMatch(/Answer true if/);
      expect(body).toMatch(/and false if/);
      expect(loadPrompt(`language_flag_${key}`).version).toBe("0.2.0");
    },
  );
});
