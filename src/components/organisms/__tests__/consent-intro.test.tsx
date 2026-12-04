// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsentScreen } from "../ConsentScreen";

afterEach(cleanup);

const props = {
  title: "TEST ONLY title",
  intro: "TEST ONLY intro",
  body: "TEST ONLY body",
  agreeLabel: "TEST ONLY agree",
  declineLabel: "TEST ONLY decline",
  declineClosing: "TEST ONLY closing",
  catalogLink: { href: "/", label: "TEST ONLY catalog" },
};

describe("ConsentScreen intro", () => {
  it("shows the intro above the body", () => {
    render(<ConsentScreen {...props} onAgree={vi.fn()} />);
    const intro = screen.getByText("TEST ONLY intro");
    const body = screen.getByText("TEST ONLY body");
    expect(intro.getAttribute("data-slot")).toBe("consent-intro");
    expect(intro.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("still shows the body, agree and decline buttons", () => {
    render(<ConsentScreen {...props} onAgree={vi.fn()} />);
    expect(screen.getByText("TEST ONLY body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TEST ONLY agree" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "TEST ONLY decline" })).toBeTruthy();
  });
  it("decline still shows the closing text", () => {
    render(<ConsentScreen {...props} onAgree={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY decline" }));
    expect(screen.getByText("TEST ONLY closing")).toBeTruthy();
  });
});
