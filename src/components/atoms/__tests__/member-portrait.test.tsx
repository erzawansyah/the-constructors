// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MemberPortrait } from "../MemberPortrait";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import { SEAT_STATES, type SeatState } from "@/lib/visual/seat-state";

afterEach(cleanup);

const BADGE_STATES: SeatState[] = ["asking", "done", "cancelled", "failed"];
const GRAY_STATES: SeatState[] = ["idle", "cancelled", "failed"];

describe("MemberPortrait", () => {
  it("is aria-hidden, not focusable and keeps the stage", () => {
    const { container } = render(<MemberPortrait stage="literature" state="idle" />);
    const root = container.querySelector('[data-slot="member-portrait"]');
    expect(root?.getAttribute("aria-hidden")).toBe("true");
    expect(root?.getAttribute("data-stage")).toBe("literature");
    expect(container.querySelector("svg")?.getAttribute("focusable")).toBe("false");
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 120 140");
  });

  it.each(SEAT_STATES)("sets data-state and the right badge for %s", (state) => {
    const { container } = render(<MemberPortrait stage="item_writer" state={state} />);
    const root = container.querySelector('[data-slot="member-portrait"]');
    expect(root?.getAttribute("data-state")).toBe(state);
    const badge = container.querySelector('[data-slot="seat-badge"]');
    expect(badge !== null).toBe(BADGE_STATES.includes(state));
  });

  it("uses the waiting colours on the asking badge and none for answered", () => {
    const asking = render(<MemberPortrait stage="reporter" state="asking" />);
    const badge = asking.container.querySelector('[data-slot="seat-badge"]');
    expect(badge?.className).toContain("bg-waiting");
    expect(badge?.className).toContain("text-ink-on-waiting");
    cleanup();
    const answered = render(<MemberPortrait stage="reporter" state="answered" />);
    expect(answered.container.querySelector('[data-slot="seat-badge"]')).toBeNull();
  });

  it("is grayscale when idle, cancelled or failed and in colour otherwise", () => {
    for (const state of SEAT_STATES) {
      const { container } = render(<MemberPortrait stage="simulation" state={state} />);
      const cls = container.querySelector("svg")?.getAttribute("class") ?? "";
      expect(/\bgrayscale\b/.test(cls)).toBe(GRAY_STATES.includes(state));
      expect(cls.includes("opacity-45")).toBe(state === "idle");
      cleanup();
    }
  });

  it("draws rings for working, asking and failed only", () => {
    for (const state of SEAT_STATES) {
      const { container } = render(<MemberPortrait stage="reporter" state={state} />);
      const ring = container.querySelector('[data-slot="portrait-ring"]');
      expect(ring !== null).toBe(["working", "asking", "failed"].includes(state));
      cleanup();
    }
    const asking = render(<MemberPortrait stage="reporter" state="asking" />);
    const cls = asking.container.querySelector('[data-slot="portrait-ring"]')?.className ?? "";
    expect(cls.indexOf("var(--card)")).toBeLessThan(cls.indexOf("var(--foreground)"));
  });

  it("shows the ping ring only while working (the animation lives under no-preference in CSS)", () => {
    for (const state of SEAT_STATES) {
      const { container } = render(<MemberPortrait stage="reporter" state={state} />);
      expect(container.querySelector(".seat-ring") !== null).toBe(state === "working");
      cleanup();
    }
  });

  it("fills the circle with the member colour and has no text or title", () => {
    const { container } = render(<MemberPortrait stage="simulation" state="asking" />);
    expect(container.textContent).toBe("");
    expect(container.querySelector("[title], title, text")).toBeNull();
    const circle = container.querySelector("svg > circle");
    expect(circle?.getAttribute("fill")).toBe(AGENT_COLORS.simulation.color);
  });

  it("draws glasses only for members who wear them", () => {
    const withGlasses = render(<MemberPortrait stage="literature" state="done" />);
    expect(withGlasses.container.querySelectorAll("path[stroke]").length).toBe(3);
    cleanup();
    const without = render(<MemberPortrait stage="interviewer" state="done" />);
    expect(without.container.querySelectorAll("path[stroke]").length).toBe(0);
  });
});

describe("MemberPortrait prop chip (app-shell-design R-STACK)", () => {
  it("shows the prop chip by default and leaves it out with hideProp", () => {
    const { container, rerender } = render(<MemberPortrait stage="reporter" state="answered" size="sm" />);
    expect(container.querySelector('[data-slot="portrait-prop"]')).not.toBeNull();
    rerender(<MemberPortrait stage="reporter" state="answered" size="sm" hideProp />);
    expect(container.querySelector('[data-slot="portrait-prop"]')).toBeNull();
    expect(container.querySelector('[data-slot="member-portrait"]')?.getAttribute("aria-hidden")).toBe("true");
  });
});
