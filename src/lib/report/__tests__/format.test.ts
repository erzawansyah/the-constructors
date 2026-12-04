/** Tests for src/lib/report/format.ts (report-and-review task 8.1). */
import { describe, expect, it } from "vitest";

import { formatMetric } from "../format";

describe("formatMetric", () => {
  it("rounds to the given decimals", () => {
    expect(formatMetric(0.12345, 2)).toBe("0.12");
    expect(formatMetric(2, 3)).toBe("2.000");
    expect(formatMetric(2.5, 0)).toBe("3");
  });

  it("keeps the sign of a negative value", () => {
    expect(formatMetric(-1.25, 1)).toBe("-1.3");
  });

  it("shows a negative zero as zero", () => {
    expect(formatMetric(-0, 2)).toBe("0.00");
    expect(formatMetric(-0.001, 2)).toBe("0.00");
  });

  it("handles a large value", () => {
    expect(formatMetric(123456789.5, 1)).toBe("123456789.5");
  });

  it("rejects a non-finite value and bad decimals", () => {
    expect(() => formatMetric(Number.NaN, 2)).toThrow(RangeError);
    expect(() => formatMetric(Infinity, 2)).toThrow(RangeError);
    expect(() => formatMetric(1, -1)).toThrow(RangeError);
    expect(() => formatMetric(1, 1.5)).toThrow(RangeError);
  });
});
