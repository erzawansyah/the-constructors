/** Item id alias examples. All values are TEST ONLY. */
import { describe, expect, it } from "vitest";

import { fromRItemId, mapEgaIds, toRItemId } from "../ids";
import type { EgaResponse } from "../schemas";

describe("item id alias", () => {
  it("maps it-<n> to it_<n> and back", () => {
    expect(toRItemId("it-12")).toBe("it_12");
    expect(fromRItemId("it_12")).toBe("it-12");
  });

  it("a non-matching id throws", () => {
    for (const bad of ["it_1", "item-1", "it-0", "it-01", "it-", "it-1a", "", "it-1 "]) {
      expect(() => toRItemId(bad), bad).toThrow(/does not match it-<n>/);
    }
    for (const bad of ["it-1", "it_0", "it_01", "x_1", ""]) {
      expect(() => fromRItemId(bad), bad).toThrow(/does not match it_<n>/);
    }
  });

  it("mapEgaIds maps every id field of a response", () => {
    const res: EgaResponse = {
      status: "success",
      uva: {
        removed_items: ["it_2", "it_5"],
        removed_wto_scores: {
          it_2: { redundant_with: "it_1", wto: 0.3 },
          it_5: { redundant_with: null, wto: null },
        },
        reason: "r1",
        last_pass_discarded: true,
      },
      bootega: {
        removed_items: ["it_3"],
        removed_stability_scores: { it_3: 0.6 },
        reason: "r2",
        stability_per_item: { it_1: 0.9, it_3: null, it_4: 0.8 },
      },
      retained_items: ["it_1", "it_4"],
      nmi: { initial: 0.5, final: null },
    };
    expect(mapEgaIds(res)).toEqual({
      status: "success",
      uva: {
        removed_items: ["it-2", "it-5"],
        removed_wto_scores: {
          "it-2": { redundant_with: "it-1", wto: 0.3 },
          "it-5": { redundant_with: null, wto: null },
        },
        reason: "r1",
        last_pass_discarded: true,
      },
      bootega: {
        removed_items: ["it-3"],
        removed_stability_scores: { "it-3": 0.6 },
        reason: "r2",
        stability_per_item: { "it-1": 0.9, "it-3": null, "it-4": 0.8 },
      },
      retained_items: ["it-1", "it-4"],
      nmi: { initial: 0.5, final: null },
    });
  });

  it("mapEgaIds throws on an id that is not an R alias", () => {
    const res: EgaResponse = {
      status: "success",
      uva: { removed_items: ["item_1"], removed_wto_scores: {}, reason: "", last_pass_discarded: false },
      bootega: {
        removed_items: [],
        removed_stability_scores: {},
        reason: "",
        stability_per_item: {},
      },
      retained_items: [],
      nmi: { initial: null, final: null },
    };
    expect(() => mapEgaIds(res)).toThrow(/does not match it_<n>/);
  });
});
