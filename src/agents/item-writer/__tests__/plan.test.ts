/** Unit tests for the Pool_Plan. All numbers are TEST ONLY. */
import { describe, expect, it } from "vitest";

import { planAdded, planPool, type PlanInput } from "../plan";

const base: PlanInput = {
  dimensions: [
    { id: "d1", indicatorIds: ["i1", "i2", "i3"] },
    { id: "d2", indicatorIds: ["i4"] },
  ],
  targetPerDimension: 5, // TEST ONLY
  multiplier: 1.5, // TEST ONLY
  rounding: "ceil",
};

describe("planPool", () => {
  it("rounds up with ceil (7.5 -> 8) and splits 3/3/2", () => {
    const plan = planPool(base);
    expect(plan.dimensions[0]?.poolTarget).toBe(8);
    expect(plan.dimensions[0]?.indicators.map((i) => i.count)).toEqual([3, 3, 2]);
    expect(plan.dimensions[1]?.indicators).toEqual([{ indicatorId: "i4", count: 8 }]);
    expect(plan.total).toBe(16);
  });

  it("rounds down with floor (7.5 -> 7)", () => {
    const plan = planPool({ ...base, rounding: "floor" });
    expect(plan.dimensions[0]?.poolTarget).toBe(7);
    expect(plan.dimensions[0]?.indicators.map((i) => i.count)).toEqual([3, 2, 2]);
  });

  it("rounds to nearest with round (7.5 -> 8)", () => {
    expect(planPool({ ...base, rounding: "round" }).dimensions[0]?.poolTarget).toBe(8);
  });

  it("raises the pool target to the indicator count when the target is smaller", () => {
    const plan = planPool({
      ...base,
      dimensions: [{ id: "d1", indicatorIds: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] }],
    });
    expect(plan.dimensions[0]?.poolTarget).toBe(10);
    expect(plan.dimensions[0]?.indicators.every((i) => i.count === 1)).toBe(true);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("throws for multiplier %s", (multiplier) => {
    expect(() => planPool({ ...base, multiplier })).toThrow(/pool_multiplier/);
  });

  it.each([0, -2, Number.NaN])("throws for target %s", (targetPerDimension) => {
    expect(() => planPool({ ...base, targetPerDimension })).toThrow(/target_items_per_dimension/);
  });
});

describe("planAdded", () => {
  const plan = planPool(base);

  it("adds poolTarget minus active count, split by the same rule", () => {
    // poolTarget 8, active 6 -> 2 added over 3 indicators
    expect(planAdded(plan, "d1", 6)).toEqual([
      { indicatorId: "i1", count: 1 },
      { indicatorId: "i2", count: 1 },
    ]);
  });

  it("adds at least one item when the dimension is already at or over target", () => {
    expect(planAdded(plan, "d1", 8)).toEqual([{ indicatorId: "i1", count: 1 }]);
    expect(planAdded(plan, "d2", 20)).toEqual([{ indicatorId: "i4", count: 1 }]);
  });

  it("throws for an unknown dimension", () => {
    expect(() => planAdded(plan, "zz", 0)).toThrow(/zz/);
  });
});
