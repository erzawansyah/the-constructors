// @vitest-environment jsdom
// Scale page restyle ("Committee in Color"): header, dimension cards, item rows, warning and publish form.
// All texts and ids are TEST ONLY.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DimensionWarning } from "@/components/molecules/DimensionWarning";
import type { ItemEditRowLabels, ReviewAction } from "@/components/molecules/ItemEditRow";
import type { ReviewErrorCode } from "@/lib/review/state";
import { PublishForm } from "../PublishForm";
import { ReviewHeader } from "../ReviewHeader";
import { ReviewItems } from "../ReviewItems";

afterEach(() => cleanup());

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
const ERROR_TEXTS = new Proxy({}, { get: (_t, code) => `T-ERR-${String(code)}` }) as Record<ReviewErrorCode, string>;

const ITEMS = [
  { id: "it-1", text: "TEST ONLY one", dimension: "Alpha", reverse_keyed: false },
  { id: "it-2", text: "TEST ONLY two", dimension: "Beta", reverse_keyed: false },
  { id: "it-3", text: "TEST ONLY three", dimension: "Beta", reverse_keyed: false },
];

function items(minimum = 1) {
  return render(
    <ReviewItems
      scaleId="T-SCALE"
      updatedAt="T-TOKEN"
      items={ITEMS}
      dimensions={["Alpha", "Beta"]}
      minimum={minimum}
      warningTemplate="T-WARN {dimension} {count} {minimum}"
      editedItemIds={[]}
      addedItemIds={[]}
      maxItemChars={50}
      labels={LABELS}
      errorTexts={ERROR_TEXTS}
      editAction={vi.fn<ReviewAction>(async () => ({ status: "ok" }))}
      deleteAction={vi.fn<ReviewAction>(async () => ({ status: "ok" }))}
    />,
  );
}

describe("ReviewHeader layout", () => {
  it("shows the back link first, then the status chip and eyebrow, then the name as the h1", () => {
    const { container } = render(
      <ReviewHeader
        name="T-NAME"
        tier={3}
        badgeLabel="T-LABEL"
        badgeTemplate="T-RUNG {rung} {label}"
        disclaimers={["T-SCREEN", "T-BUSINESS"]}
        tierNote="T-NOTE"
        report={{ href: "/runs/T/report", label: "T-REPORT" }}
        renameSlot={<span>T-RENAME</span>}
        back={{ href: "/dashboard", label: "T-BACK" }}
        statusLabel="T-DRAFT"
        eyebrow="T-EYEBROW"
      />,
    );
    const back = screen.getByRole("link", { name: "T-BACK" });
    expect(back.getAttribute("href")).toBe("/dashboard");
    const chip = container.querySelector('[data-slot="review-status"]') as HTMLElement;
    expect(chip.textContent).toBe("T-DRAFT");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).toBe("T-NAME");
    const order = [back, chip, screen.getByText("T-EYEBROW"), h1, screen.getByRole("link", { name: "T-REPORT" })];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    const box = container.querySelector('[data-slot="disclaimer-box"]') as HTMLElement;
    expect(within(box).getByText("T-SCREEN")).toBeTruthy();
    expect(within(box).getByText("T-BUSINESS")).toBeTruthy();
  });
});

describe("ReviewItems cards", () => {
  it("one card per dimension with the item count in mono, rows numbered across the scale", () => {
    const { container } = items();
    const cards = [...container.querySelectorAll('[data-slot="review-dimension"]')];
    expect(cards).toHaveLength(2);
    const beta = cards[1] as HTMLElement;
    const heading = within(beta).getByRole("heading", { level: 3 });
    expect(heading.textContent).toBe("Beta (2)");
    expect(heading.querySelector('[data-slot="mono-number"]')?.textContent).toBe("2");
    const numbers = [...container.querySelectorAll('[data-slot="item-number"]')].map((n) => n.textContent);
    expect(numbers).toEqual(["01", "02", "03"]);
  });

  it("the edit state tints the row and counts characters live in mono", () => {
    const { container } = items();
    fireEvent.click(screen.getAllByRole("button", { name: "T-EDIT" })[0]);
    const row = container.querySelector('[data-slot="item-edit-row"][data-editing="true"]') as HTMLElement;
    expect(row).not.toBeNull();
    const count = row.querySelector('[data-slot="item-char-count"]') as HTMLElement;
    expect(count.textContent).toBe(`${"TEST ONLY one".length} / 50`);
    fireEvent.change(screen.getByLabelText("T-TEXT"), { target: { value: "abc" } });
    expect(count.textContent).toBe("3 / 50");
    expect(count.querySelector('[data-slot="mono-number"]')).not.toBeNull();
  });

  it("the delete confirm sits inline with a danger pill", () => {
    items();
    fireEvent.click(screen.getAllByRole("button", { name: "T-DELETE" })[0]);
    const form = screen.getByText("T-SURE").closest("form") as HTMLElement;
    const confirm = within(form).getByRole("button", { name: "T-DELETE" });
    expect(confirm.className).toContain("bg-dropped");
    expect(within(form).getByRole("button", { name: "T-CANCEL" })).toBeTruthy();
  });
});

describe("DimensionWarning", () => {
  it("uses the dropped tint and a decorative alert icon, never the waiting colour", () => {
    const { container } = render(<DimensionWarning dimension="T" count={1} minimum={3} template="{dimension}: {count}/{minimum}" />);
    const warning = container.querySelector('[data-slot="dimension-warning"]') as HTMLElement;
    expect(warning.className).toContain("var(--dropped)");
    expect(warning.className).not.toContain("waiting");
    expect(warning.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("PublishForm pills", () => {
  it("shows the Business choice as pill options and the publish button as the primary pill, disabled until confirmed", () => {
    render(
      <PublishForm
        scaleId="T-SCALE"
        updatedAt="T-TOKEN"
        role="business"
        policySentence="T-POLICY"
        confirmLabel="T-CONFIRM"
        publishLabel="T-PUBLISH"
        hideResults={{ legend: "T-LEGEND", shown: "T-SHOWN", hidden: "T-HIDDEN" }}
        errorTexts={ERROR_TEXTS}
        action={vi.fn<ReviewAction>(async () => ({ status: "ok" }))}
      />,
    );
    const shown = screen.getByLabelText("T-SHOWN").closest("label") as HTMLElement;
    expect(shown.className).toContain("rounded-full");
    const button = screen.getByRole("button", { name: "T-PUBLISH" }) as HTMLButtonElement;
    expect(button.className).toContain("rounded-full");
    expect(button.disabled).toBe(true);
  });
});
