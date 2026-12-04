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
      observe() { }
      unobserve() { }
      disconnect() { }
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

describe("MeasureBox hero (app-shell-design R-HERO, R-STACK)", () => {
  it("makes the heading the page h1, labelling the form, the textarea and the role group", () => {
    const { container } = render(<MeasureBox {...base} />);
    const h1 = screen.getByRole("heading", { level: 1, name: "T-HEAD" });
    const form = container.querySelector("form[data-slot=measure-box]");
    expect(form?.getAttribute("aria-labelledby")).toBe(h1.id);
    expect(screen.getByRole("textbox").getAttribute("aria-labelledby")).toBe(h1.id);
    expect(screen.getByRole("radiogroup").getAttribute("aria-labelledby")).toBe(h1.id);
    expect(h1.closest("form")).toBeNull();
  });

  it("shows the eyebrow above the heading only when given", () => {
    const { container } = render(<MeasureBox {...base} eyebrow="T-EYEBROW" />);
    const eyebrow = container.querySelector("[data-slot=measure-eyebrow]");
    expect(eyebrow?.textContent).toBe("T-EYEBROW");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(eyebrow!.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    expect(render(<MeasureBox {...base} />).container.querySelector("[data-slot=measure-eyebrow]")).toBeNull();
  });

  it("shows the committee note with eight decorative portraits in committee order, before the Generate button", () => {
    const { container } = render(<MeasureBox {...base} committeeNote="T-NOTE" />);
    const note = container.querySelector("[data-slot=committee-note]");
    expect(note?.textContent).toBe("T-NOTE");
    const stack = note?.querySelector("[data-slot=committee-stack]");
    expect(stack?.getAttribute("aria-hidden")).toBe("true");
    const portraits = [...(stack?.querySelectorAll("[data-slot=member-portrait]") ?? [])];
    expect(portraits.map((p) => p.getAttribute("data-stage"))).toEqual([
      "interviewer",
      "literature",
      "item_writer",
      "language_reviewer",
      "content_panel",
      "structural_screening",
      "simulation",
      "reporter",
    ]);
    for (const p of portraits) {
      expect(p.getAttribute("data-state")).toBe("answered");
      expect(p.querySelector("[data-slot=portrait-prop]")).toBeNull();
    }
    const button = screen.getByRole("button", { name: "T-GO" });
    expect(note!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    expect(render(<MeasureBox {...base} />).container.querySelector("[data-slot=committee-note]")).toBeNull();
  });
});
