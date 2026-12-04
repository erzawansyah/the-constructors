// @vitest-environment jsdom
/** BrandMark (app-shell-design R-HEADER). Texts are TEST ONLY. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { STAGE_ORDER } from "@/pipeline/registry";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";

import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";

import { BrandMark } from "../BrandMark";

afterEach(cleanup);

describe("BrandMark", () => {
  it("COMMITTEE_STAGES lists the members in Stage_Order", () => {
    expect(COMMITTEE_STAGES).toEqual([...STAGE_ORDER]);
  });

  it("is a link home named by the brand, with eight decorative dots in the member colours", () => {
    const { container } = render(<BrandMark name="TEST ONLY brand" href="/" />);
    const link = screen.getByRole("link", { name: "TEST ONLY brand" });
    expect(link.getAttribute("href")).toBe("/");
    const dots = container.querySelector('[data-slot="brand-dots"]');
    expect(dots?.getAttribute("aria-hidden")).toBe("true");
    const items = [...(dots?.querySelectorAll("i") ?? [])];
    expect(items.map((i) => i.getAttribute("data-stage"))).toEqual([...STAGE_ORDER]);
    items.forEach((item, index) => {
      const stage = STAGE_ORDER[index];
      // jsdom normalises the hex colour to rgb(); compare the channels.
      const hex = AGENT_COLORS[stage].color;
      const rgb = [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16)).join(", ");
      expect(item.style.backgroundColor).toBe(`rgb(${rgb})`);
    });
    expect(link.textContent).toBe("TEST ONLY brand");
  });
});
