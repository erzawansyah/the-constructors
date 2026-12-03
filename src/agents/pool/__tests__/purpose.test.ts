import { describe, expect, it } from "vitest";

import { formatCoveragePurpose, parseCoveragePurpose } from "../purpose";

describe("coverage purpose", () => {
  it("formats and parses the choice purpose", () => {
    expect(formatCoveragePurpose({ step: "choice", dimensionId: "d2" })).toBe(
      "coverage:d2",
    );
    expect(parseCoveragePurpose("coverage:d2", "row-1")).toEqual({
      step: "choice",
      dimensionId: "d2",
    });
  });

  it("formats and parses the merge target purpose", () => {
    expect(
      formatCoveragePurpose({ step: "merge_target", dimensionId: "d10" }),
    ).toBe("coverage_merge:d10");
    expect(parseCoveragePurpose("coverage_merge:d10", "row-1")).toEqual({
      step: "merge_target",
      dimensionId: "d10",
    });
  });

  it.each([null, "", "coverage:", "coverage:d0", "coverage:x1", "coverage_merge:d01", "theory_choice:tc1", "coverage:d1 "])(
    "throws naming the row id for %j",
    (text) => {
      expect(() => parseCoveragePurpose(text, "row-42")).toThrow(/row-42/);
    },
  );

  it("refuses to format a bad dimension id", () => {
    expect(() =>
      formatCoveragePurpose({ step: "choice", dimensionId: "dim" }),
    ).toThrow(/dim/);
  });
});
