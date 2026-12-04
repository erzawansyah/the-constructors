// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RunNotFound } from "../RunNotFound";
import { StageList, type StageListItem } from "../StageList";
import { StubNotice } from "../StubNotice";
import { TerminalPanel } from "../TerminalPanel";

// All texts below are TEST ONLY; real text comes from copy-text.yaml.
afterEach(cleanup);

const ITEMS: StageListItem[] = [
  { key: "a", name: "Stage A", statusLabel: "S-done", tone: "kept", icon: "succeeded" },
  { key: "b", name: "Stage B", statusLabel: "S-asked", tone: "waiting", icon: "asked" },
  { key: "c", name: "Stage C", statusLabel: "S-todo", tone: "neutral", icon: "not_started" },
];

describe("StageList (Requirements 5.2, 5.7, 5.8)", () => {
  it("renders rows in order, marks only the current row, and shows the waiting tone on the asked row", () => {
    const { container } = render(
      <StageList heading="H" currentStepLabel="NOW" currentStage="b" items={ITEMS} />,
    );
    const rows = Array.from(container.querySelectorAll("ol > li"));
    expect(rows.map((r) => r.textContent)).toEqual([
      "Stage AS-done",
      "Stage BNOWS-asked",
      "Stage CS-todo",
    ]);
    const current = rows.filter((r) => r.getAttribute("aria-current") === "step");
    expect(current).toEqual([rows[1]]);
    expect(rows[0].hasAttribute("aria-current")).toBe(false);
    const asked = rows[1].querySelector('[data-slot="run-state-chip"]');
    expect(asked?.getAttribute("data-tone")).toBe("waiting");
    expect(asked?.className).toContain("bg-waiting");
    expect(screen.getByText("NOW")).toBeTruthy();
  });

  it("marks no row when currentStage is null", () => {
    const { container } = render(
      <StageList heading="H" currentStepLabel="NOW" currentStage={null} items={ITEMS} />,
    );
    expect(container.querySelectorAll("[aria-current]").length).toBe(0);
  });
});

describe("StageList answered row (Requirements 16.1, 16.5)", () => {
  it("shows the answered label with a neutral tone and no amber class", () => {
    const items: StageListItem[] = [
      { key: "a", name: "Stage A", statusLabel: "S-answered", tone: "neutral", icon: "answered" },
    ];
    const { container } = render(
      <StageList heading="H" currentStepLabel="NOW" currentStage={null} items={items} />,
    );
    expect(screen.getByText("S-answered")).toBeTruthy();
    const chip = container.querySelector('[data-slot="run-state-chip"]');
    expect(chip?.getAttribute("data-tone")).toBe("neutral");
    expect(chip?.className).not.toContain("bg-waiting");
    expect(container.querySelectorAll("[aria-current]").length).toBe(0);
  });
});

describe("TerminalPanel (Requirements 9.1, 9.2, 9.7, 9.8, 9.10)", () => {
  it("succeeded shows a link to the report page only", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "succeeded", linkText: "REPORT-LINK", href: "/runs/abc/report" }}
        cancelledLabel="CANC"
      />,
    );
    expect(container.textContent).toBe("REPORT-LINK");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/runs/abc/report");
  });

  it("early_end shows no report link", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "early_end", heading: "H", body: "B", stageLine: "S" }}
        cancelledLabel="CANC"
      />,
    );
    expect(container.querySelector("a")).toBeNull();
  });

  it("early_end shows heading, body and stage line", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "early_end", heading: "HEAD", body: "BODY", stageLine: "STAGE" }}
        cancelledLabel="CANC"
      />,
    );
    expect(container.querySelector("h2")?.textContent).toBe("HEAD");
    expect(container.textContent).toBe("HEADBODYSTAGE");
  });

  it("failed shows the config-file line when present", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "failed", body: "FAIL", configFileLine: "FILE-LINE" }}
        cancelledLabel="CANC"
      />,
    );
    expect(container.querySelectorAll("p").length).toBe(2);
    expect(container.textContent).toBe("FAILFILE-LINE");
  });

  it("failed omits the config-file line when null", () => {
    const { container } = render(
      <TerminalPanel
        terminal={{ kind: "failed", body: "FAIL", configFileLine: null }}
        cancelledLabel="CANC"
      />,
    );
    expect(container.querySelectorAll("p").length).toBe(1);
    expect(container.textContent).toBe("FAIL");
  });

  it("cancelled shows the label only", () => {
    const { container } = render(
      <TerminalPanel terminal={{ kind: "cancelled" }} cancelledLabel="CANC" />,
    );
    expect(container.textContent).toBe("CANC");
    expect(container.querySelectorAll("p").length).toBe(1);
  });
});

describe("RunNotFound (Requirement 4.2)", () => {
  it("shows the text and a link to /dashboard", () => {
    render(<RunNotFound text="NOT-FOUND" backLabel="BACK" />);
    expect(screen.getByText("NOT-FOUND")).toBeTruthy();
    const link = screen.getByRole("link", { name: "BACK" });
    expect(link.getAttribute("href")).toBe("/dashboard");
  });
});

describe("StubNotice (Requirement 10.1)", () => {
  it("shows the notice text", () => {
    render(<StubNotice text="STUB-TEXT" />);
    expect(screen.getByText("STUB-TEXT")).toBeTruthy();
  });
});
