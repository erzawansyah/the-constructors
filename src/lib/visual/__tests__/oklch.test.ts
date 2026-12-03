import { describe, expect, it } from "vitest";

import { contrast, luminance, mixOklab, parseOklch } from "./oklch";

const BLACK = parseOklch("oklch(0 0 0)");
const WHITE = parseOklch("oklch(1 0 0)");

describe("oklch helper", () => {
  it("black on white is 21", () => {
    expect(Math.abs(contrast(BLACK, WHITE) - 21)).toBeLessThan(1e-9);
  });

  it("white on white is 1", () => {
    expect(contrast(WHITE, WHITE)).toBeCloseTo(1, 12);
  });

  it("mid grey matches a hand computation", () => {
    // oklch(0.5 0 0): L = 0.5, a = b = 0, so l' = m' = s' = 0.5.
    // Cubed: 0.125 each. Linear r = 0.125 * (4.0767416621 - 3.3077115913
    // + 0.2309699292) = 0.125 * 1.0 = 0.125; g and b are the same (rows sum to 1).
    // Luminance = 0.125. Against white (1): (1 + 0.05) / (0.125 + 0.05) = 6.0.
    // Against black (0): (0.125 + 0.05) / 0.05 = 3.5.
    const grey = parseOklch("oklch(0.5 0 0)");
    expect(luminance(grey)).toBeCloseTo(0.125, 8);
    expect(contrast(grey, WHITE)).toBeCloseTo(6.0, 6);
    expect(contrast(grey, BLACK)).toBeCloseTo(3.5, 6);
  });

  it("mixes in oklab by share", () => {
    const mid = mixOklab(BLACK, WHITE, 0.5);
    expect(mid.L).toBeCloseTo(0.5, 12);
  });

  it("rejects a value it cannot read", () => {
    expect(() => parseOklch("oklch(1 0 0 / 10%)")).toThrow(/Cannot read/);
  });
});
