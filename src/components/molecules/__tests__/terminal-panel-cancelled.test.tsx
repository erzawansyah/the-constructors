// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CommitteeBench, type CommitteeBenchItem } from "../CommitteeBench";
import { TerminalPanel } from "../TerminalPanel";

afterEach(cleanup);

describe("TerminalPanel cancelledBody (visual-committee FR-VIS-50)", () => {
  it("shows the label once and the body for a cancelled run", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "cancelled" }}
        cancelledLabel="TEST ONLY label"
        cancelledBody="TEST ONLY body"
      />,
    );
    const text = container.textContent ?? "";
    expect(text.split("TEST ONLY label")).toHaveLength(2);
    expect(text).toContain("TEST ONLY body");
  });

  it("shows only the label when no body is given", () => {
    const { container } = render(
      <TerminalPanel terminal={{ kind: "cancelled" }} cancelledLabel="TEST ONLY label" />,
    );
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("ignores cancelledBody for other kinds", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "succeeded", linkText: "TEST ONLY done", href: "/runs/x/report" }}
        cancelledLabel="TEST ONLY label"
        cancelledBody="TEST ONLY body"
      />,
    );
    expect(container.textContent).toBe("TEST ONLY done");
  });
});

describe("CommitteeBench compact (visual-committee FR-VIS-47)", () => {
  const items: CommitteeBenchItem[] = [
    { key: "interviewer", memberName: "TEST ONLY name", roleName: "TEST ONLY role", statusLabel: "TEST ONLY status", tone: "active", status: "running" },
  ];

  it("keeps every text and the seat in the DOM and marks the text sr-only", () => {
    const { container } = render(
      <CommitteeBench heading="TEST ONLY h" currentStepLabel="TEST ONLY cur" currentStage="interviewer" items={items} compact />,
    );
    expect(container.querySelector("[data-slot=bench-text]")?.className).toContain("sr-only");
    for (const t of ["TEST ONLY name", "TEST ONLY role", "TEST ONLY status"]) {
      expect(container.textContent).toContain(t);
    }
    expect(container.querySelector("[data-slot=member-portrait]")).not.toBeNull();
  });

  it("is not sr-only without compact", () => {
    const { container } = render(
      <CommitteeBench heading="TEST ONLY h" currentStepLabel="TEST ONLY cur" currentStage={null} items={items} />,
    );
    expect(container.querySelector("[data-slot=bench-text]")?.className).not.toContain("sr-only");
  });
});
