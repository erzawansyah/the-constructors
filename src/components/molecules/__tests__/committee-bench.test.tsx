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
      currentStepLabel="TEST ONLY current"
      currentStage={null}
      items={items}
      moreStepsTemplate="TEST ONLY {n} more steps"
      {...over}
    />,
  );
}

describe("CommitteeBench", () => {
  it("renders the items in order", () => {
    const { container } = renderBench();
    const rows = [...container.querySelectorAll("li")];
    expect(rows.map((r) => r.getAttribute("data-stage"))).toEqual(STAGES);
  });

  it("marks only the current row, and none for null", () => {
    const { container, rerender } = renderBench({ currentStage: "item_writer" });
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(container.querySelector('[aria-current="step"]')?.getAttribute("data-stage")).toBe("item_writer");
    rerender(
      <CommitteeBench heading="h" currentStepLabel="c" currentStage={null} items={items} moreStepsTemplate="{n}" />,
    );
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
  });

  it("shows every row's status label in its text", () => {
    const all = STAGES.map((s, i) => item(s, i, STAGE_DISPLAY_STATUS_VALUES[i]));
    const { container } = renderBench({ items: all });
    const rows = [...container.querySelectorAll("li")];
    rows.forEach((r, i) => expect(r.textContent).toContain(all[i].statusLabel));
  });

  it("keeps the waiting chip class on the asked row only", () => {
    const rows = [
      item("interviewer", 0, "answered", "neutral"),
      item("literature", 1, "asked", "waiting"),
    ];
    const { container } = renderBench({ items: rows });
    const chips = container.querySelectorAll('[data-slot="run-state-chip"]');
    expect(chips[0].className).not.toContain("bg-waiting");
    expect(chips[1].className).toContain("bg-waiting");
  });

  it("puts each seat inside an aria-hidden element and hides the progress line", () => {
    const { container } = renderBench();
    for (const seat of container.querySelectorAll('[data-slot="member-portrait"]')) {
      expect(seat.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    const line = container.querySelector(".bg-border");
    expect(line?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps long names, roles and status chips inside a narrow column", () => {
    const long = items.map((it, i) => ({
      ...it,
      status: "running" as const,
      memberName: ["The Interviewer", "The Rehearser"][i % 2],
      roleName: ["Structural semantic screening", "LLM content screening"][i % 2],
      statusLabel: "TEST ONLY Waiting for your answer",
    }));
    const { container } = renderBench({ items: long });
    for (const li of container.querySelectorAll("li")) {
      // Every text element may shrink to the column and wraps (even inside a long word).
      const texts = li.querySelectorAll(":scope > [data-slot=bench-text] > span:not([data-slot=bench-chip])");
      expect(texts.length).toBeGreaterThanOrEqual(2);
      for (const t of texts) {
        expect(t.className).toContain("min-w-0");
        expect(t.className).toContain("w-full");
        expect(t.className).toContain("[overflow-wrap:anywhere]");
      }
      // The chip wrapper lets the badge wrap and drop its fixed height.
      const wrap = li.querySelector("[data-slot=bench-chip]");
      expect(wrap?.className).toContain("min-w-0");
      expect(wrap?.className).toContain("max-w-full");
      expect(wrap?.className).toContain("[&>[data-slot=run-state-chip]]:whitespace-normal");
      expect(wrap?.className).toContain("[&>[data-slot=run-state-chip]]:h-auto");
      expect(li.className).toContain("min-w-0");
    }
  });

  it("shows every step that has started as a full-width row and the rest as one compact row with a count", () => {
    const mixed = [
      item("interviewer", 0, "succeeded", "kept"),
      item("literature", 1, "answered"),
      item("item_writer", 2, "running", "active"),
      ...STAGES.slice(3).map((s, i) => item(s, i + 3)),
    ];
    const { container } = renderBench({ items: mixed, currentStage: "item_writer" });
    const rows = [...container.querySelectorAll("li")];
    expect(rows).toHaveLength(8);
    const full = rows.filter((r) => r.getAttribute("data-collapsed") !== "true");
    const small = rows.filter((r) => r.getAttribute("data-collapsed") === "true");
    expect(full.map((r) => r.getAttribute("data-stage"))).toEqual(["interviewer", "literature", "item_writer"]);
    expect(small).toHaveLength(5);
    for (const r of full) {
      expect(r.className).toContain("w-full");
      expect(r.querySelector('[data-slot="run-state-chip"]')).not.toBeNull();
      expect(r.querySelector('[data-slot="member-portrait"]')?.className).toContain("size-10");
    }
    for (const r of small) {
      // A small greyscale portrait; the member's text stays in the tree, visually hidden.
      const portrait = r.querySelector('[data-slot="member-portrait"]')!;
      expect(portrait.className).toContain("size-8");
      expect(portrait.getAttribute("data-state")).toBe("idle");
      expect(portrait.querySelector("svg")?.getAttribute("class")).toContain("grayscale");
      expect(r.querySelector('[data-slot="bench-text"]')?.className).toContain("sr-only");
      expect(r.querySelector('[data-slot="run-state-chip"]')).toBeNull();
      expect(r.className).toContain("order-2");
    }
    for (const r of full) expect(r.className).toContain("order-1");
    // The count: once, with the number in MonoNumber.
    const more = container.querySelectorAll('[data-slot="bench-more"]');
    expect(more).toHaveLength(1);
    expect(more[0].textContent).toBe("TEST ONLY 5 more steps");
    expect(more[0].querySelector('[data-slot="mono-number"]')?.textContent).toBe("5");
    // Every member still has name, role and status text in the list, in stage order.
    mixed.forEach((m, i) => {
      for (const t of [m.memberName, m.roleName, m.statusLabel]) expect(rows[i].textContent).toContain(t);
    });
    expect(rows.map((r) => r.getAttribute("data-stage"))).toEqual(STAGES);
  });

  it("marks the current row as now: aria-current step, the current-step label and the accent ring", () => {
    const rows = [item("interviewer", 0, "succeeded", "kept"), item("literature", 1, "running", "active")];
    const { container } = renderBench({ items: rows, currentStage: "literature" });
    const current = container.querySelector('[aria-current="step"]') as HTMLElement;
    expect(current.getAttribute("data-stage")).toBe("literature");
    expect(current.querySelector('[data-slot="bench-now"]')?.textContent).toBe("TEST ONLY current");
    expect(current.className).toContain("border-accent-mark");
    expect(container.querySelectorAll('[data-slot="bench-now"]')).toHaveLength(1);
  });

  it("shows the current step as a full row even when its status is not started", () => {
    const { container } = renderBench({ currentStage: "interviewer" });
    const first = container.querySelector('li[data-stage="interviewer"]')!;
    expect(first.getAttribute("data-collapsed")).toBeNull();
    expect(first.getAttribute("aria-current")).toBe("step");
    expect(container.querySelectorAll('li[data-collapsed="true"]')).toHaveLength(7);
    expect(container.querySelector('[data-slot="bench-more"]')?.textContent).toBe("TEST ONLY 7 more steps");
  });

  it("shows no compact row and no count when every step has started", () => {
    const all = STAGES.map((s, i) => item(s, i, "succeeded", "kept"));
    const { container } = renderBench({ items: all });
    expect(container.querySelectorAll('li[data-collapsed="true"]')).toHaveLength(0);
    expect(container.querySelector('[data-slot="bench-more"]')).toBeNull();
    expect(container.querySelectorAll("li")).toHaveLength(8);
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
