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
});
