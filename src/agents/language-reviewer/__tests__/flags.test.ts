import { describe, expect, it } from "vitest";
import { validateCriterion } from "../../decision/criterion";
import {
  FLAG_SPECS,
  criterionFor,
  decisionKeysFor,
  validateActiveFlags,
} from "../flags";

// TEST ONLY copy of the committed lists; the test never reads the YAML.
const DEFECT = [
  "double_barreled",
  "negation_multiple",
  "ambiguous_reference",
  "jargon",
  "identity_bias",
  "format_mismatch",
];
const ATTRIBUTE = [
  "negation_single",
  "direction",
  "absolute_term",
  "endorsement_extreme",
  "colloquial_or_dated",
  "wordy",
  "reading_load",
  "time_frame",
  "negative_affect_term",
  "evaluative_loading",
  "affect_without_object",
  "hypothetical",
  "indicator_fit",
  "surface_redundancy",
  "direction_mixed",
  "published_item_similarity",
];
const SUPPORTED = [...DEFECT, ...ATTRIBUTE].filter(
  (n) => n !== "published_item_similarity",
);

describe("validateActiveFlags", () => {
  it("accepts every supported name; every list name is covered by a spec; no extra spec", () => {
    const r = validateActiveFlags({
      active: SUPPORTED,
      defect: DEFECT,
      attribute: ATTRIBUTE,
    });
    expect(r.ok).toBe(true);
    const covered = new Set(FLAG_SPECS.flatMap((s) => s.covers));
    expect([...covered].sort()).toEqual([...DEFECT, ...ATTRIBUTE].sort());
    if (r.ok) expect(r.keys.filter((k) => k.supported)).toHaveLength(20);
  });

  it("fails published_item_similarity as unsupported", () => {
    expect(
      validateActiveFlags({
        active: ["published_item_similarity"],
        defect: DEFECT,
        attribute: ATTRIBUTE,
      }),
    ).toEqual({
      ok: false,
      flag: "published_item_similarity",
      reason: "unsupported",
    });
  });

  it("fails unknown and duplicate names", () => {
    expect(
      validateActiveFlags({
        active: ["nope"],
        defect: DEFECT,
        attribute: ATTRIBUTE,
      }),
    ).toEqual({
      ok: false,
      flag: "nope",
      reason: "not_in_lists",
    });
    expect(
      validateActiveFlags({
        active: ["jargon", "jargon"],
        defect: DEFECT,
        attribute: ATTRIBUTE,
      }),
    ).toEqual({
      ok: false,
      flag: "jargon",
      reason: "duplicate",
    });
  });

  it("fails a list name without a spec", () => {
    expect(
      validateActiveFlags({
        active: [],
        defect: [...DEFECT, "mystery"],
        attribute: ATTRIBUTE,
      }),
    ).toEqual({
      ok: false,
      flag: "mystery",
      reason: "no_spec",
    });
  });

  it("negation covers two flags and is asked once", () => {
    const both = validateActiveFlags({
      active: ["negation_single", "negation_multiple"],
      defect: DEFECT,
      attribute: ATTRIBUTE,
    });
    expect(both.ok && both.keys.map((k) => k.decisionKey)).toEqual([
      "negation",
    ]);
    const one = validateActiveFlags({
      active: ["negation_single"],
      defect: DEFECT,
      attribute: ATTRIBUTE,
    });
    expect(one.ok && one.keys.map((k) => k.decisionKey)).toEqual(["negation"]);
    const neg = FLAG_SPECS.find((s) => s.decisionKey === "negation")!;
    expect(neg.raisedBy("single")).toEqual(["negation_single"]);
    expect(neg.raisedBy("multiple")).toEqual(["negation_multiple"]);
    expect(neg.raisedBy("none")).toEqual([]);
  });

  it("kindOf reflects swapped lists", () => {
    const r = validateActiveFlags({
      active: ["jargon"],
      defect: DEFECT.filter((n) => n !== "jargon"),
      attribute: [...ATTRIBUTE, "jargon"],
    });
    expect(r.ok && r.kindOf.get("jargon")).toBe("attribute");
  });
});

describe("decisionKeysFor and criterionFor", () => {
  it("returns keys in registry order", () => {
    expect(
      decisionKeysFor(["jargon", "double_barreled", "negation_multiple"]),
    ).toEqual(["double_barreled", "negation", "jargon"]);
  });

  it("builds a valid Criterion with allowUncertain", () => {
    for (const spec of FLAG_SPECS) {
      const c = criterionFor(spec, "q?");
      expect(c.allowUncertain).toBe(true);
      expect(c.key).toBe(spec.decisionKey);
      expect(() => validateCriterion(c)).not.toThrow();
    }
  });
});
