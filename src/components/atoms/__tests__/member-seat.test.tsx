// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MemberSeat } from "../MemberSeat";
import { MONOGRAMS } from "@/lib/visual/seat-shapes";
import { SEAT_STATES, type SeatState } from "@/lib/visual/seat-state";

afterEach(cleanup);

const BADGE_STATES: SeatState[] = ["asking", "done", "cancelled", "failed"];

describe("MemberSeat (FR-VIS-14, FR-VIS-15)", () => {
  it("is aria-hidden and not focusable", () => {
    const { container } = render(<MemberSeat stage="literature" state="idle" />);
    const root = container.querySelector('[data-slot="member-seat"]');
    expect(root?.getAttribute("aria-hidden")).toBe("true");
    expect(root?.getAttribute("data-stage")).toBe("literature");
    expect(container.querySelector("svg")?.getAttribute("focusable")).toBe("false");
  });

  it.each(SEAT_STATES)("sets data-state and the right badge for %s", (state) => {
    const { container } = render(<MemberSeat stage="item_writer" state={state} />);
    const root = container.querySelector('[data-slot="member-seat"]');
    expect(root?.getAttribute("data-state")).toBe(state);
    const badge = container.querySelector('[data-slot="seat-badge"]');
    expect(badge !== null).toBe(BADGE_STATES.includes(state));
  });

  it("shows the ping ring only while working", () => {
    for (const state of SEAT_STATES) {
      const { container } = render(<MemberSeat stage="reporter" state={state} />);
      expect(container.querySelector(".seat-ring") !== null).toBe(state === "working");
      cleanup();
    }
  });

  it("has only the monogram as text and no title", () => {
    const { container } = render(<MemberSeat stage="simulation" state="asking" />);
    expect(container.textContent).toBe(MONOGRAMS.simulation);
    expect(container.querySelector("[title], title")).toBeNull();
  });
});
