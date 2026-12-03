/**
 * `parseResolvedLink` (ui-shell Requirements 7.1, 7.2). Sample values are TEST ONLY.
 */
import { describe, expect, it } from "vitest";
import { parseResolvedLink } from "../resolved-link";

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    items: [{ id: "i1", text: "TEST ONLY item one" }],
    response_format: { options: [{ value: 1, label: "TEST ONLY low" }] },
    data_policy: "research",
    name: "TEST ONLY scale",
    ...overrides,
  };
}

describe("parseResolvedLink", () => {
  it.each([[null], [[]], [undefined], [{}]])("returns null when no row came back (%j)", (data) => {
    expect(parseResolvedLink(data)).toBeNull();
  });

  it("parses a well-formed row", () => {
    expect(parseResolvedLink([row()])).toEqual({
      items: [{ id: "i1", text: "TEST ONLY item one" }],
      options: [{ value: 1, label: "TEST ONLY low" }],
      dataPolicy: "research",
      scaleName: "TEST ONLY scale",
    });
  });

  it("throws when name is missing", () => {
    expect(() => parseResolvedLink([row({ name: undefined })])).toThrow(
      /resolve_share_link returned a row without a name/,
    );
  });

  it.each([
    ["row is not an object", [null]],
    ["items missing", [row({ items: undefined })]],
    ["response_format missing", [row({ response_format: null })]],
    ["options missing", [row({ response_format: {} })]],
    ["item without text", [row({ items: [{ id: "i1" }] })]],
    ["item id not text", [row({ items: [{ id: 1, text: "x" }] })]],
    ["option value not a number", [row({ response_format: { options: [{ value: "1", label: "x" }] } })]],
    ["option without label", [row({ response_format: { options: [{ value: 1 }] } })]],
  ])("throws on a malformed row: %s", (_name, data) => {
    expect(() => parseResolvedLink(data)).toThrow(/resolve_share_link returned/);
  });
});
