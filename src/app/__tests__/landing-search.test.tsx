// @vitest-environment jsdom
// Feature: catalog-respondent, tasks 6.4/6.5. Mocks follow landing-nav.test.tsx.
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  error: null as { message: string } | null,
  rpc: vi.fn(),
  section: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: null } }) },
    rpc: async (name: string, args: unknown) => {
      state.rpc(name, args);
      return { data: state.rows, error: state.error };
    },
  }),
}));
// TEST ONLY copy stand-in: echoes the key.
vi.mock("@/lib/copy/copy", () => ({ copy: (key: string) => `TEST ONLY ${key}` }));
vi.mock("@/lib/config", () => ({
  get: (_file: string, key: string) => (key === "ui.catalog_search_max_chars" ? 5 : "TEST ONLY {rung}"), // TEST ONLY
}));
vi.mock("@/app/actions/generate", () => ({ generateRun: async () => ({}) }));
vi.mock("@/components/organisms/MeasureBox", () => ({ MeasureBox: () => null }));
vi.mock("@/components/organisms/CatalogSection", () => ({
  CatalogSection: (props: unknown) => {
    state.section(props);
    return null;
  },
}));
vi.mock("@/components/templates/PageShell", () => ({
  PageShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

import LandingPage from "../page";

type SectionProps = { cards: Record<string, unknown>[]; emptyText: string; error: boolean; errorText: string };
const lastSection = (): SectionProps => state.section.mock.calls.at(-1)![0] as SectionProps;

async function renderPage(q?: string | string[]) {
  render(await LandingPage({ searchParams: Promise.resolve(q === undefined ? {} : { q }) }));
}

beforeEach(() => {
  state.rows = [];
  state.error = null;
  state.rpc.mockClear();
  state.section.mockClear();
});
afterEach(cleanup);

describe("LandingPage search", () => {
  it("no q calls catalog_list with search_term null", async () => {
    await renderPage();
    expect(state.rpc).toHaveBeenCalledWith("catalog_list", { search_term: null });
  });

  it("q calls catalog_list with the trimmed term", async () => {
    await renderPage("  abc  ");
    expect(state.rpc).toHaveBeenCalledWith("catalog_list", { search_term: "abc" });
  });

  it("a long q is cut to the configured max", async () => {
    await renderPage("abcdefghij");
    expect(state.rpc).toHaveBeenCalledWith("catalog_list", { search_term: "abcde" });
  });

  it("no rows with a term shows catalog.search_empty", async () => {
    await renderPage("abc");
    expect(lastSection().emptyText).toBe("TEST ONLY catalog.search_empty");
  });

  it("no rows without a term shows catalog.empty", async () => {
    await renderPage();
    expect(lastSection().emptyText).toBe("TEST ONLY catalog.empty");
  });

  it("an RPC error shows catalog.error with and without a term", async () => {
    state.error = { message: "TEST ONLY boom" };
    await renderPage();
    expect(lastSection().error).toBe(true);
    await renderPage("abc");
    expect(lastSection().error).toBe(true);
    expect(lastSection().errorText).toBe("TEST ONLY catalog.error");
  });

  it("an external row reaches the card with citation, doi and the license text key", async () => {
    state.rows = [
      {
        name: "TEST ONLY scale",
        source_type: "external",
        validity_tier: null,
        response_count: 0,
        catalog_link_token: null,
        citation: "TEST ONLY citation",
        doi: "10.0000/test-only-1",
        license_status: "open",
      },
    ];
    await renderPage();
    expect(lastSection().cards[0]).toMatchObject({
      sourceType: "external",
      citation: "TEST ONLY citation",
      doi: "10.0000/test-only-1",
      licenseText: "TEST ONLY catalog.license_status.open",
      citationLabel: "TEST ONLY catalog.citation_label",
    });
  });
});
