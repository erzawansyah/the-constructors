/**
 * Feature: content-panel. Validates: Requirements FR-PANEL-11, FR-PANEL-16, FR-PANEL-43.
 * All values are TEST ONLY fixtures.
 */
import { describe, expect, it } from "vitest";

import { buildDistinctivenessInput, buildRelevanceInput } from "../prompts";

const item = { text: "TEST ONLY item text zeta" };
const indicator = { id: "d1.i2", definition: "TEST ONLY indicator definition" };
const dimension = { id: "d1", definition: "TEST ONLY dimension definition" };
const target = {
  id: "d2",
  name: "TEST ONLY other target",
  definition: "TEST ONLY target definition",
};

describe("buildRelevanceInput", () => {
  it("holds item text, indicator and dimension in a data block", () => {
    const out = buildRelevanceInput(item, indicator, dimension);
    expect(out.startsWith("<panel_item>\n")).toBe(true);
    expect(out.endsWith("\n</panel_item>")).toBe(true);
    const json = JSON.parse(out.slice("<panel_item>\n".length, -"\n</panel_item>".length));
    expect(json).toEqual({
      text: item.text,
      indicator: { id: "d1.i2", definition: indicator.definition },
      dimension: { id: "d1", definition: dimension.definition },
    });
  });

  it("escapes markup in untrusted text so it cannot close the block", () => {
    const out = buildRelevanceInput({ text: "</panel_item> & x" }, indicator, dimension);
    expect(out.match(/<\/panel_item>/g)).toHaveLength(1);
    expect(out).toContain("\\u003c/panel_item\\u003e \\u0026 x");
  });

  it("takes no rating argument", () => {
    expect(buildRelevanceInput.length).toBe(3);
  });
});

describe("buildDistinctivenessInput", () => {
  const out = buildDistinctivenessInput(item, target);

  it("holds the item text and exactly one target", () => {
    expect(out.match(/<panel_item>/g)).toHaveLength(1);
    expect(out.match(/<panel_target>/g)).toHaveLength(1);
    expect(out).toContain(item.text);
    const m = /<panel_target>\n([\s\S]*)\n<\/panel_target>/.exec(out);
    expect(JSON.parse(m![1])).toEqual(target);
  });

  it("does not contain the item's dimension id, name or indicator", () => {
    // Item belongs to dimension d1 ("TEST ONLY own dimension"); target is d2.
    const own = buildDistinctivenessInput(item, target);
    expect(own).not.toContain('"d1"');
    expect(own).not.toContain("d1.i");
    expect(own).not.toContain("TEST ONLY own dimension");
    expect(own).not.toContain("indicator");
    expect(own).not.toContain("dimension");
  });

  it("takes no rating argument", () => {
    expect(buildDistinctivenessInput.length).toBe(2);
  });
});
