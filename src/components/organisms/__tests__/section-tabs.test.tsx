// @vitest-environment jsdom
// Tabs that keep the report and the draft review short: one report section and one
// dimension card show at a time. All texts and ids are TEST ONLY.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DimensionBars } from "@/components/molecules/DimensionBars";
import type { ItemEditRowLabels, ReviewAction } from "@/components/molecules/ItemEditRow";
import { ReportSection } from "@/components/molecules/ReportSection";
import type { ReviewErrorCode } from "@/lib/review/state";

import { ReportTabs, type ReportTabsEntry } from "../report/ReportTabs";
import { ReviewItems } from "../ReviewItems";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", window.location.pathname);
});

const ENTRIES: ReportTabsEntry[] = [
  { id: "t-one", label: "TEST ONLY one", stage: "literature" },
  { id: "t-two", label: "TEST ONLY two", stage: "item_writer", count: 24 },
  { id: "t-three", label: "TEST ONLY three", count: 7 },
];

function renderTabs() {
  return render(
    <>
      <ReportTabs label="TEST ONLY tabs" entries={ENTRIES} />
      {ENTRIES.map((entry) => (
        <ReportSection key={entry.id} id={entry.id} heading={`TEST ONLY heading ${entry.id}`}>
          <p>TEST ONLY body</p>
        </ReportSection>
      ))}
    </>,
  );
}

const hidden = (id: string) => document.getElementById(id)?.getAttribute("data-tab-hidden") === "true";

describe("ReportTabs", () => {
  it("keeps every tile a link to its section, in order, inside a navigation hidden in print", () => {
    renderTabs();
    const nav = screen.getByRole("navigation", { name: "TEST ONLY tabs" });
    expect(nav.getAttribute("data-slot")).toBe("report-toc");
    expect(nav.getAttribute("data-print")).toBe("hide");
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["#t-one", "#t-two", "#t-three"]);
  });

  it("opens the first section and hides the others on screen only (the attribute, not removal)", () => {
    renderTabs();
    expect(hidden("t-one")).toBe(false);
    expect(hidden("t-two")).toBe(true);
    expect(hidden("t-three")).toBe(true);
    // Every section stays in the document, so print and assistive search keep them.
    for (const entry of ENTRIES) expect(document.getElementById(entry.id)).not.toBeNull();
    const nav = screen.getByRole("navigation", { name: "TEST ONLY tabs" });
    expect(within(nav).getAllByRole("link")[0].getAttribute("aria-current")).toBe("true");
  });

  it("a click opens that section, marks the tile current and puts the section in the address", () => {
    renderTabs();
    const nav = screen.getByRole("navigation", { name: "TEST ONLY tabs" });
    const links = within(nav).getAllByRole("link");
    fireEvent.click(links[1]);
    expect(hidden("t-one")).toBe(true);
    expect(hidden("t-two")).toBe(false);
    expect(links[1].getAttribute("aria-current")).toBe("true");
    expect(links[0].getAttribute("aria-current")).toBeNull();
    expect(window.location.hash).toBe("#t-two");
  });

  it("a section named in the address opens first", () => {
    window.history.replaceState(null, "", "#t-three");
    renderTabs();
    expect(hidden("t-three")).toBe(false);
    expect(hidden("t-one")).toBe(true);
  });

  it("shows a row count through MonoNumber and a decorative portrait for the member's sections", () => {
    renderTabs();
    const nav = screen.getByRole("navigation", { name: "TEST ONLY tabs" });
    const [one, two, three] = within(nav).getAllByRole("link");
    expect(one.querySelector('[data-slot="report-tab-count"]')).toBeNull();
    expect(two.querySelector('[data-slot="report-tab-count"] [data-slot="mono-number"]')?.textContent).toBe("24");
    expect(two.querySelector('[data-slot="member-portrait"]')?.getAttribute("data-stage")).toBe("item_writer");
    expect(two.className).toContain("member-tint");
    // A section of mixed or human work has no member portrait.
    expect(three.querySelector('[data-slot="member-portrait"]')).toBeNull();
    expect(three.textContent).toBe("7TEST ONLY three");
  });

  it("removes the marks when it leaves the page", () => {
    const view = renderTabs();
    view.unmount();
    expect(document.querySelector("[data-tab-hidden]")).toBeNull();
  });
});

describe("DimensionBars", () => {
  it("shows each dimension with its count in MonoNumber and a bar scaled to the largest", () => {
    const { container } = render(
      <DimensionBars
        rows={[
          { name: "TEST ONLY a", count: 8 },
          { name: "TEST ONLY b", count: 4 },
        ]}
      />,
    );
    const rows = [...container.querySelectorAll("li")];
    expect(rows.map((li) => li.textContent)).toEqual(["TEST ONLY a8", "TEST ONLY b4"]);
    expect(container.querySelectorAll('[data-slot="mono-number"]')).toHaveLength(2);
    const fills = [...container.querySelectorAll<HTMLElement>('[data-slot="dimension-bar-fill"]')];
    expect(fills.map((f) => f.style.width)).toEqual(["100%", "50%"]);
    expect(fills.every((f) => f.parentElement?.getAttribute("aria-hidden") === "true")).toBe(true);
  });
});

const LABELS: ItemEditRowLabels = {
  ai: "T-AI",
  edited: "T-EDITED",
  added: "T-ADDED",
  edit: "T-EDIT",
  save: "T-SAVE",
  cancel: "T-CANCEL",
  delete: "T-DELETE",
  deleteConfirm: "T-SURE",
  textField: "T-TEXT",
};
const ok: ReviewAction = async () => ({ status: "ok" });

function renderReview(dimensions: string[], minimum: number) {
  const items = [
    { id: "it-1", text: "TEST ONLY one", dimension: "Alpha", reverse_keyed: false },
    { id: "it-2", text: "TEST ONLY two", dimension: "Alpha", reverse_keyed: false },
    { id: "it-3", text: "TEST ONLY three", dimension: "Beta", reverse_keyed: false },
  ].filter((item) => dimensions.includes(item.dimension));
  return render(
    <ReviewItems
      scaleId="T-SCALE"
      updatedAt="T-TOKEN"
      items={items}
      dimensions={dimensions}
      minimum={minimum}
      warningTemplate="T-WARN {dimension} {count} {minimum}"
      editedItemIds={[]}
      addedItemIds={[]}
      maxItemChars={50}
      labels={LABELS}
      errorTexts={{} as Record<ReviewErrorCode, string>}
      editAction={ok}
      deleteAction={ok}
    />,
  );
}

const card = (container: HTMLElement, index: number) =>
  container.querySelectorAll<HTMLElement>('[data-slot="review-dimension"]')[index];

describe("ReviewItems dimension tabs", () => {
  it("one tab per dimension with the item count in MonoNumber; the first dimension opens", () => {
    const { container } = renderReview(["Alpha", "Beta"], 1);
    const tabs = [...container.querySelectorAll<HTMLElement>('[data-slot="review-dimension-tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(["2Alpha", "1Beta"]);
    expect(tabs[0].querySelector('[data-slot="mono-number"]')?.textContent).toBe("2");
    expect(tabs[0].getAttribute("aria-pressed")).toBe("true");
    expect(card(container, 0).getAttribute("data-tab-hidden")).toBeNull();
    expect(card(container, 1).getAttribute("data-tab-hidden")).toBe("true");
    // Both cards stay in the document.
    expect(container.querySelectorAll('[data-slot="review-dimension"]')).toHaveLength(2);
  });

  it("a click opens that dimension card", () => {
    const { container } = renderReview(["Alpha", "Beta"], 1);
    const tabs = [...container.querySelectorAll<HTMLElement>('[data-slot="review-dimension-tab"]')];
    fireEvent.click(tabs[1]);
    expect(tabs[1].getAttribute("aria-pressed")).toBe("true");
    expect(card(container, 0).getAttribute("data-tab-hidden")).toBe("true");
    expect(card(container, 1).getAttribute("data-tab-hidden")).toBeNull();
  });

  it("opens the first dimension under the minimum first, so its warning is on screen", () => {
    const { container } = renderReview(["Alpha", "Beta"], 2);
    expect(card(container, 1).getAttribute("data-tab-hidden")).toBeNull();
    expect(card(container, 1).querySelector('[data-slot="dimension-warning"]')).not.toBeNull();
    expect(card(container, 0).getAttribute("data-tab-hidden")).toBe("true");
  });

  it("a scale with one dimension has no tabs and shows its card", () => {
    const { container } = renderReview(["Alpha"], 1);
    expect(container.querySelector('[data-slot="review-dimension-tabs"]')).toBeNull();
    expect(card(container, 0).getAttribute("data-tab-hidden")).toBeNull();
  });
});
