import { describe, expect, it } from "vitest";
import { planSeed } from "../plan";
import { input, validSeed } from "./fixtures";

const none = new Set<string>();

describe("planSeed", () => {
  it("marks insert for a new DOI and update for an existing DOI", () => {
    const a = planSeed([input("a.json", validSeed())], none, { local: true });
    const b = planSeed([input("a.json", validSeed())], new Set(["10.0000/test-only-1"]), { local: true });
    expect(a.ok && a.actions[0]?.action).toBe("insert");
    expect(b.ok && b.actions[0]?.action).toBe("update");
  });

  it("normalizes the DOI in the row", () => {
    const r = planSeed([input("a.json", validSeed({ doi: "https://doi.org/10.0000/TEST-Only-1" }))], none, {
      local: true,
    });
    expect(r.ok && r.actions[0]?.row.doi).toBe("10.0000/test-only-1");
  });

  it("reports failures of two files together", () => {
    const r = planSeed(
      [input("a.json", validSeed({ license: "closed" })), input("b.json", validSeed({ doi: "bad" }))],
      none,
      { local: true },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(new Set(r.failures.map((f) => f.file))).toEqual(new Set(["a.json", "b.json"]));
  });

  it("rejects the same DOI in two files and names both", () => {
    const r = planSeed([input("a.json", validSeed()), input("b.json", validSeed())], none, { local: true });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const msg = r.failures[0]?.message ?? "";
      expect(msg).toContain("a.json");
      expect(msg).toContain("b.json");
    }
  });

  it("refuses TEST ONLY text when the host is not local", () => {
    const r = planSeed([input("a.json", validSeed())], none, { local: false });
    expect(r.ok).toBe(false);
  });

  it("allows TEST ONLY text when the host is local", () => {
    expect(planSeed([input("a.json", validSeed())], none, { local: true }).ok).toBe(true);
  });

  it("sets reverse_keyed false when omitted", () => {
    const r = planSeed([input("a.json", validSeed())], none, { local: true });
    expect(r.ok && r.actions[0]?.row.items.every((i) => i.reverse_keyed === false)).toBe(true);
  });

  it("leaves item text unchanged", () => {
    const r = planSeed([input("a.json", validSeed())], none, { local: true });
    expect(r.ok && r.actions[0]?.row.items.map((i) => i.text)).toEqual([
      "TEST ONLY item one",
      "TEST ONLY item two",
    ]);
  });
});
