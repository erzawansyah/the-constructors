// @vitest-environment jsdom
// Feature: run-screen, task 17.9. Requirements 16.11, 16.14.
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ claims: null as object | null }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: state.claims } }) },
    rpc: async () => ({ data: [], error: null }),
  }),
}));
// TEST ONLY copy stand-in: echoes the key.
vi.mock("@/lib/copy/copy", () => ({ copy: (key: string) => `TEST ONLY ${key}` }));
vi.mock("@/lib/config", () => ({
  get: (_file: string, key: string) => (key === "ui.catalog_search_max_chars" ? 50 : "TEST ONLY {rung}"), // TEST ONLY
}));
vi.mock("@/app/actions/generate", () => ({ generateRun: async () => ({}) }));
vi.mock("@/components/organisms/MeasureBox", () => ({ MeasureBox: () => null }));
vi.mock("@/components/organisms/CatalogSection", () => ({ CatalogSection: () => null }));
vi.mock("@/components/templates/PageShell", () => ({
  PageShell: ({ children, header }: { children: ReactNode; header?: ReactNode }) => (
    <div>
      <header data-testid="header">{header}</header>
      <main>{children}</main>
    </div>
  ),
}));

import LandingPage from "../page";

afterEach(cleanup);

describe("LandingPage navigation link", () => {
  it("links to /dashboard with the nav.dashboard_link text when signed in", async () => {
    state.claims = { sub: "TEST ONLY user" };
    render(await LandingPage({ searchParams: Promise.resolve({}) }));
    const link = within(screen.getByTestId("header")).getByRole("link");
    expect(link.getAttribute("href")).toBe("/dashboard");
    expect(link.textContent).toBe("TEST ONLY nav.dashboard_link");
  });

  it("shows no such link when signed out", async () => {
    state.claims = null;
    render(await LandingPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
