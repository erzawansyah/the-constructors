// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MinutesList, type MinutesItem } from "../MinutesList";

afterEach(cleanup);

const base: MinutesItem[] = [
  { key: "interviewer", memberName: "TEST ONLY A", roleName: "TEST ONLY role A", statusLabel: "TEST ONLY done", tone: "kept", status: "succeeded" },
  { key: "literature", memberName: "TEST ONLY B", roleName: "TEST ONLY role B", statusLabel: "TEST ONLY running", tone: "active", status: "running", summary: "TEST ONLY summary" },
  { key: "item_writer", memberName: "TEST ONLY C", roleName: "TEST ONLY role C", statusLabel: "TEST ONLY idle", tone: "neutral", status: "not_started", summary: "TEST ONLY hidden" },
];

describe("MinutesList", () => {
  it("omits not_started items and keeps order", () => {
    const { container, queryByText } = render(<MinutesList heading="TEST ONLY h" items={base} />);
    const rows = Array.from(container.querySelectorAll("li"));
    expect(rows.map((r) => r.dataset.stage)).toEqual(["interviewer", "literature"]);
    expect(queryByText("TEST ONLY C")).toBeNull();
    expect(queryByText("TEST ONLY hidden")).toBeNull();
  });

  it("shows name, role and status text per entry", () => {
    const { getByText } = render(<MinutesList heading="TEST ONLY h" items={base} />);
    for (const t of ["TEST ONLY A", "TEST ONLY role A", "TEST ONLY done"]) {
      expect(getByText(t)).toBeTruthy();
    }
  });

  it("shows a summary only when non-empty", () => {
    const { container } = render(
      <MinutesList heading="TEST ONLY h" items={[{ ...base[0], summary: "" }, { ...base[1], summary: null }, { ...base[1], key: "reporter", summary: "TEST ONLY s" }]} />,
    );
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("renders summary HTML as text", () => {
    const { container } = render(
      <MinutesList heading="TEST ONLY h" items={[{ ...base[0], summary: "<b>TEST ONLY</b>" }]} />,
    );
    expect(container.querySelector("p b")).toBeNull();
    expect(container.querySelector("p")?.textContent).toBe("<b>TEST ONLY</b>");
  });
});

describe("MinutesList member tint", () => {
  it("gives each row its member tint and colour variables", () => {
    const { container } = render(<MinutesList heading="TEST ONLY h" items={base} />);
    const rows = Array.from(container.querySelectorAll<HTMLElement>("li"));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.className).toContain("member-tint");
      expect(row.style.getPropertyValue("--member-tint")).not.toBe("");
      expect(row.style.getPropertyValue("--member-color")).not.toBe("");
    }
  });

  it("draws the member colour as a 4 px rule inside the left edge, not as a border or shadow on the row", () => {
    const { container } = render(<MinutesList heading="TEST ONLY h" items={base} />);
    for (const row of container.querySelectorAll<HTMLElement>("li")) {
      const rule = row.querySelector('[data-slot="minutes-rule"]') as HTMLElement;
      expect(rule.getAttribute("aria-hidden")).toBe("true");
      expect(rule.className).toContain("w-1");
      expect(rule.className).toContain("bg-[var(--member-color)]");
      expect(row.className).not.toMatch(/border-l|shadow-\[inset_4px/);
      expect(row.className).toContain("rounded-[20px]");
    }
  });

  it("shows a 44 px portrait without the prop chip, name and role on two lines and the status chip below", () => {
    const { container } = render(<MinutesList heading="TEST ONLY h" items={base} />);
    const row = container.querySelector("li")!;
    const portrait = row.querySelector('[data-slot="member-portrait"]')!;
    expect(portrait.className).toContain("size-11");
    expect(row.querySelector('[data-slot="portrait-prop"]')).toBeNull();
    const text = row.querySelector("div")!;
    const parts = [...text.children].map((c) => c.textContent);
    expect(parts.slice(0, 2)).toEqual(["TEST ONLY A", "TEST ONLY role A"]);
    expect(text.children[2].querySelector('[data-slot="run-state-chip"]')).not.toBeNull();
  });
});
