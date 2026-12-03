import { describe, expect, it } from "vitest";
import { seedFileSchema } from "../schema";
import { validSeed } from "./fixtures";

function paths(raw: unknown): string[] {
  const r = seedFileSchema.safeParse(raw);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
}

describe("seedFileSchema", () => {
  it("accepts a valid TEST ONLY file", () => {
    expect(seedFileSchema.safeParse(validSeed()).success).toBe(true);
  });
  it("rejects license closed", () => {
    expect(paths(validSeed({ license: "closed" }))).toContain("license");
  });
  it("rejects license unknown", () => {
    expect(paths(validSeed({ license: "unknown" }))).toContain("license");
  });
  it("rejects an empty verification_note", () => {
    expect(paths(validSeed({ verification_note: "  " }))).toContain("verification_note");
  });
  it("rejects a bad DOI", () => {
    expect(paths(validSeed({ doi: "not a doi" }))).toContain("doi");
  });
  it("rejects unknown key", () => {
    expect(seedFileSchema.safeParse(validSeed({ extra: 1 })).success).toBe(false);
  });
  it("rejects an item with a dimension not in dimensions", () => {
    const items = [{ id: "i1", text: "TEST ONLY x", dimension: "missing" }];
    expect(paths(validSeed({ items }))).toContain("items.0.dimension");
  });
  it("rejects duplicate item id", () => {
    const items = [
      { id: "i1", text: "TEST ONLY a", dimension: "TEST ONLY dim A" },
      { id: "i1", text: "TEST ONLY b", dimension: "TEST ONLY dim A" },
    ];
    expect(paths(validSeed({ items }))).toContain("items.1.id");
  });
  it("rejects duplicate dimension name", () => {
    const dimensions = [
      { name: "TEST ONLY d", definition: "TEST ONLY x" },
      { name: "TEST ONLY d", definition: "TEST ONLY y" },
    ];
    const items = [{ id: "i1", text: "TEST ONLY a", dimension: "TEST ONLY d" }];
    expect(paths(validSeed({ dimensions, items }))).toContain("dimensions.1.name");
  });
  it("rejects empty items", () => {
    expect(paths(validSeed({ items: [] }))).toContain("items");
  });
  it("rejects min_option that is not the smallest option value", () => {
    const rf = validSeed().response_format as Record<string, unknown>;
    expect(paths(validSeed({ response_format: { ...rf, min_option: 2 } }))).toContain(
      "response_format.min_option",
    );
  });
  it("rejects a repeated option value", () => {
    const options = [
      { value: 1, label: "TEST ONLY a" },
      { value: 1, label: "TEST ONLY b" },
    ];
    const rf = { min_option: 1, max_option: 1, options };
    expect(paths(validSeed({ response_format: rf }))).toContain("response_format.options.1.value");
  });
});
