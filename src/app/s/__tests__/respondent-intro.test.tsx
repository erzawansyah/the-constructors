// @vitest-environment jsdom
// Feature: catalog-respondent, task 7.3.
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  copy: vi.fn(),
  flow: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: async () => ({ data: [state.row], error: null }) }),
}));
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string, values?: Record<string, string | number>) => {
    state.copy(key, values);
    return `TEST ONLY ${key}`;
  },
}));
vi.mock("@/lib/copy/consent", () => ({ consentPolicyKey: () => "consent.data_policy_research" }));
vi.mock("@/lib/config", () => ({ get: () => "TEST ONLY {current} {total}" }));
vi.mock("@/app/actions/submit", () => ({ submitResponse: async () => ({}) }));
vi.mock("@/components/organisms/RespondentFlow", () => ({
  RespondentFlow: (props: { consent: { intro: string } }) => {
    state.flow(props);
    return <p data-testid="intro">{props.consent.intro}</p>;
  },
}));
vi.mock("@/components/templates/PageShell", () => ({
  PageShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/templates/CenteredCard", () => ({
  CenteredCard: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import RespondentPage from "../[token]/page";

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    name: "TEST ONLY scale",
    items: [
      { id: "i1", text: "TEST ONLY one" },
      { id: "i2", text: "TEST ONLY two" },
    ],
    response_format: { options: [{ value: 1, label: "TEST ONLY low" }] },
    data_policy: "research",
    ...overrides,
  };
}

async function renderPage() {
  render(await RespondentPage({ params: Promise.resolve({ token: "TEST ONLY token" }) }));
}

beforeEach(() => {
  state.copy.mockClear();
  state.flow.mockClear();
});
afterEach(cleanup);

describe("respondent intro", () => {
  it("the intro template receives the scale name and the item count", async () => {
    state.row = makeRow();
    await renderPage();
    expect(state.copy).toHaveBeenCalledWith("respondent.intro_template", {
      scale_name: "TEST ONLY scale",
      item_count: 2,
    });
  });

  it("a scale name with markup renders as text", async () => {
    state.row = makeRow({ name: "<b>TEST ONLY</b>" });
    await renderPage();
    expect(state.copy).toHaveBeenCalledWith(
      "respondent.intro_template",
      expect.objectContaining({ scale_name: "<b>TEST ONLY</b>" }),
    );
    expect(document.querySelector("b")).toBeNull();
  });

  it("shows the scale name as text above the card", async () => {
    state.row = makeRow({ name: "<b>TEST ONLY</b>" });
    await renderPage();
    const name = document.querySelector('[data-slot="scale-name"]')!;
    expect(name.textContent).toBe("<b>TEST ONLY</b>");
    expect(name.compareDocumentPosition(screen.getByTestId("intro")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("an external scale gets the same intro as an app-built scale", async () => {
    state.row = makeRow({ source_type: "external" });
    await renderPage();
    const external = state.flow.mock.calls.at(-1)![0].consent.intro;
    state.row = makeRow({ source_type: "app_built" });
    await renderPage();
    expect(state.flow.mock.calls.at(-1)![0].consent.intro).toBe(external);
  });
});
