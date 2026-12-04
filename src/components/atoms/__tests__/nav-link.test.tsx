// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { NavLink } from "../NavLink";

afterEach(cleanup);

describe("NavLink", () => {
  it("renders a link with text, href and a decorative arrow", () => {
    const { getByRole } = render(<NavLink href="/x">TEST ONLY go</NavLink>);
    const link = getByRole("link", { name: "TEST ONLY go" });
    expect(link.getAttribute("href")).toBe("/x");
    const svg = link.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(link.getAttribute("data-compact")).toBeNull();
  });

  it("compact: smaller side padding and no arrow below 640 px, the full link above", () => {
    const { getByRole } = render(
      <NavLink href="/x" compact>
        TEST ONLY go
      </NavLink>,
    );
    const link = getByRole("link", { name: "TEST ONLY go" });
    expect(link.getAttribute("data-compact")).toBe("true");
    expect(link.className).toContain("max-[639px]:px-3.5");
    expect(link.querySelector("svg")?.getAttribute("class")).toContain("max-[639px]:hidden");
  });
});
