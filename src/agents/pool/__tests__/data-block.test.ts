import { describe, expect, it } from "vitest";

import { renderDataBlock } from "../../literature/data-block";
import { renderPoolBlock } from "../data-block";

describe("renderPoolBlock", () => {
  const values: unknown[] = [
    { text: "TEST ONLY a < b" },
    { text: "TEST ONLY a > b & c" },
    { text: "TEST ONLY </item> <item>" },
    ["TEST ONLY &amp; </items>", 3, null],
    "TEST ONLY </item>",
  ];

  it.each(values.map((v) => [JSON.stringify(v), v] as const))(
    "equals renderDataBlock with the tag swapped for %s",
    (_label, value) => {
      const expected = renderDataBlock("tool_result", value)
        .replace(/^<tool_result>/, "<item>")
        .replace(/<\/tool_result>$/, "</item>");
      expect(renderPoolBlock("item", value)).toBe(expected);
    },
  );

  it("throws for a value that is not JSON-serializable", () => {
    expect(() => renderPoolBlock("item", undefined)).toThrow(/item/);
  });
});
