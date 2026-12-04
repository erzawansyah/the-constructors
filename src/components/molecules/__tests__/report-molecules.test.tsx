// @vitest-environment jsdom
// report-and-review task 9.1. FR-REP-49, FR-REP-52, FR-REP-54. All texts are TEST ONLY.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ItemLabelChip } from "../ItemLabelChip";
import { PrintButton } from "../PrintButton";
import { ReportSection } from "../ReportSection";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ReportSection", () => {
  it("names the section by its heading", () => {
    render(
      <ReportSection id="items" heading="T-HEAD">
        <p>T-BODY</p>
      </ReportSection>,
    );
    const section = screen.getByRole("region", { name: "T-HEAD" });
    expect(section.getAttribute("id")).toBe("items");
    expect(section.getAttribute("aria-labelledby")).toBe("items-heading");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("T-HEAD");
    expect(screen.getByText("T-BODY")).toBeTruthy();
  });
});

describe("ItemLabelChip", () => {
  it("shows its text and its kind", () => {
    const { container } = render(<ItemLabelChip text="T-CHIP" kind="edited" />);
    expect(screen.getByText("T-CHIP")).toBeTruthy();
    expect(container.querySelector('[data-kind="edited"]')).not.toBeNull();
  });
});

describe("PrintButton", () => {
  it("calls window.print and is hidden when printing", () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(<PrintButton label="T-PRINT" />);
    const button = screen.getByRole("button", { name: "T-PRINT" });
    expect(button.getAttribute("data-print")).toBe("hide");
    fireEvent.click(button);
    expect(print).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe("ReportTable scroll box", () => {
  it("scrolls inside its own focusable box and keeps the table", async () => {
    const { ReportTable } = await import("../ReportTable");
    const { container } = render(<ReportTable columns={["TEST ONLY a"]} rows={[["TEST ONLY b"]]} />);
    const box = container.querySelector("[data-slot=report-table-scroll]") as HTMLElement;
    expect(box.className).toContain("overflow-x-auto");
    expect(box.getAttribute("tabindex")).toBe("0");
    expect(box.querySelector("table[data-slot=report-table]")).not.toBeNull();
  });
});
