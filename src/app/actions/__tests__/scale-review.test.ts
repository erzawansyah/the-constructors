/**
 * Review actions (report-and-review task 10.1). A fake Session_Client holds one
 * scale and one run. Limits come from a mocked config `get`. All data is TEST ONLY.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/config", () => ({
  get: (_file: string, key: string) => {
    if (key === "review.max_item_chars") return 10; // TEST ONLY
    if (key === "review.max_name_chars") return 8; // TEST ONLY
    throw new Error(`unexpected key ${key}`);
  },
}));

interface Fake {
  scale: Record<string, unknown>;
  runStatus: string | null;
  updates: { patch: Record<string, unknown>; filters: [string, string][] }[];
  readError: string | null;
  writeError: string | null;
}
const fake: Fake = { scale: {}, runStatus: "succeeded", updates: [], readError: null, writeError: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(table: string) {
      return {
        select() {
          const q = {
            eq: () => q,
            select: () => q,
            then(ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) {
              if (table === "scales") {
                return Promise.resolve(
                  fake.readError === null
                    ? { data: [fake.scale], error: null }
                    : { data: null, error: { message: fake.readError } },
                ).then(ok, bad);
              }
              return Promise.resolve({
                data: fake.runStatus === null ? [] : [{ status: fake.runStatus }],
                error: null,
              }).then(ok, bad);
            },
          };
          return q;
        },
        update(patch: Record<string, unknown>) {
          const filters: [string, string][] = [];
          const q = {
            eq(column: string, value: string) {
              filters.push([column, value]);
              return q;
            },
            select: () => q,
            then(ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) {
              fake.updates.push({ patch, filters });
              if (fake.writeError !== null) {
                return Promise.resolve({ data: null, error: { message: fake.writeError } }).then(ok, bad);
              }
              const token = filters.find(([c]) => c === "updated_at")?.[1];
              const fresh = token === fake.scale.updated_at;
              return Promise.resolve({ data: fresh ? [{ id: fake.scale.id }] : [], error: null }).then(ok, bad);
            },
          };
          return q;
        },
      };
    },
  }),
}));

import { deleteItem, editItemText, publishScale, renameScale } from "../scale-review";

const SCALE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TOKEN = "2026-01-01T00:00:00.123456+00:00"; // TEST ONLY
const IDLE = { status: "idle" } as const;
const ALLOWED = ["data_policy", "hide_results", "items", "name", "status"];

function scale(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: SCALE_ID,
    status: "draft",
    creator_role: "scientist",
    pipeline_run_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    updated_at: TOKEN,
    items: [
      { id: "it-1", text: "TEST ONLY one", dimension: "Alpha", reverse_keyed: false, origin: "ai_initial" },
      { id: "it-2", text: "TEST ONLY two", dimension: "Beta", reverse_keyed: false },
    ],
    dimensions: [{ name: "Alpha" }, { name: "Beta" }],
    ...over,
  };
}

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const base = { scale_id: SCALE_ID, updated_at: TOKEN };

beforeEach(() => {
  fake.scale = scale();
  fake.runStatus = "succeeded";
  fake.updates = [];
  fake.readError = null;
  fake.writeError = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("editItemText", () => {
  it("stores the trimmed text and writes only the items key, with the token in the filter", async () => {
    const result = await editItemText(IDLE, form({ ...base, item_id: "it-1", text: "  TEST new  " }));
    expect(result).toEqual({ status: "ok" });
    expect(fake.updates).toHaveLength(1);
    expect(Object.keys(fake.updates[0].patch)).toEqual(["items"]);
    const items = fake.updates[0].patch.items as { id: string; text: string; origin?: string }[];
    expect(items[0]).toMatchObject({ id: "it-1", text: "TEST new", origin: "ai_initial" });
    expect(fake.updates[0].filters).toEqual([
      ["id", SCALE_ID],
      ["status", "draft"],
      ["updated_at", TOKEN],
    ]);
  });

  it("refuses empty text, a too long text, an unknown item", async () => {
    expect(await editItemText(IDLE, form({ ...base, item_id: "it-1", text: "   " }))).toEqual({ status: "error", code: "edit_empty" });
    expect(await editItemText(IDLE, form({ ...base, item_id: "it-1", text: "x".repeat(11) }))).toEqual({ status: "error", code: "edit_too_long" });
    expect(await editItemText(IDLE, form({ ...base, item_id: "it-9", text: "ok" }))).toEqual({ status: "error", code: "edit_unknown_item" });
    expect(fake.updates).toHaveLength(0);
  });

  it("counts code points: an emoji counts once", async () => {
    const ten = "😀".repeat(10);
    expect(await editItemText(IDLE, form({ ...base, item_id: "it-1", text: ten }))).toEqual({ status: "ok" });
    expect(await editItemText(IDLE, form({ ...base, item_id: "it-1", text: ten + "x" }))).toEqual({ status: "error", code: "edit_too_long" });
  });

  it("a stale token returns save_conflict", async () => {
    const result = await editItemText(IDLE, form({ ...base, updated_at: "2000-01-01T00:00:00+00:00", item_id: "it-1", text: "ok" }));
    expect(result).toEqual({ status: "error", code: "save_conflict" });
  });
});

describe("shared refusals", () => {
  it("a bad scale id, a missing token, an unknown scale or a published scale is save_error", async () => {
    expect(await deleteItem(IDLE, form({ scale_id: "nope", updated_at: TOKEN, item_id: "it-1" }))).toEqual({ status: "error", code: "save_error" });
    expect(await deleteItem(IDLE, form({ scale_id: SCALE_ID, item_id: "it-1" }))).toEqual({ status: "error", code: "save_error" });
    fake.scale = scale({ status: "published" });
    expect(await deleteItem(IDLE, form({ ...base, item_id: "it-1" }))).toEqual({ status: "error", code: "save_error" });
    expect(fake.updates).toHaveLength(0);
  });

  it("a database error is logged and its message never returned", async () => {
    fake.writeError = "TEST ONLY secret database detail";
    const result = await deleteItem(IDLE, form({ ...base, item_id: "it-1" }));
    expect(result).toEqual({ status: "error", code: "save_error" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(console.error).toHaveBeenCalled();
  });
});

describe("deleteItem", () => {
  it("removes the item and allows a delete below any minimum", async () => {
    expect(await deleteItem(IDLE, form({ ...base, item_id: "it-1" }))).toEqual({ status: "ok" });
    const items = fake.updates[0].patch.items as { id: string }[];
    expect(items.map((i) => i.id)).toEqual(["it-2"]);
    expect(Object.keys(fake.updates[0].patch)).toEqual(["items"]);
  });

  it("an unknown item is edit_unknown_item", async () => {
    expect(await deleteItem(IDLE, form({ ...base, item_id: "it-9" }))).toEqual({ status: "error", code: "edit_unknown_item" });
  });
});

describe("renameScale", () => {
  it("writes only the name, trimmed", async () => {
    expect(await renameScale(IDLE, form({ ...base, name: "  New  " }))).toEqual({ status: "ok" });
    expect(fake.updates[0].patch).toEqual({ name: "New" });
  });

  it("refuses an empty and a too long name", async () => {
    expect(await renameScale(IDLE, form({ ...base, name: " " }))).toEqual({ status: "error", code: "rename_empty" });
    expect(await renameScale(IDLE, form({ ...base, name: "x".repeat(9) }))).toEqual({ status: "error", code: "rename_too_long" });
  });
});

describe("publishScale", () => {
  it("a Scientist publishes with research, hide_results false, and the form's data_policy is ignored", async () => {
    const result = await publishScale(IDLE, form({ ...base, confirm: "yes", data_policy: "private", hide_results: "hidden" }));
    expect(result).toEqual({ status: "ok" });
    expect(fake.updates[0].patch).toEqual({ data_policy: "research", hide_results: false, status: "published" });
    expect(Object.keys(fake.updates[0].patch).every((k) => ALLOWED.includes(k))).toBe(true);
  });

  it("a Business creator gets private, and hide_results follows the form", async () => {
    fake.scale = scale({ creator_role: "business" });
    await publishScale(IDLE, form({ ...base, confirm: "yes", hide_results: "hidden", data_policy: "research" }));
    expect(fake.updates[0].patch).toEqual({ data_policy: "private", hide_results: true, status: "published" });
    fake.updates = [];
    await publishScale(IDLE, form({ ...base, confirm: "yes", hide_results: "shown" }));
    expect(fake.updates[0].patch).toMatchObject({ hide_results: false });
  });

  it("refuses without the confirmation, without a succeeded run, with no items and with an empty dimension", async () => {
    expect(await publishScale(IDLE, form({ ...base }))).toEqual({ status: "error", code: "publish_not_confirmed" });
    fake.runStatus = "running";
    expect(await publishScale(IDLE, form({ ...base, confirm: "yes" }))).toEqual({ status: "error", code: "publish_run_not_succeeded" });
    fake.runStatus = "succeeded";
    fake.scale = scale({ items: [] });
    expect(await publishScale(IDLE, form({ ...base, confirm: "yes" }))).toEqual({ status: "error", code: "publish_empty" });
    fake.scale = scale({ dimensions: [{ name: "Alpha" }, { name: "Beta" }, { name: "Gamma" }] });
    expect(await publishScale(IDLE, form({ ...base, confirm: "yes" }))).toEqual({ status: "error", code: "publish_dimension_empty" });
    expect(fake.updates).toHaveLength(0);
  });

  it("a draft without a run cannot be published", async () => {
    fake.scale = scale({ pipeline_run_id: null });
    expect(await publishScale(IDLE, form({ ...base, confirm: "yes" }))).toEqual({ status: "error", code: "publish_run_not_succeeded" });
  });
});
