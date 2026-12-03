import { describe, expect, it } from "vitest";
import { searchTerm } from "../search-term";

describe("searchTerm", () => {
  it("trims", () => {
    expect(searchTerm("  TEST ONLY word  ", 50)).toBe("TEST ONLY word");
  });
  it("cuts to max code points without splitting a surrogate pair", () => {
    expect(searchTerm("a\u{1F600}b\u{1F600}", 2)).toBe("a\u{1F600}");
    expect(Array.from(searchTerm("\u{1F600}\u{1F600}\u{1F600}", 2))).toHaveLength(2);
  });
  it("takes the first of an array", () => {
    expect(searchTerm(["first", "second"], 50)).toBe("first");
  });
  it("returns empty for undefined and for whitespace", () => {
    expect(searchTerm(undefined, 50)).toBe("");
    expect(searchTerm("   ", 50)).toBe("");
    expect(searchTerm([], 50)).toBe("");
  });
});
