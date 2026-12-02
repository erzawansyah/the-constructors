// @vitest-environment jsdom
// Feature: run-screen, task 12.2. Requirements 11.1, 11.2, 11.3, 11.5, 11.6, 11.7, 11.8, 11.9, 11.11.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  runs: { data: [] as unknown[], error: null as { message: string } | null },
  runSelects: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === "pipeline_runs") {
        return {
          select: (cols: string) => {
            state.runSelects.push(cols);
            return Promise.resolve(state.runs);
          },
        };
      }
      const scales = {
        select: () => scales,
        eq: () => scales,
        order: () => Promise.resolve({ data: [], error: null }),
      };
      return scales;
    },
  }),
}));

// TEST ONLY copy stand-in: echoes the key, filling {date}.
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string, values?: Record<string, string>) =>
    values === undefined ? `TEST ONLY ${key}` : `TEST ONLY ${key} ${values.date}`,
}));
vi.mock("@/lib/config", () => ({ get: () => "TEST ONLY {rung}" }));
vi.mock("@/lib/run-screen/run-date", () => ({
  formatRunDate: (iso: string) => `TEST ONLY date ${iso}`,
}));
vi.mock("../_lib/sign-out-header", () => ({ SignOutHeader: () => null }));
vi.mock("@/components/templates/PageShell", () => ({
  PageShell: ({ children, header }: { children: ReactNode; header?: ReactNode }) => (
    <div>
      <header data-testid="header">{header}</header>
      <main data-testid="main">{children}</main>
    </div>
  ),
}));
vi.mock("../_lib/copy-maps", () => ({
  statusLabels: () => ({ draft: "d", published: "p", archived: "a" }),
  rungLabelsByString: () => ({}),
}));

import DashboardPage from "../page";

beforeEach(() => {
  state.runs = { data: [], error: null };
  state.runSelects = [];
});
afterEach(cleanup);

describe("DashboardPage run list", () => {
  it("selects exactly the four run columns", async () => {
    render(await DashboardPage());
    expect(state.runSelects).toEqual(["id, status, request_text, created_at"]);
  });

  it("shows a link to / with the nav.new_run_link text in the header (Requirement 16.12)", async () => {
    render(await DashboardPage());
    const link = within(screen.getByTestId("header")).getByRole("link");
    expect(link.getAttribute("href")).toBe("/");
    expect(link.textContent).toBe("TEST ONLY nav.new_run_link");
  });

  it("rejects with 'Could not load runs:' on a select error", async () => {
    state.runs = { data: [], error: { message: "TEST ONLY boom" } };
    await expect(DashboardPage()).rejects.toThrow("Could not load runs: TEST ONLY boom");
  });

  it("throws naming an unknown status", async () => {
    state.runs = {
      data: [
        { id: "r1", status: "TEST_ONLY_weird", request_text: "x", created_at: "2030-01-01T00:00:00Z" },
      ],
      error: null,
    };
    await expect(DashboardPage()).rejects.toThrow("TEST_ONLY_weird");
  });

  it("shows runs_empty and both headings with no runs", async () => {
    render(await DashboardPage());
    expect(screen.getByText("TEST ONLY dashboard.runs_empty")).toBeTruthy();
    expect(screen.getByText("TEST ONLY dashboard.runs_heading")).toBeTruthy();
    expect(screen.getByText("TEST ONLY dashboard.scales_heading")).toBeTruthy();
  });

  it("orders rows non-terminal first, newest first, with links, labels and created lines", async () => {
    state.runs = {
      data: [
        { id: "done", status: "succeeded", request_text: "TEST ONLY done", created_at: "2030-03-01T00:00:00Z" },
        { id: "old", status: "running", request_text: "TEST ONLY old", created_at: "2030-01-01T00:00:00Z" },
        { id: "new", status: "awaiting_input", request_text: "TEST ONLY new", created_at: "2030-02-01T00:00:00Z" },
      ],
      error: null,
    };
    render(await DashboardPage());
    expect(screen.queryByText("TEST ONLY dashboard.runs_empty")).toBeNull();
    const links = within(screen.getByTestId("main")).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/runs/new", "/runs/old", "/runs/done"]);
    expect(links[0].textContent).toContain("TEST ONLY pipeline_run.status_awaiting_input");
    expect(links[1].textContent).toContain("TEST ONLY pipeline_run.status_running");
    expect(links[2].textContent).toContain("TEST ONLY pipeline_run.status_succeeded");
    expect(links[0].textContent).toContain(
      "TEST ONLY dashboard.run_created_template TEST ONLY date 2030-02-01T00:00:00Z",
    );
  });
});
