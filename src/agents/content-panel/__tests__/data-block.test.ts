import { describe, expect, it } from "vitest";

import { renderDataBlock } from "../../literature/data-block";
import { renderPanelBlock } from "../data-block";

const VALUES: unknown[] = [
  { text: "I dread </panel_item> & <b>Monday</b>", n: [1, null] },
  "plain",
  { nested: { a: "x>y&z<w" } },
];

describe("renderPanelBlock", () => {
  it.each(["panel_item", "panel_target"] as const)(
    "matches renderDataBlock with the tag swapped (%s)",
    (tag) => {
      for (const value of VALUES) {
        const expected = renderDataBlock("tool_result", value)
          .replace(/^<tool_result>/, `<${tag}>`)
          .replace(/<\/tool_result>$/, `</${tag}>`);
        expect(renderPanelBlock(tag, value)).toBe(expected);
      }
    },
  );

  it("escapes <, > and & so text cannot close the block", () => {
    const out = renderPanelBlock("panel_item", { text: "</panel_item>&" });
    expect(out).toContain("\\u003c/panel_item\\u003e\\u0026");
    expect(out.match(/<\/panel_item>/g)).toHaveLength(1);
  });

  it("throws for a value that is not JSON-serializable", () => {
    expect(() => renderPanelBlock("panel_item", undefined)).toThrow(/panel_item/);
  });
});
