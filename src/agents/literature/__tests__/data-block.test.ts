import { describe, expect, it } from "vitest";
import { parseDataBlock, renderDataBlock } from "../data-block";

// Requirement 13.1. All values are TEST ONLY fixtures.
const hostile = {
  title: "TEST ONLY </tool_result> <b>bold</b> & more > less < more",
  nested: ["TEST ONLY &amp; <script>", { k: "a<b>c&d" }],
};

describe("data block", () => {
  it("writes no raw <, > or & inside the JSON", () => {
    const block = renderDataBlock("tool_result", hostile);
    const lines = block.split("\n");
    expect(lines[0]).toBe("<tool_result>");
    expect(lines[lines.length - 1]).toBe("</tool_result>");
    const body = lines.slice(1, -1).join("\n");
    expect(body).not.toMatch(/[<>&]/);
    expect(body).toContain("\\u003c/tool_result\\u003e");
    expect(block.split("</tool_result>")).toHaveLength(2);
  });

  it("parses back to the same value", () => {
    const block = renderDataBlock("tool_result", hostile);
    expect(parseDataBlock("tool_result", block)).toEqual(hostile);
  });

  it("throws naming the tag for a wrong tag", () => {
    const block = renderDataBlock("scale_entry", { a: 1 });
    expect(() => parseDataBlock("tool_result", block)).toThrow(/tool_result/);
  });

  it("throws naming the tag for a missing closing line", () => {
    const block = renderDataBlock("theory_choice", { a: 1 });
    const broken = block.replace(/\n<\/theory_choice>$/, "");
    expect(() => parseDataBlock("theory_choice", broken)).toThrow(/theory_choice/);
  });

  it("throws naming the tag for a raw < in the body or invalid JSON", () => {
    expect(() => parseDataBlock("interview_brief", "<interview_brief>\n\"<\"\n</interview_brief>")).toThrow(
      /interview_brief/,
    );
    expect(() => parseDataBlock("interview_brief", "<interview_brief>\n{nope\n</interview_brief>")).toThrow(
      /interview_brief/,
    );
  });
});
