/** Selection examples that follow from the definitions. Values are TEST ONLY. */
import { describe, expect, it } from "vitest";

import { selectFinal, type SelectionCandidate } from "../selection";

function cand(
  n: number,
  dim: string,
  over: Partial<SelectionCandidate> = {},
): SelectionCandidate {
  return {
    itemId: `it-${n}`,
    dimensionId: dim,
    iCvi: null,
    kappaStar: null,
    stability: null,
    attributeFlagCount: 0,
    ...over,
  };
}

describe("selectFinal", () => {
  it("picks the two best of three by the given order", () => {
    const res = selectFinal({
      candidates: [
        cand(1, "d1", { iCvi: 0.5 }),
        cand(2, "d1", { iCvi: 0.9 }),
        cand(3, "d1", { iCvi: 0.7 }),
      ],
      dimensionOrder: ["d1"],
      order: ["i_cvi"],
      target: 2,
    });
    expect(res.dimensions).toHaveLength(1);
    expect(res.dimensions[0].selected).toEqual(["it-2", "it-3"]);
    expect(res.dimensions[0].reserve).toEqual(["it-1"]);
  });

  it("ties go to the smaller numeric id (it-2 before it-10)", () => {
    const res = selectFinal({
      candidates: [cand(10, "d1", { iCvi: 0.5 }), cand(2, "d1", { iCvi: 0.5 })],
      dimensionOrder: ["d1"],
      order: ["i_cvi"],
      target: 1,
    });
    expect(res.dimensions[0].selected).toEqual(["it-2"]);
    expect(res.dimensions[0].reserve).toEqual(["it-10"]);
  });

  it("null ranks last", () => {
    const res = selectFinal({
      candidates: [cand(1, "d1", { stability: null }), cand(2, "d1", { stability: 0.1 })],
      dimensionOrder: ["d1"],
      order: ["stability"],
      target: 1,
    });
    expect(res.dimensions[0].selected).toEqual(["it-2"]);
  });

  it("a dimension with fewer candidates than the target keeps all", () => {
    const res = selectFinal({
      candidates: [cand(1, "d1"), cand(2, "d1")],
      dimensionOrder: ["d1"],
      order: ["i_cvi"],
      target: 5,
    });
    expect(res.dimensions[0].selected).toEqual(["it-1", "it-2"]);
    expect(res.dimensions[0].reserve).toEqual([]);
  });

  it("fewer attribute flags rank first", () => {
    const res = selectFinal({
      candidates: [
        cand(1, "d1", { attributeFlagCount: 2 }),
        cand(2, "d1", { attributeFlagCount: 0 }),
      ],
      dimensionOrder: ["d1"],
      order: ["attribute_flags"],
      target: 1,
    });
    expect(res.dimensions[0].selected).toEqual(["it-2"]);
  });

  it("the order list changes the result", () => {
    const candidates = [
      cand(1, "d1", { iCvi: 0.9, stability: 0.1 }),
      cand(2, "d1", { iCvi: 0.1, stability: 0.9 }),
    ];
    const byCvi = selectFinal({
      candidates,
      dimensionOrder: ["d1"],
      order: ["i_cvi", "stability"],
      target: 1,
    });
    const byStability = selectFinal({
      candidates,
      dimensionOrder: ["d1"],
      order: ["stability", "i_cvi"],
      target: 1,
    });
    expect(byCvi.dimensions[0].selected).toEqual(["it-1"]);
    expect(byStability.dimensions[0].selected).toEqual(["it-2"]);
  });

  it("a later criterion breaks a tie of an earlier one", () => {
    const res = selectFinal({
      candidates: [
        cand(1, "d1", { iCvi: 0.5, kappaStar: 0.2 }),
        cand(2, "d1", { iCvi: 0.5, kappaStar: 0.8 }),
      ],
      dimensionOrder: ["d1"],
      order: ["i_cvi", "kappa_star"],
      target: 1,
    });
    expect(res.dimensions[0].selected).toEqual(["it-2"]);
  });

  it("follows dimensionOrder and skips a dimension with no candidates", () => {
    const res = selectFinal({
      candidates: [cand(1, "b"), cand(2, "a")],
      dimensionOrder: ["a", "empty", "b"],
      order: ["i_cvi"],
      target: 1,
    });
    expect(res.dimensions.map((d) => d.dimensionId)).toEqual(["a", "b"]);
  });
});
