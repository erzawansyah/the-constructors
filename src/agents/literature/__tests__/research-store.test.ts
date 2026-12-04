/**
 * Unit tests for the Research_Store (literature-agent task 9.6).
 * Requirements 11.5, 12.4.
 *
 * Fixtures are TEST ONLY: fake works and calls from ./fixtures and a fake
 * in-memory Supabase client defined below. Key and contact values set in the
 * environment are TEST ONLY sentinels.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MemoryResearchStore,
  SupabaseResearchStore,
  type ResearchStoreClient,
  type ScaleMatchEntry,
  type ToolCallEntry,
} from "../research-store";
import { fakeCall, fakeWork } from "./fixtures";

const API_MAX_ROWS = 1000; // TEST ONLY: the hosted and local PostgREST cap
const TABLE = "public.literature_research_entries";
const RUN_A = "run-fake-a"; // TEST ONLY
const RUN_B = "run-fake-b"; // TEST ONLY

interface Row {
  run_id: string;
  stage_result_id: string | null;
  seq: number;
  kind: string;
  subject: string | null;
  payload: unknown;
}

interface FakeOptions {
  selectError?: { message: string } | null;
  insertError?: { code?: string; message: string } | null;
  /** Rows replaced on read (to simulate a malformed row). */
  readOverride?: (rows: Row[]) => unknown[];
}

/** TEST ONLY in-memory stand-in for the slice of supabase-js the store uses. */
function fakeClient(rows: Row[], options: FakeOptions = {}) {
  const log = {
    tables: [] as string[],
    selects: [] as string[],
    eqs: [] as Array<[string, string]>,
    orders: [] as string[],
  };
  const client = {
    from: (table: string) => {
      log.tables.push(table);
      return {
        insert: async (row: Row) => {
          if (options.insertError) return { error: options.insertError };
          rows.push(structuredClone(row));
          return { error: null };
        },
        select: (columns: string) => {
          log.selects.push(columns);
          return {
            eq: (column: string, value: string) => {
              log.eqs.push([column, value]);
              return {
                order: (orderColumn: string) => {
                  log.orders.push(orderColumn);
                  return {
                    range: async (from: number, to: number) => {
                      if (options.selectError) {
                        return { data: null, error: options.selectError };
                      }
                      const mine = rows
                        .filter((r) => r.run_id === value)
                        .sort((a, b) => a.seq - b.seq)
                        .map((r) => ({
                          seq: r.seq,
                          kind: r.kind,
                          payload: structuredClone(r.payload),
                        }));
                      const source = options.readOverride
                        ? options.readOverride(rows)
                        : mine;
                      // Like PostgREST: never more than API_MAX_ROWS rows per response.
                      const last = Math.min(to, from + API_MAX_ROWS - 1);
                      return {
                        data: source.slice(from, last + 1),
                        error: null,
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  } as unknown as ResearchStoreClient;
  return { client, log };
}

function toolCall(n: number, seq: number): ToolCallEntry {
  return {
    kind: "tool_call",
    seq,
    call: fakeCall(n, { workKeys: [`w-${n}`] }),
    works: [fakeWork(n, { toolCallId: `t-${n}` })],
  };
}

function scaleMatch(seq: number, answer: "true" | "false" | "uncertain") {
  return {
    kind: "scale_match",
    seq,
    entryId: "es1",
    answer,
  } as ScaleMatchEntry;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SupabaseResearchStore", () => {
  it("loads every row of a run larger than the API row cap", async () => {
    const rows: Row[] = [];
    const { client } = fakeClient(rows);
    const store = new SupabaseResearchStore(client);
    for (let n = 1; n <= 1074; n++) {
      await store.appendToolCall(RUN_A, null, toolCall(n, n));
    }
    expect(rows).toHaveLength(1074);
    const record = await store.load(RUN_A);
    expect(record.entries.map((e) => e.seq)).toEqual(
      Array.from({ length: 1074 }, (_, i) => i + 1),
    );
  });
  it("filters only by the given run id and reads only the stored table", async () => {
    const rows: Row[] = [];
    const { client, log } = fakeClient(rows);
    const store = new SupabaseResearchStore(client);
    await store.appendToolCall(RUN_A, null, toolCall(1, 1));
    await store.appendToolCall(RUN_B, null, toolCall(1, 1));

    const record = await store.load(RUN_A);

    expect(log.eqs).toEqual([["run_id", RUN_A]]);
    expect(new Set(log.tables)).toEqual(
      new Set(["literature_research_entries"]),
    );
    expect(record.entries).toHaveLength(1);
  });

  it("orders the read by seq", async () => {
    const rows: Row[] = [];
    const { client, log } = fakeClient(rows);
    const store = new SupabaseResearchStore(client);
    await store.appendToolCall(RUN_A, null, toolCall(2, 2));
    await store.appendToolCall(RUN_A, null, toolCall(1, 1));

    const record = await store.load(RUN_A);

    expect(log.orders).toEqual(["seq"]);
    expect(record.entries.map((e) => e.seq)).toEqual([1, 2]);
  });

  it("throws naming the table when the query returns an error", async () => {
    const { client } = fakeClient([], {
      selectError: { message: "fake connection refused" },
    });
    const store = new SupabaseResearchStore(client);

    await expect(store.load(RUN_A)).rejects.toThrow(TABLE);
    await expect(store.load(RUN_A)).rejects.toThrow("fake connection refused");
  });

  it("throws naming the table when a stored row is malformed", async () => {
    const { client } = fakeClient([], {
      readOverride: () => [{ seq: 1, kind: "tool_call", payload: { nope: 1 } }],
    });
    const store = new SupabaseResearchStore(client);

    await expect(store.load(RUN_A)).rejects.toThrow(TABLE);
  });

  it("reads back a unique violation on a scale_match entry instead of failing", async () => {
    const rows: Row[] = [];
    const first = fakeClient(rows);
    await new SupabaseResearchStore(first.client).saveScaleMatch(
      RUN_A,
      null,
      scaleMatch(1, "true"),
      1,
    );
    expect(rows).toHaveLength(1);

    const second = fakeClient(rows, {
      insertError: { code: "23505", message: "fake duplicate key" },
    });
    const store = new SupabaseResearchStore(second.client);

    await expect(
      store.saveScaleMatch(RUN_A, null, scaleMatch(2, "true"), 2),
    ).resolves.toBeUndefined();
    expect(second.log.eqs).toEqual([["run_id", RUN_A]]);
  });

  it("throws naming the table when a unique violation has no stored entry to read back", async () => {
    const { client } = fakeClient([], {
      insertError: { code: "23505", message: "fake duplicate key" },
    });
    const store = new SupabaseResearchStore(client);

    await expect(
      store.saveScaleMatch(RUN_A, null, scaleMatch(1, "true"), 1),
    ).rejects.toThrow(TABLE);
  });

  it("throws on a unique violation of a tool_call entry", async () => {
    const { client } = fakeClient([], {
      insertError: { code: "23505", message: "fake duplicate key" },
    });
    const store = new SupabaseResearchStore(client);

    await expect(
      store.appendToolCall(RUN_A, null, toolCall(1, 1)),
    ).rejects.toThrow(TABLE);
  });

  it("throws naming the table on any other insert error", async () => {
    const { client } = fakeClient([], {
      insertError: { code: "XX000", message: "fake failure" },
    });
    const store = new SupabaseResearchStore(client);

    await expect(
      store.saveScaleMatch(RUN_A, null, scaleMatch(1, "true"), 1),
    ).rejects.toThrow(TABLE);
  });

  it("writes a payload and row columns that hold no key or contact value", async () => {
    vi.stubEnv("OPENALEX_API_KEY", "TEST-ONLY-openalex-key");
    vi.stubEnv("SEMANTIC_SCHOLAR_API_KEY", "TEST-ONLY-s2-key");
    vi.stubEnv("LITERATURE_CONTACT_EMAIL", "test-only@example.invalid");
    const rows: Row[] = [];
    const { client } = fakeClient(rows);
    const store = new SupabaseResearchStore(client);

    await store.appendToolCall(RUN_A, "stage-fake-1", toolCall(1, 1));
    await store.saveScaleMatch(RUN_A, "stage-fake-1", scaleMatch(2, "false"), 2);

    const text = JSON.stringify(rows);
    expect(rows).toHaveLength(2);
    expect(text).not.toContain("TEST-ONLY-openalex-key");
    expect(text).not.toContain("TEST-ONLY-s2-key");
    expect(text).not.toContain("test-only@example.invalid");
    expect(text).not.toMatch(/mailto|Authorization|api_key/i);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        ["kind", "payload", "run_id", "seq", "stage_result_id", "subject"],
      );
      expect(row.run_id).toBe(RUN_A);
    }
  });

  it("rejects an invalid entry before any write, naming the table", async () => {
    const rows: Row[] = [];
    const { client } = fakeClient(rows);
    const store = new SupabaseResearchStore(client);
    const bad = { ...toolCall(1, 1), seq: -1 } as ToolCallEntry;

    await expect(store.appendToolCall(RUN_A, null, bad)).rejects.toThrow(TABLE);
    expect(rows).toHaveLength(0);
  });
});

describe("MemoryResearchStore", () => {
  it("returns only the entries of the given run, ordered by seq", async () => {
    const store = new MemoryResearchStore();
    await store.appendToolCall(RUN_A, null, toolCall(2, 2));
    await store.appendToolCall(RUN_A, null, toolCall(1, 1));
    await store.appendToolCall(RUN_B, null, toolCall(3, 3));

    const record = await store.load(RUN_A);

    expect(record.entries.map((e) => e.seq)).toEqual([1, 2]);
    expect((await store.load("run-fake-none")).entries).toEqual([]);
  });

  it("ignores a repeated scale_match entry", async () => {
    const store = new MemoryResearchStore();
    await store.saveScaleMatch(RUN_A, null, scaleMatch(1, "true"), 1);
    await store.saveScaleMatch(RUN_A, null, scaleMatch(2, "false"), 2);

    const record = await store.load(RUN_A);

    expect(record.entries).toHaveLength(1);
    expect(record.scaleMatches.get("es1")).toBe("true");
  });

  it("throws naming the table on a repeated tool call and on a repeated seq", async () => {
    const store = new MemoryResearchStore();
    await store.appendToolCall(RUN_A, null, toolCall(1, 1));

    await expect(
      store.appendToolCall(RUN_A, null, toolCall(1, 2)),
    ).rejects.toThrow(TABLE);
    await expect(
      store.saveScaleMatch(RUN_A, null, scaleMatch(1, "true"), 1),
    ).rejects.toThrow(TABLE);
  });
});
