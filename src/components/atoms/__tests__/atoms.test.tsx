// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MonoNumber } from "../MonoNumber";
import { RunStateChip } from "../RunStateChip";
import { StatusLabel } from "../StatusLabel";
import { SubmitButton } from "../SubmitButton";

// Sample texts below are TEST ONLY; real labels come from copy-text.yaml.
afterEach(cleanup);

describe("MonoNumber (Requirement 2.2)", () => {
  it("renders a numeric value with the mono font class", () => {
    render(<MonoNumber value={42} />);
    const el = screen.getByText("42");
    expect(el.getAttribute("data-slot")).toBe("mono-number");
    expect(el.classList.contains("font-mono")).toBe(true);
    expect(el.classList.contains("tabular-nums")).toBe(true);
  });

  it("renders a string value and keeps the mono class when a className is added", () => {
    render(<MonoNumber value="12 / 30" className="text-sm" />);
    const el = screen.getByText("12 / 30");
    expect(el.classList.contains("font-mono")).toBe(true);
    expect(el.classList.contains("text-sm")).toBe(true);
  });
});

describe("SubmitButton (Requirement 8.12)", () => {
  it("is disabled and busy while pending", () => {
    render(<SubmitButton label="Test submit" pending={true} />);
    const button = screen.getByRole("button", { name: "Test submit" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("type")).toBe("submit");
  });

  it("is enabled when not pending and not disabled", () => {
    render(<SubmitButton label="Test submit" pending={false} />);
    const button = screen.getByRole("button", { name: "Test submit" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
  });

  it("is disabled when not pending but disabled is set", () => {
    render(<SubmitButton label="Test submit" pending={false} disabled={true} />);
    const button = screen.getByRole("button", { name: "Test submit" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("accent rename (visual-committee FR-VIS-03, FR-VIS-04)", () => {
  it("gives an active chip the accent-mark classes, not bg-accent/", () => {
    render(<RunStateChip label="TEST ONLY active" tone="active" />);
    const cls = screen.getByText("TEST ONLY active").className;
    expect(cls).toContain("accent-mark");
    expect(cls).not.toContain("bg-accent/");
  });

  it("gives a draft StatusLabel neutral classes, not amber", () => {
    render(<StatusLabel label="TEST ONLY draft" status="draft" />);
    expect(screen.getByText("TEST ONLY draft").className).not.toContain(
      "waiting",
    );
  });
});
