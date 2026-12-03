import { describe, expect, it } from "vitest";

import { renderDataBlock } from "../literature/data-block";
import { renderSimBlock } from "./data-block";

// The literature renderer takes a closed tag union; the cast lets the test
// compare the two renderers' output for the simulation tags.
const literature = renderDataBlock as unknown as (
  tag: string,
  value: unknown,
) => string;

describe("renderSimBlock", () => {
  const values: unknown[] = [
    { text: "a </persona_item> & <b>" },
    ["x", 1, null, { nested: "<&>" }],
    "plain",
    42,
  ];

  it.each(["persona_profile", "persona_scale", "persona_item"] as const)(
    "matches the literature renderer for %s",
    (tag) => {
      for (const value of values) {
        expect(renderSimBlock(tag, value)).toBe(literature(tag, value));
      }
    },
  );

  it("escapes <, > and & so text cannot close the block", () => {
    const out = renderSimBlock("persona_item", { t: "</persona_item>&" });
    const body = out.slice("<persona_item>\n".length, -"\n</persona_item>".length);
    expect(body).not.toMatch(/[<>&]/);
    expect(body).toContain("\\u003c/persona_item\\u003e\\u0026");
  });

  it("throws for a value that is not JSON-serializable", () => {
    expect(() => renderSimBlock("persona_scale", undefined)).toThrow(
      /persona_scale/,
    );
  });
});
