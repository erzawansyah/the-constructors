// @vitest-environment jsdom
// Committee motifs: the stripe, the parade and the roster. All texts are TEST ONLY.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CommitteeStripe } from "@/components/atoms/CommitteeStripe";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";

import { CommitteeParade } from "../CommitteeParade";
import { CommitteeRoster } from "../CommitteeRoster";
import { DimensionFeedback } from "../DimensionFeedback";

afterEach(() => cleanup());

describe("CommitteeStripe", () => {
  it("is decorative: one segment per member in committee order and no text", () => {
    const { container } = render(<CommitteeStripe />);
    const stripe = container.querySelector('[data-slot="committee-stripe"]') as HTMLElement;
    expect(stripe.getAttribute("aria-hidden")).toBe("true");
    expect(stripe.textContent).toBe("");
    expect([...stripe.children].map((c) => c.getAttribute("data-stage"))).toEqual(COMMITTEE_STAGES);
  });
});

describe("CommitteeParade", () => {
  it("shows the eight members in committee order, hidden from assistive technology, with no text", () => {
    const { container } = render(<CommitteeParade />);
    const parade = container.querySelector('[data-slot="committee-parade"]') as HTMLElement;
    expect(parade.getAttribute("aria-hidden")).toBe("true");
    expect(parade.textContent).toBe("");
    const portraits = [...parade.querySelectorAll('[data-slot="member-portrait"]')];
    expect(portraits.map((p) => p.getAttribute("data-stage"))).toEqual(COMMITTEE_STAGES);
    expect(portraits.every((p) => p.getAttribute("data-state") === "answered")).toBe(true);
    // The prop chips are left out at this size.
    expect(parade.querySelector('[data-slot="portrait-prop"]')).toBeNull();
  });

  it("the idle tone shows every member in the idle (grey) state", () => {
    const { container } = render(<CommitteeParade tone="idle" size="md" />);
    const portraits = [...container.querySelectorAll('[data-slot="member-portrait"]')];
    expect(portraits).toHaveLength(COMMITTEE_STAGES.length);
    expect(portraits.every((p) => p.getAttribute("data-state") === "idle")).toBe(true);
  });

  it("each seat carries its place for the staggered motion", () => {
    const { container } = render(<CommitteeParade />);
    const seats = [...container.querySelectorAll<HTMLElement>('[data-slot="parade-seat"]')];
    expect(seats.map((s) => s.style.getPropertyValue("--seat"))).toEqual(
      COMMITTEE_STAGES.map((_, i) => String(i)),
    );
  });
});

describe("CommitteeRoster", () => {
  const members = COMMITTEE_STAGES.map((stage, i) => ({
    stage,
    name: `TEST ONLY name ${stage}`,
    role: `TEST ONLY role ${stage}`,
    index: i,
  }));

  it("lists every member in order with the step number in MonoNumber, the name and the role", () => {
    render(<CommitteeRoster label="TEST ONLY roster" members={members} />);
    const region = screen.getByRole("region", { name: "TEST ONLY roster" });
    const items = within(region).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-stage"))).toEqual(COMMITTEE_STAGES);
    items.forEach((li, i) => {
      const stage = COMMITTEE_STAGES[i];
      expect(within(li).getByText(`TEST ONLY name ${stage}`)).toBeTruthy();
      expect(within(li).getByText(`TEST ONLY role ${stage}`)).toBeTruthy();
      const step = li.querySelector('[data-slot="roster-step"]') as HTMLElement;
      expect(step.querySelector('[data-slot="mono-number"]')?.textContent).toBe(String(i + 1));
      // Text sits on the member tint, never on the member colour.
      expect(li.className).toContain("member-tint");
      expect(li.querySelector('[data-slot="member-portrait"]')?.getAttribute("aria-hidden")).toBe("true");
    });
  });
});

describe("DimensionFeedback percentile meter", () => {
  const base = {
    dimensionName: "TEST ONLY dimension",
    percentileTemplate: "TEST ONLY {dimension} {percentile}",
    comparisonCount: 40,
    tierTemplate: "TEST ONLY compared with {count}",
  };

  it("fills a decorative meter to the percentile for tiers with a comparison", () => {
    const { container } = render(<DimensionFeedback {...base} tier={2} percentile={60} />);
    const meter = container.querySelector('[data-slot="percentile-meter"]') as HTMLElement;
    expect(meter.getAttribute("aria-hidden")).toBe("true");
    expect(meter.textContent).toBe("");
    expect((meter.firstElementChild as HTMLElement).style.width).toBe("60%");
  });

  it("keeps the meter inside its track for out-of-range values", () => {
    const { container } = render(<DimensionFeedback {...base} tier={3} percentile={140} />);
    const meter = container.querySelector('[data-slot="percentile-meter"]') as HTMLElement;
    expect((meter.firstElementChild as HTMLElement).style.width).toBe("100%");
  });

  it("shows no meter for the own-mean tier, which has no comparison", () => {
    const { container } = render(
      <DimensionFeedback dimensionName="TEST ONLY dimension" tier={1} ownMean={3.5} tierText="TEST ONLY tier text" />,
    );
    expect(container.querySelector('[data-slot="percentile-meter"]')).toBeNull();
  });
});
