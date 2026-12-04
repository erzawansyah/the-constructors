// @vitest-environment jsdom
/** ThemeToggle (app-shell-design R-TOGGLE). Texts are TEST ONLY. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeToggle } from "../ThemeToggle";

const root = document.documentElement;

afterEach(() => {
  cleanup();
  root.classList.remove("dark");
  window.localStorage.clear();
  vi.restoreAllMocks();
});

/** Lets the MutationObserver callback run. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("ThemeToggle", () => {
  it("is a button named by the label", () => {
    render(<ThemeToggle label="TEST ONLY dark mode" />);
    const button = screen.getByRole("button", { name: "TEST ONLY dark mode" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("switches to dark and back, saving the choice under theme", async () => {
    render(<ThemeToggle label="TEST ONLY dark mode" />);
    const button = screen.getByRole("button", { name: "TEST ONLY dark mode" });
    fireEvent.click(button);
    await flush();
    expect(root.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("theme")).toBe("dark");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    await flush();
    expect(root.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("theme")).toBe("light");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps aria-pressed in step when the class changes for another reason", async () => {
    render(<ThemeToggle label="TEST ONLY dark mode" />);
    const button = screen.getByRole("button", { name: "TEST ONLY dark mode" });
    root.classList.add("dark");
    await flush();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    root.classList.remove("dark");
    await flush();
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("still switches when storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("TEST ONLY blocked storage");
    });
    render(<ThemeToggle label="TEST ONLY dark mode" />);
    const button = screen.getByRole("button", { name: "TEST ONLY dark mode" });
    expect(() => fireEvent.click(button)).not.toThrow();
    await flush();
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("renders both icons, decorative, and aria-pressed false on the server", () => {
    const html = renderToStaticMarkup(<ThemeToggle label="TEST ONLY dark mode" />);
    expect(html).toContain('aria-pressed="false"');
    expect(html.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(2);
    expect(html).toContain("lucide-moon");
    expect(html).toContain("lucide-sun");
  });
});
