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
      <CommitteeBench heading="h" currentStepLabel="c" currentStage={null} items={items} />,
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
        expect(t.className).toContain("min-[760px]:text-center");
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

  it("renders a member name of __proto__ as text", () => {
    const odd = [{ ...item("interviewer", 0), memberName: "__proto__" }];
    const { container } = renderBench({ items: odd });
    expect(container.textContent).toContain("__proto__");
  });
});
