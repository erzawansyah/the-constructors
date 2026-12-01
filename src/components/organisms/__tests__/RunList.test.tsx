// @vitest-environment jsdom
// Feature: run-screen, task 12.2. Requirements 11.1, 11.5, 11.6, 11.7, 11.8.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RunList, type RunListItem } from "../RunList";

afterEach(cleanup);

// TEST ONLY values throughout.
const LONG = `TEST ONLY ${"x".repeat(500)} <b>not markup</b>`;

function item(over: Partial<RunListItem>): RunListItem {
  return {
    id: "run-1",
    requestText: "TEST ONLY request",
    statusLabel: "TEST ONLY status",
    tone: "active",
    createdLine: "TEST ONLY created line",
    ...over,
  };
}

describe("RunList", () => {
  it("renders the heading and the empty text when there are no runs", () => {
    render(<RunList heading="TEST ONLY heading" emptyText="TEST ONLY empty" runs={[]} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("TEST ONLY heading");
    expect(screen.getByText("TEST ONLY empty")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("renders links, status labels and created lines in the given order", () => {
    render(
      <RunList
        heading="h"
        emptyText="e"
        runs={[
          item({ id: "a/b", statusLabel: "TEST ONLY first", createdLine: "TEST ONLY line 1" }),
          item({ id: "c", statusLabel: "TEST ONLY second", createdLine: "TEST ONLY line 2" }),
        ]}
      />,
    );
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/runs/a%2Fb", "/runs/c"]);
    expect(links[0].textContent).toContain("TEST ONLY first");
    expect(links[0].textContent).toContain("TEST ONLY line 1");
    expect(links[1].textContent).toContain("TEST ONLY second");
    expect(links[1].textContent).toContain("TEST ONLY line 2");
  });

  it("renders a long Request_Text literally with wrapping classes", () => {
    render(<RunList heading="h" emptyText="e" runs={[item({ requestText: LONG })]} />);
    const el = screen.getByText(LONG);
    expect(el.textContent).toBe(LONG);
    expect(el.className).toContain("min-w-0");
    expect(el.className).toContain("[overflow-wrap:anywhere]");
    expect(el.querySelector("b")).toBeNull();
  });

  it("renders no text line for a null Request_Text", () => {
    render(<RunList heading="h" emptyText="e" runs={[item({ requestText: null })]} />);
    const link = screen.getByRole("link");
    expect(link.textContent).toBe("TEST ONLY statusTEST ONLY created line");
  });
});
