// @vitest-environment jsdom
// visual-committee Tier B: textarea, tagline and role tiles. Every text is TEST ONLY.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MeasureBox } from "../MeasureBox";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const base = {
  heading: "T-HEAD",
  roleLabels: { scientist: "T-SCI", business: "T-BUS" },
  generateLabel: "T-GO",
  validationMessage: "T-INVALID",
  restoredNotice: "T-RESTORED",
  signUpHrefs: { scientist: "/T-SCI-UP", business: "/T-BUS-UP" },
  signedIn: false,
  generate: vi.fn(),
};

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(cleanup);

describe("MeasureBox textarea (FR-VIS-45, FR-VIS-46, FR-VIS-52)", () => {
  it("uses a four-row textarea that keeps two lines", () => {
    render(<MeasureBox {...base} />);
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(box.tagName).toBe("TEXTAREA");
    expect(box.rows).toBe(4);
    fireEvent.change(box, { target: { value: "line one\nline two" } });
    expect(box.value).toBe("line one\nline two");
  });

  it("does not submit the form on Enter in the textarea", () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    const { container } = render(<MeasureBox {...base} />);
    container.querySelector("form")?.addEventListener("submit", onSubmit);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows the tagline and role descriptions when given, and not otherwise", () => {
    const { container } = render(
      <MeasureBox
        {...base}
        tagline="T-TAG"
        roleDescriptions={{ scientist: "T-DESC-SCI", business: "T-DESC-BUS" }}
      />,
    );
    expect(screen.getByText("T-TAG")).toBeTruthy();
    expect(screen.getByText("T-DESC-SCI")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "T-SCI" }).getAttribute("aria-describedby")).toBeTruthy();
    expect(container.querySelectorAll("[data-slot=role-tile] svg[aria-hidden=true]")).toHaveLength(2);
    cleanup();
    const plain = render(<MeasureBox {...base} />);
    expect(plain.container.querySelector("[data-slot=measure-tagline]")).toBeNull();
    expect(plain.container.querySelector("[data-slot=role-tile] p")).toBeNull();
  });

  it("selecting a tile chooses the role", () => {
    render(<MeasureBox {...base} />);
    fireEvent.click(screen.getByRole("radio", { name: "T-BUS" }));
    expect(screen.getByRole("radio", { name: "T-BUS" }).getAttribute("aria-checked")).toBe("true");
  });
});
