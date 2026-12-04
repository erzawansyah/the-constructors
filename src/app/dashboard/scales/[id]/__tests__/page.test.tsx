/**
 * Scale detail page (report-and-review task 11.3, FR-REV-01 to FR-REV-05, FR-REV-14, FR-REV-21).
 * Supabase, config and copy are mocked. All data and texts are TEST ONLY.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/app/actions/scale-review", () => ({
  editItemText: vi.fn(),
  deleteItem: vi.fn(),
  renameScale: vi.fn(),
  publishScale: vi.fn(),
}));
vi.mock("@/app/actions/share-links", () => ({ createShareLink: vi.fn() }));
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string) => `TEST ONLY ${key}`,
}));
vi.mock("@/lib/config/surface-config-error", () => ({
  withConfigErrorSurfaced: <T,>(fn: () => Promise<T>) => fn(),
}));
vi.mock("../../../_lib/sign-out-header", () => ({ SignOutHeader: () => null }));
vi.mock("@/lib/config", () => ({
  get: (_file: string, key: string) => {
    const values: Record<string, unknown> = {
      "content_panel.min_items_per_dimension": 2, // TEST ONLY
      "review.max_item_chars": 50, // TEST ONLY
      "review.max_name_chars": 20, // TEST ONLY
      "badge.rung_template": "TEST ONLY rung {rung} {label}",
      "review.dimension_minimum_warning": "TEST ONLY below {dimension} {count} {minimum}",
    };
    if (!Object.hasOwn(values, key)) throw new Error(`unexpected key ${key}`);
    return values[key];
  },
}));

const state = vi.hoisted(() => ({
  scale: null as Record<string, unknown> | null,
  edits: [] as unknown[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(table: string) {
      const data = () =>
        table === "item_edits" ? state.edits : table === "share_links" ? [] : state.scale === null ? [] : [state.scale];
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        order: () => q,
        maybeSingle: async () => ({ data: state.scale, error: null }),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
          Promise.resolve({ data: data(), error: null }).then(ok, bad),
      };
      return q;
    },
  }),
}));

import { withSiteChrome } from "@/components/templates/__tests__/site-chrome-fixture";

import ScaleDetailPage from "../page";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function scale(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ID,
    name: "TEST ONLY scale",
    construct_name: "TEST ONLY construct",
    status: "draft",
    items: [
      { id: "it-1", text: "TEST ONLY one", dimension: "Alpha", reverse_keyed: false },
      { id: "it-2", text: "TEST ONLY two", dimension: "Alpha", reverse_keyed: false },
      { id: "it-3", text: "TEST ONLY three", dimension: "Beta", reverse_keyed: false },
    ],
    dimensions: [{ name: "Alpha" }, { name: "Beta" }],
    response_format: { options: [{ value: 1, label: "TEST ONLY a" }] },
    data_policy: null,
    hide_results: false,
    response_count: 0,
    validity_tier: 2,
    creator_role: "scientist",
    pipeline_run_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    updated_at: "2026-01-01T00:00:00+00:00",
    ...over,
  };
}

async function render(id = ID): Promise<string> {
  return renderToStaticMarkup(withSiteChrome(await ScaleDetailPage({ params: Promise.resolve({ id }) })));
}

beforeEach(() => {
  state.scale = scale();
  state.edits = [];
});

describe("ScaleDetailPage", () => {
  it("a draft with data_policy null renders the review page and does not throw", async () => {
    const html = await render();
    expect(html).toContain('data-slot="draft-review"');
    expect(html).toContain("TEST ONLY scale");
    expect(html).toContain("/runs/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/report");
    expect(html).not.toContain('data-slot="share-link-manager"');
  });

  it("shows the minimum warning for a dimension under the minimum", async () => {
    const html = await render();
    // Beta has one item, the minimum is two.
    expect(html).toContain("TEST ONLY below Beta");
    expect(html).not.toContain("TEST ONLY below Alpha");
  });

  it("shows the edited label on a draft item that has an edit row", async () => {
    state.edits = [
      { item_id: "it-1", edit_type: "text_changed", previous_text: "a", new_text: "b", created_at: "2026-01-01T00:00:00Z" },
    ];
    const html = await render();
    expect(html).toContain("TEST ONLY review.edited_label");
  });

  it("a published scale renders the read-only detail and the share manager, with the edited label", async () => {
    state.scale = scale({ status: "published", data_policy: "research" });
    state.edits = [
      { item_id: "it-2", edit_type: "text_changed", previous_text: "a", new_text: "b", created_at: "2026-01-01T00:00:00Z" },
    ];
    const html = await render();
    expect(html).toContain('data-slot="scale-detail"');
    expect(html).toContain('data-slot="share-link-manager"');
    expect(html).not.toContain('data-slot="draft-review"');
    expect(html).toContain("TEST ONLY review.edited_label");
  });

  it("another user's scale or a bad id shows the not-found text", async () => {
    state.scale = null;
    expect(await render()).toContain("TEST ONLY dashboard.not_found");
    expect(await render("not-a-uuid")).toContain("TEST ONLY dashboard.not_found");
  });
});
