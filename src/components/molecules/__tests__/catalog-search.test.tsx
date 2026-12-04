// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CatalogSearch } from "../CatalogSearch";

afterEach(cleanup);

const props = {
  label: "TEST ONLY label",
  placeholder: "TEST ONLY placeholder",
  buttonLabel: "TEST ONLY go",
  defaultValue: "TEST ONLY term",
  maxLength: 12, // TEST ONLY
};

describe("CatalogSearch", () => {
  it("renders a GET form to / with an input named q", () => {
    render(<CatalogSearch {...props} />);
    const form = screen.getByRole("search");
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/");
    expect(screen.getByRole("searchbox").getAttribute("name")).toBe("q");
  });
  it("shows the default value", () => {
    render(<CatalogSearch {...props} />);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("TEST ONLY term");
  });
  it("sets maxLength", () => {
    render(<CatalogSearch {...props} />);
    expect(screen.getByRole("searchbox").getAttribute("maxlength")).toBe("12");
  });
  it("keeps the visually hidden label as the field's accessible name (app-shell-design R-CATALOG)", () => {
    const { container } = render(<CatalogSearch {...props} />);
    expect(screen.getByRole("searchbox", { name: "TEST ONLY label" })).toBeTruthy();
    expect(container.querySelector("label")?.className).toContain("sr-only");
  });
  it("has a submit button with the given label", () => {
    render(<CatalogSearch {...props} />);
    const button = screen.getByRole("button", { name: "TEST ONLY go" });
    expect(button.getAttribute("type")).toBe("submit");
  });
});
