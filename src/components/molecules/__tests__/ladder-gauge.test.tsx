// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LadderGauge } from "../LadderGauge";

afterEach(cleanup);

function pips(tier: number) {
  const { container } = render(<LadderGauge tier={tier} />);
  return Array.from(container.querySelectorAll<HTMLElement>("[data-slot=ladder-pip]"));
}

describe("LadderGauge", () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 3],
    [5, 3],
  ])("tier %i fills %i pips", (tier, expected) => {
    const filled = pips(tier).filter((p) => p.dataset.filled === "true");
    expect(filled.map((p) => p.dataset.rung)).toEqual(
      Array.from({ length: expected }, (_, i) => String(i + 1)),
    );
  });

  it("always hatches pips 4 and 5 and never 1 to 3", () => {
    for (const tier of [0, 3, 5]) {
      cleanup();
      const all = pips(tier);
      expect(all).toHaveLength(5);
      all.forEach((p) =>
        expect(p.className.includes("rung-hatched")).toBe(Number(p.dataset.rung) > 3),
      );
    }
  });

  it("is decorative and has a gate after rung 3", () => {
    const { container } = render(<LadderGauge tier={2} />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll("[data-slot=ladder-gate]")).toHaveLength(1);
  });

  it.each([6, -1, 2.5])("throws naming %s", (tier) => {
    expect(() => render(<LadderGauge tier={tier} />)).toThrow(String(tier));
  });
});
