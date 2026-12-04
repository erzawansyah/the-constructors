// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CommitteeBench,
  type CommitteeBenchItem,
} from "../CommitteeBench";
import { STAGE_DISPLAY_STATUS_VALUES, type StageDisplayStatus, type Tone } from "@/lib/run-screen/view";
import type { StageName } from "@/pipeline/registry";

afterEach(cleanup);

const STAGES: StageName[] = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
];

function item(key: StageName, i: number, status: StageDisplayStatus = "not_started", tone: Tone = "neutral"): CommitteeBenchItem {
  return {
    key,
    memberName: `TEST ONLY member ${i}`,
    roleName: `TEST ONLY role ${i}`,
    statusLabel: `TEST ONLY status ${status}`,
    tone,
    status,
  };
}

const items = STAGES.map((s, i) => item(s, i));

function renderBench(over: Partial<Parameters<typeof CommitteeBench>[0]> = {}) {
  return render(
    <CommitteeBench
      heading="TEST ONLY steps"
      currentStage={null}
      items={items}
      stepProgressTemplate="TEST ONLY Step {n} of {total}"
      {...over}
    />,
  );
}

const portraitOf = (li: Element) => li.querySelector('[data-slot="member-portrait"]')!;
const detailOf = (c: HTMLElement) => c.querySelector('[data-slot="bench-detail"]') as HTMLElement;

describe("CommitteeBench", () => {
  it("renders the items in order", () => {
    const { container } = renderBench();
    const rows = [...container.querySelectorAll("li")];
    expect(rows.map((r) => r.getAttribute("data-stage"))).toEqual(STAGES);
  });

  it("marks only the current seat, and none for null", () => {
    const { container, rerender } = renderBench({ currentStage: "item_writer" });
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(container.querySelector('[aria-current="step"]')?.getAttribute("data-stage")).toBe("item_writer");
    rerender(
      <CommitteeBench heading="h" currentStage={null} items={items} stepProgressTemplate="{n} {total}" />,
    );
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
  });

  it("shows every seat's status label in its text", () => {
    const all = STAGES.map((s, i) => item(s, i, STAGE_DISPLAY_STATUS_VALUES[i]));
    const { container } = renderBench({ items: all });
    const rows = [...container.querySelectorAll("li")];
    rows.forEach((r, i) => expect(r.textContent).toContain(all[i].statusLabel));
  });

  it("keeps the waiting chip class for an asked member only", () => {
    const rows = [
      item("interviewer", 0, "answered", "neutral"),
      item("literature", 1, "asked", "waiting"),
    ];
    const { container, rerender } = renderBench({ items: rows, currentStage: "literature" });
    const chip = () => container.querySelector('[data-slot="bench-detail"] [data-slot="run-state-chip"]')!;
    expect(chip().className).toContain("bg-waiting");
    expect(chip().textContent).toContain("TEST ONLY status asked");
    rerender(
      <CommitteeBench heading="h" currentStage="interviewer" items={rows} stepProgressTemplate="{n} {total}" />,
    );
    expect(chip().className).not.toContain("bg-waiting");
    expect(chip().textContent).toContain("TEST ONLY status answered");
  });

  it("puts each seat and tooltip inside an aria-hidden element and hides the progress line", () => {
    const { container } = renderBench();
    for (const seat of container.querySelectorAll('[data-slot="member-portrait"]')) {
      expect(seat.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    for (const tip of container.querySelectorAll('[data-slot="bench-tip"]')) {
      expect(tip.getAttribute("aria-hidden")).toBe("true");
    }
    const line = container.querySelector(".bg-border");
    expect(line?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps long names, roles and the status chip inside a narrow column", () => {
    const long = items.map((it, i) => ({
      ...it,
      status: "running" as const,
      memberName: ["The Interviewer", "The Rehearser"][i % 2],
      roleName: ["Structural semantic screening", "LLM content screening"][i % 2],
      statusLabel: "TEST ONLY Waiting for your answer",
    }));
    const { container } = renderBench({ items: long, currentStage: "content_panel" });
    const detail = detailOf(container);
    expect(detail.className).toContain("min-w-0");
    // Every text element may shrink to the column and wraps (even inside a long word).
    const texts = detail.querySelectorAll(":scope > span:not([data-slot=bench-chip])");
    expect(texts).toHaveLength(3);
    for (const t of texts) {
      expect(t.className).toContain("min-w-0");
      expect(t.className).toContain("w-full");
      expect(t.className).toContain("[overflow-wrap:anywhere]");
    }
    expect(detail.textContent).toContain("Structural semantic screening");
    // The chip wrapper lets the badge wrap and drop its fixed height.
    const wrap = detail.querySelector("[data-slot=bench-chip]");
    expect(wrap?.className).toContain("min-w-0");
    expect(wrap?.className).toContain("max-w-full");
    expect(wrap?.className).toContain("[&>[data-slot=run-state-chip]]:whitespace-normal");
    expect(wrap?.className).toContain("[&>[data-slot=run-state-chip]]:h-auto");
  });

  it("renders all eight members as one overlapping row, with no collapsed row", () => {
    const mixed = [
      item("interviewer", 0, "succeeded", "kept"),
      item("literature", 1, "answered"),
      item("item_writer", 2, "running", "active"),
      ...STAGES.slice(3).map((s, i) => item(s, i + 3)),
    ];
    const { container } = renderBench({ items: mixed, currentStage: "item_writer" });
    // One ordered list that never wraps, holding every member in stage order.
    const lists = container.querySelectorAll("ol");
    expect(lists).toHaveLength(1);
    expect(lists[0].className).toContain("flex-nowrap");
    expect(lists[0].className).not.toContain("flex-wrap ");
    const rows = [...lists[0].querySelectorAll(":scope > li")];
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.getAttribute("data-stage"))).toEqual(STAGES);
    // No collapsed row, no count and no full-width rows.
    expect(container.querySelectorAll("[data-collapsed]")).toHaveLength(0);
    expect(container.querySelector('[data-slot="bench-more"]')).toBeNull();
    for (const r of rows) {
      expect(r.className).not.toContain("w-full");
      // Each seat carries a ring in the card colour; the seats after the first overlap it.
      expect(r.className).toMatch(/shadow-\[0_0_0_(2\.5|3)px_var\(--card\)/);
      expect(r.className).toMatch(/-ml-(2\.5|1)/);
      // Only the detail block shows a chip; seats show none.
      expect(r.querySelector('[data-slot="run-state-chip"]')).toBeNull();
      // Every member's name, role and status stay in the list as visually hidden text.
      const text = r.querySelector('[data-slot="bench-text"]')!;
      expect(text.className).toContain("sr-only");
      const i = STAGES.indexOf(r.getAttribute("data-stage") as StageName);
      for (const t of [mixed[i].memberName, mixed[i].roleName, mixed[i].statusLabel]) {
        expect(text.textContent).toContain(t);
      }
    }
    // Finished members: full colour with the kept check badge (answered counts as finished).
    for (const r of rows.slice(0, 2)) {
      const portrait = portraitOf(r);
      expect(portrait.querySelector("svg")?.getAttribute("class")).not.toContain("grayscale");
      expect(portrait.querySelector('[data-slot="seat-badge"]')?.className).toContain("bg-kept");
      expect(portrait.className).toContain("size-10");
    }
    expect(rows[1].getAttribute("data-state")).toBe("answered");
    // Not started: greyscale at 45% opacity, small.
    for (const r of rows.slice(3)) {
      const portrait = portraitOf(r);
      expect(portrait.getAttribute("data-state")).toBe("idle");
      expect(portrait.querySelector("svg")?.getAttribute("class")).toContain("grayscale");
      expect(portrait.querySelector("svg")?.getAttribute("class")).toContain("opacity-45");
      expect(portrait.className).toContain("size-10");
    }
  });

  it("lets the current member step forward: aria-current, larger, raised, with the working ring", () => {
    const rows = [item("interviewer", 0, "succeeded", "kept"), item("literature", 1, "running", "active")];
    const { container } = renderBench({ items: rows, currentStage: "literature" });
    const current = container.querySelector('[aria-current="step"]') as HTMLElement;
    expect(current.getAttribute("data-stage")).toBe("literature");
    expect(portraitOf(current).className).toContain("size-14");
    expect(current.className).toContain("z-10");
    expect(current.className).toContain("var(--accent-mark)");
    // The existing ping ring of a working portrait stays.
    expect(current.querySelector(".seat-ring")).not.toBeNull();
    const other = container.querySelector('li[data-stage="interviewer"]')!;
    expect(portraitOf(other).className).toContain("size-10");
    expect(other.className).not.toContain("z-10");
    // Beside the row: step progress, name, role and status chip of the current member.
    const detail = detailOf(container);
    expect(detail.getAttribute("data-stage")).toBe("literature");
    expect(detail.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 2 of 2");
    expect(detail.querySelectorAll('[data-slot="bench-step"] [data-slot="mono-number"]')).toHaveLength(2);
    expect(detail.textContent).toContain("TEST ONLY member 1");
    expect(detail.textContent).toContain("TEST ONLY role 1");
    expect(detail.querySelector('[data-slot="run-state-chip"]')?.textContent).toContain("TEST ONLY status running");
    expect(container.querySelectorAll('[data-slot="bench-detail"]')).toHaveLength(1);
  });

  it("gives an asking current member the waiting ring", () => {
    const rows = [item("interviewer", 0, "asked", "waiting")];
    const { container } = renderBench({ items: rows, currentStage: "interviewer" });
    const current = container.querySelector('[aria-current="step"]')!;
    expect(current.className).toContain("var(--waiting)");
    expect(current.className).not.toContain("var(--accent-mark)");
  });

  it("shows the current step forward even when its status is not started", () => {
    const { container } = renderBench({ currentStage: "interviewer" });
    const first = container.querySelector('li[data-stage="interviewer"]')!;
    expect(first.getAttribute("aria-current")).toBe("step");
    expect(portraitOf(first).className).toContain("size-14");
    expect(container.querySelectorAll("li")).toHaveLength(8);
    expect(detailOf(container).querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 1 of 8");
  });

  it("shows the last member with its Done chip and step 8 of 8 when the run has finished", () => {
    const all = STAGES.map((s, i) => ({ ...item(s, i, "succeeded", "kept"), statusLabel: "TEST ONLY Done" }));
    const { container } = renderBench({ items: all, currentStage: null });
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
    expect(container.querySelectorAll("li")).toHaveLength(8);
    const detail = detailOf(container);
    expect(detail.getAttribute("data-stage")).toBe("reporter");
    expect(detail.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 8 of 8");
    expect(detail.textContent).toContain("TEST ONLY member 7");
    const chip = detail.querySelector('[data-slot="run-state-chip"]')!;
    expect(chip.textContent).toContain("TEST ONLY Done");
    expect(chip.getAttribute("data-tone")).toBe("kept");
    for (const li of container.querySelectorAll("li")) {
      expect(portraitOf(li).querySelector('[data-slot="seat-badge"]')?.className).toContain("bg-kept");
    }
    const line = container.querySelector(".bg-border") as HTMLElement;
    expect((line.firstElementChild as HTMLElement).style.width).toBe("100%");
  });

  it("features the last member that started when no step is current (failed or cancelled run)", () => {
    const rows = [
      item("interviewer", 0, "succeeded", "kept"),
      item("literature", 1, "failed", "dropped"),
      ...STAGES.slice(2).map((s, i) => item(s, i + 2)),
    ];
    const { container } = renderBench({ items: rows, currentStage: null });
    const detail = detailOf(container);
    expect(detail.getAttribute("data-stage")).toBe("literature");
    expect(detail.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 2 of 8");
    // Failed keeps its existing badge.
    const failed = portraitOf(container.querySelector('li[data-stage="literature"]')!);
    expect(failed.getAttribute("data-state")).toBe("failed");
    expect(failed.querySelector('[data-slot="seat-badge"]')?.className).toContain("text-dropped");
  });

  it("shows each member's name and status in a hover or focus tooltip and adds no tab stops", () => {
    const { container } = renderBench({ currentStage: "literature" });
    const rows = [...container.querySelectorAll("li")];
    rows.forEach((r, i) => {
      const tip = r.querySelector('[data-slot="bench-tip"]')!;
      expect(tip.textContent).toContain(items[i].memberName);
      expect(tip.textContent).toContain(items[i].statusLabel);
      expect(tip.className).toContain("hidden");
      expect(tip.className).toContain("group-hover:flex");
      expect(tip.className).toContain("group-focus-within:flex");
      expect(r.className).toContain("group");
      expect(r.className).toContain("relative");
    });
    expect(container.querySelectorAll("[tabindex]")).toHaveLength(0);
    expect(container.querySelectorAll("a, button, input")).toHaveLength(0);
  });

  it("puts the progress line under the row at the full width of the card", () => {
    const { container } = renderBench();
    const card = container.querySelector('[data-slot="bench-card"]')!;
    const line = card.querySelector('[data-slot="bench-progress"]')!;
    expect(card.lastElementChild).toBe(line);
    expect(line.className).toContain("basis-full");
    expect(card.className).toContain("flex-wrap");
    expect(card.querySelector("ol")!.className).toContain("shrink-0");
  });

  it("fills the decorative progress line with the share of finished steps", () => {
    const rows = STAGES.map((s, i) => item(s, i, i < 2 ? "succeeded" : "not_started", i < 2 ? "kept" : "neutral"));
    const { container } = renderBench({ items: rows });
    const line = container.querySelector(".bg-border") as HTMLElement;
    expect(line.getAttribute("aria-hidden")).toBe("true");
    expect((line.firstElementChild as HTMLElement).style.width).toBe("25%");
  });

  it("renders a member name of __proto__ as text", () => {
    const odd = [{ ...item("interviewer", 0), memberName: "__proto__" }];
    const { container } = renderBench({ items: odd });
    expect(container.textContent).toContain("__proto__");
  });
});
