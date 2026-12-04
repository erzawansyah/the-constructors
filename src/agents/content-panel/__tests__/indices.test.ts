/**
 * Examples for the pure content-panel indices. Values follow from the
 * definitions (I-CVI = A/N, k* = (I-CVI - Pc)/(1 - Pc)). Fixtures are TEST ONLY.
 */
import { describe, expect, it } from "vitest";

import {
  attainableICviValues,
  chanceAgreement,
  iCvi,
  modifiedKappa,
  sCviAve,
  tally,
} from "../indices";

const RELEVANT = new Set(["3", "4"]); // TEST ONLY

describe("content-panel indices", () => {
  it("n = 2, a = 2 gives I-CVI 1 and k* 1", () => {
    const t = tally(["3", "4"], RELEVANT, "count_as_not_relevant");
    expect(t).toEqual({ a: 2, n: 2, uncertain: 0 });
    expect(iCvi(t)).toBe(1);
    expect(modifiedKappa(1, chanceAgreement(2, 2))).toBe(1);
  });

  it("a = 0 gives I-CVI 0", () => {
    const t = tally(["1", "2", "1"], RELEVANT, "count_as_not_relevant");
    expect(iCvi(t)).toBe(0);
  });

  it("exclude_from_denominator with all uncertain gives n = 0 and null I-CVI", () => {
    const t = tally(["uncertain", "uncertain"], RELEVANT, "exclude_from_denominator");
    expect(t).toEqual({ a: 0, n: 0, uncertain: 2 });
    expect(iCvi(t)).toBeNull();
  });

  it("count_as_not_relevant keeps uncertain answers in the denominator", () => {
    const t = tally(["3", "uncertain"], RELEVANT, "count_as_not_relevant");
    expect(t).toEqual({ a: 1, n: 2, uncertain: 1 });
  });

  it("chanceAgreement throws RangeError outside its domain", () => {
    expect(() => chanceAgreement(0, 0)).toThrow(RangeError);
    expect(() => chanceAgreement(51, 1)).toThrow(RangeError);
    expect(() => chanceAgreement(3, -1)).toThrow(RangeError);
    expect(() => chanceAgreement(3, 4)).toThrow(RangeError);
    expect(() => chanceAgreement(2.5, 1)).toThrow(RangeError);
    expect(() => chanceAgreement(3, 1.5)).toThrow(RangeError);
  });

  it("modifiedKappa is null when Pc is 1", () => {
    expect(modifiedKappa(0.5, 1)).toBeNull();
  });

  it("sCviAve ignores null values and is null when none is present", () => {
    expect(sCviAve([1, null, 0.5])).toBe(0.75);
    expect(sCviAve([null, null])).toBeNull();
    expect(sCviAve([])).toBeNull();
  });

  it("attainableICviValues(3) has four values", () => {
    const values = attainableICviValues(3);
    expect(values).toHaveLength(4);
    expect(values[0]).toBe(0);
    expect(values[3]).toBe(1);
  });

  it("attainableICviValues rejects a non-positive judge count", () => {
    expect(() => attainableICviValues(0)).toThrow(RangeError);
  });

  // Worked row from Almanasreh et al. (2019, p. 5): N = 7 experts, A = 6 rated
  // the item relevant, I-CVI = 6/7 = 0.86, k* = 0.85 ("Excellent").
  // The source prints no Pc value. Formula verified by the owner (OD-CP-2b, 4 Dec 2026).
  it("worked value from owner source (OD-CP-2b)", () => {
    const t = { a: 6, n: 7, uncertain: 0 };
    const i = iCvi(t) as number;
    const pc = chanceAgreement(7, 6);
    const kappa = modifiedKappa(i, pc) as number;
    expect(i).toBeCloseTo(0.86, 2);
    expect(kappa).toBeCloseTo(0.85, 2);
    // Derived from the formula C(7, 6) * 0.5^7 = 7/128, not printed in the source.
    expect(pc).toBeCloseTo(7 / 128, 12);
  });
});
