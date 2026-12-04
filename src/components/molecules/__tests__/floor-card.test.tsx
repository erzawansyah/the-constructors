// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FloorCard } from "../FloorCard";

afterEach(cleanup);

const base = {
  stage: "item_writer",
  memberName: "TEST ONLY member",
  roleName: "TEST ONLY role",
  eyebrow: "TEST ONLY eyebrow",
  statusLabel: "TEST ONLY status",
} as const;

describe("FloorCard", () => {
  it("a working card has one h2 with the member name, a hidden typing indicator, no live region", () => {
    const { container } = render(<FloorCard {...base} state="working" />);
    const headings = container.querySelectorAll("h1,h2,h3,h4,h5,h6");
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("TEST ONLY member");
    expect(container.textContent).toContain("TEST ONLY status");
    expect(container.textContent).toContain("TEST ONLY eyebrow");
    expect(container.querySelector(".typing-dots")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector('[role="status"],[aria-live]')).toBeNull();
  });

  it("an asking card renders its child, keeps one own heading, has no typing dots", () => {
    const { container } = render(
      <FloorCard {...base} state="asking">
        <h2>TEST ONLY child heading</h2>
      </FloorCard>,
    );
    expect(container.querySelectorAll("h2")).toHaveLength(1);
    expect(container.querySelector("h2")?.textContent).toBe("TEST ONLY child heading");
    expect(container.textContent).toContain("TEST ONLY member");
    expect(container.querySelector(".typing-dots")).toBeNull();
    expect(container.querySelector('[data-slot="floor-card"]')?.getAttribute("data-state")).toBe("asking");
  });
});

describe("FloorCard member tint", () => {
  it("takes the member tint as background and keeps the member colour for fills", () => {
    const { container } = render(<FloorCard {...base} state="working" />);
    const card = container.querySelector("[data-slot=floor-card]") as HTMLElement;
    expect(card.className).toContain("member-tint");
    expect(card.style.getPropertyValue("--member-tint").toLowerCase()).toBe("#f8e6d6");
    expect(card.style.getPropertyValue("--member-color").toLowerCase()).toBe("#d98c4a");
  });
});
