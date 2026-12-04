/**
 * Unit tests for MemoryPoolStore and SupabasePoolStore. TEST ONLY fixtures.
 * The Supabase store runs against a fake client object that records calls.
 */
import { describe, expect, it } from "vitest";

import {
  DuplicatePoolEntryError,
  MemoryPoolStore,
  PoolSeqConflictError,
  SupabasePoolStore,
  type PoolStoreClient,
} from "../pool-store";
import type { NewPoolEntry } from "../schemas";
import { itemVersionSubject } from "../subjects";
import { itemVersion } from "./fixtures";

const RUN = "00000000-0000-4000-8000-0000000000a1"; // TEST ONLY
const OTHER_RUN = "00000000-0000-4000-8000-0000000000a2"; // TEST ONLY

function newVersion(n: number, version = 1): NewPoolEntry {
  const p = itemVersion(n, version);
  return { kind: "item_version", subject: itemVersionSubject(p), payload: p };
}

describe("MemoryPoolStore", () => {
  it("assigns increasing seq and loads a record", async () => {
    const store = new MemoryPoolStore();
    const stored = await store.append(RUN, null, [newVersion(1), newVersion(2)]);
    expect(stored.map((e) => e.seq)).toEqual([1, 2]);
    const more = await store.append(RUN, null, [newVersion(3)]);
    expect(more[0].seq).toBe(3);
    const record = await store.load(RUN);
    expect(record.itemIds).toEqual(["it-1", "it-2", "it-3"]);
    expect(record.maxSeq).toBe(3);
  });

  it("keeps runs apart", async () => {
    const store = new MemoryPoolStore();
    await store.append(RUN, null, [newVersion(1)]);
    expect((await store.load(OTHER_RUN)).entries).toEqual([]);
    const b = await store.append(OTHER_RUN, null, [newVersion(1)]);
    expect(b[0].seq).toBe(1);
  });

  it("rejects a duplicate (kind, subject) and stores nothing from the batch", async () => {
    const store = new MemoryPoolStore();
    await store.append(RUN, null, [newVersion(1)]);
    await expect(
      store.append(RUN, null, [newVersion(2), newVersion(1)]),
    ).rejects.toBeInstanceOf(DuplicatePoolEntryError);
    expect((await store.load(RUN)).itemIds).toEqual(["it-1"]);
  });

  it("rejects a duplicate inside one batch", async () => {
    const store = new MemoryPoolStore();
    await expect(
      store.append(RUN, null, [newVersion(1), newVersion(1)]),
    ).rejects.toBeInstanceOf(DuplicatePoolEntryError);
    expect((await store.load(RUN)).entries).toEqual([]);
  });

  it("rejects an entry whose payload fails its schema", async () => {
    const store = new MemoryPoolStore();
    const bad = {
      kind: "item_version",
      subject: "it-1@v1",
      payload: { itemId: "it-1" },
    } as unknown as NewPoolEntry;
    await expect(store.append(RUN, null, [bad])).rejects.toThrow(
      /item_pool_entries row \(kind item_version, subject it-1@v1\)/,
    );
  });
});

const API_MAX_ROWS = 1000; // TEST ONLY: the hosted and local PostgREST cap
type Call = { op: string; args: unknown[] };

interface FakeOptions {
  selectRows?: unknown[];
  insertError?: { code: string; message: string; details?: string } | null;
}

function fakeClient(options: FakeOptions = {}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      calls.push({ op: "from", args: [table] });
      let window: [number, number] | null = null;
      const builder = {
        select(...args: unknown[]) {
          calls.push({ op: "select", args });
          return builder;
        },
        eq(...args: unknown[]) {
          calls.push({ op: "eq", args });
          return builder;
        },
        order(...args: unknown[]) {
          calls.push({ op: "order", args });
          return builder;
        },
        range(from: number, to: number) {
          calls.push({ op: "range", args: [from, to] });
          // Like PostgREST: never more than API_MAX_ROWS rows per response.
          window = [from, Math.min(to, from + API_MAX_ROWS - 1)];
          return builder;
        },
        insert(...args: unknown[]) {
          calls.push({ op: "insert", args });
          return Promise.resolve({ error: options.insertError ?? null });
        },
        then(resolve: (v: unknown) => unknown) {
          const all = options.selectRows ?? [];
          const rows = window ? all.slice(window[0], window[1] + 1) : all.slice(0, API_MAX_ROWS);
          return Promise.resolve({
            data: rows,
            error: null,
          }).then(resolve);
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as PoolStoreClient, calls };
}

describe("SupabasePoolStore", () => {
  it("loads with only the run id in the filter, ordered by seq", async () => {
    const p = itemVersion(1, 1);
    const { client, calls } = fakeClient({
      selectRows: [
        { seq: 1, kind: "item_version", subject: itemVersionSubject(p), payload: p },
      ],
    });
    const record = await new SupabasePoolStore(client).load(RUN);
    expect(record.itemIds).toEqual(["it-1"]);
    expect(calls.filter((c) => c.op === "eq")).toEqual([
      { op: "eq", args: ["run_id", RUN] },
    ]);
    expect(calls).toContainEqual({ op: "order", args: ["seq"] });
    expect(calls[0]).toEqual({ op: "from", args: ["item_pool_entries"] });
  });

  it("loads every row of a run larger than the API row cap, and continues seq after it", async () => {
    const selectRows = Array.from({ length: 1074 }, (_, i) => {
      const p = itemVersion(i + 1, 1);
      return { seq: i + 1, kind: "item_version", subject: itemVersionSubject(p), payload: p };
    });
    const { client, calls } = fakeClient({ selectRows });
    const store = new SupabasePoolStore(client);
    const record = await store.load(RUN);
    expect(record.entries.map((e) => e.seq)).toEqual(
      Array.from({ length: 1074 }, (_, i) => i + 1),
    );
    expect(record.maxSeq).toBe(1074);
    const stored = await store.append(RUN, null, [newVersion(5000)]);
    expect(stored[0].seq).toBe(1075);
    // A fresh store (a new round) takes the same path through append.
    const fresh = await new SupabasePoolStore(client).append(RUN, null, [newVersion(5001)]);
    expect(fresh[0].seq).toBe(1075);
    expect(calls.filter((c) => c.op === "range").length).toBeGreaterThan(1);
  });
  it("appends a batch in one insert, continuing seq from the last load", async () => {
    const p = itemVersion(1, 1);
    const { client, calls } = fakeClient({
      selectRows: [
        { seq: 4, kind: "item_version", subject: itemVersionSubject(p), payload: p },
      ],
    });
    const store = new SupabasePoolStore(client);
    await store.load(RUN);
    const stored = await store.append(RUN, "stage-result-1", [
      newVersion(2),
      newVersion(3),
    ]);
    expect(stored.map((e) => e.seq)).toEqual([5, 6]);
    const inserts = calls.filter((c) => c.op === "insert");
    expect(inserts).toHaveLength(1);
    const rows = inserts[0].args[0] as Record<string, unknown>[];
    expect(rows.map((r) => r.seq)).toEqual([5, 6]);
    expect(rows[0]).toMatchObject({
      run_id: RUN,
      stage_result_id: "stage-result-1",
      kind: "item_version",
      subject: "it-2@v1",
    });
    const next = await store.append(RUN, null, [newVersion(4)]);
    expect(next[0].seq).toBe(7);
  });

  it("reads the run once when append is the first call, starting at seq 1 when empty", async () => {
    const { client, calls } = fakeClient();
    const stored = await new SupabasePoolStore(client).append(RUN, null, [
      newVersion(1),
    ]);
    expect(stored[0].seq).toBe(1);
    expect(calls.filter((c) => c.op === "select")).toHaveLength(1);
  });

  it("gives concurrent appends distinct seq values", async () => {
    const { client } = fakeClient();
    const store = new SupabasePoolStore(client);
    const [a, b, c] = await Promise.all([
      store.append(RUN, null, [newVersion(1)]),
      store.append(RUN, null, [newVersion(2)]),
      store.append(RUN, null, [newVersion(3)]),
    ]);
    expect([a[0].seq, b[0].seq, c[0].seq]).toEqual([1, 2, 3]);
  });

  it("maps the subject constraint to DuplicatePoolEntryError", async () => {
    const { client } = fakeClient({
      insertError: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "item_pool_entries_run_kind_subject"',
      },
    });
    await expect(
      new SupabasePoolStore(client).append(RUN, null, [newVersion(1)]),
    ).rejects.toBeInstanceOf(DuplicatePoolEntryError);
  });

  it("maps the seq constraint to PoolSeqConflictError", async () => {
    const { client } = fakeClient({
      insertError: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "item_pool_entries_run_seq"',
      },
    });
    await expect(
      new SupabasePoolStore(client).append(RUN, null, [newVersion(1)]),
    ).rejects.toBeInstanceOf(PoolSeqConflictError);
  });

  it("rethrows any other error naming the table", async () => {
    const { client } = fakeClient({
      insertError: { code: "42501", message: "permission denied" },
    });
    await expect(
      new SupabasePoolStore(client).append(RUN, null, [newVersion(1)]),
    ).rejects.toThrow(
      "Writing public.item_pool_entries failed: permission denied",
    );
  });

  it("keeps working after a failed append (the chain does not stay rejected)", async () => {
    const { client } = fakeClient({
      insertError: { code: "42501", message: "permission denied" },
    });
    const store = new SupabasePoolStore(client);
    await expect(store.append(RUN, null, [newVersion(1)])).rejects.toThrow();
    await expect(store.load(RUN)).resolves.toBeDefined();
  });

  it("names the table when a stored row is malformed", async () => {
    const { client } = fakeClient({
      selectRows: [{ seq: 2, kind: "item_version", subject: "it-1@v1", payload: {} }],
    });
    await expect(new SupabasePoolStore(client).load(RUN)).rejects.toThrow(
      /item_pool_entries row \(seq 2, kind item_version, subject it-1@v1\)/,
    );
  });
});
