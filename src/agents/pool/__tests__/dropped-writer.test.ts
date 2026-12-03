/**
 * Unit tests for MemoryDroppedItemWriter and SupabaseDroppedItemWriter.
 * TEST ONLY fixtures; the Supabase writer runs against a recording fake client.
 */
import { describe, expect, it } from "vitest";

import {
  MemoryDroppedItemWriter,
  SupabaseDroppedItemWriter,
  type DroppedItemRow,
  type DroppedWriterClient,
} from "../dropped-writer";

const RUN = "00000000-0000-4000-8000-0000000000b1"; // TEST ONLY

function row(over: Partial<DroppedItemRow> = {}): DroppedItemRow {
  return {
    runId: RUN,
    itemRef: "it-1@v1",
    stage: "item_writer",
    reason: "TEST ONLY duplicate",
    metricValues: { similarity: 1 }, // TEST ONLY
    thresholdValue: null,
    configHash: "TEST-ONLY-HASH",
    ...over,
  };
}

describe("MemoryDroppedItemWriter", () => {
  it("writes once per (run, item_ref, stage, reason)", async () => {
    const w = new MemoryDroppedItemWriter();
    expect(await w.writeOnce(row())).toBe("written");
    expect(await w.writeOnce(row())).toBe("exists");
    expect(await w.writeOnce(row({ metricValues: null }))).toBe("exists");
    expect(await w.writeOnce(row({ reason: "TEST ONLY other" }))).toBe("written");
    expect(await w.writeOnce(row({ stage: "language_reviewer" }))).toBe("written");
    expect(await w.writeOnce(row({ itemRef: "it-2@v1" }))).toBe("written");
    expect(await w.listForRun(RUN)).toHaveLength(4);
  });

  it("lists only the rows of the run", async () => {
    const w = new MemoryDroppedItemWriter();
    await w.writeOnce(row());
    await w.writeOnce(row({ runId: "other-run" }));
    const rows = await w.listForRun(RUN);
    expect(rows).toEqual([row()]);
  });
});

type Call = { op: string; args: unknown[] };

function fakeClient(opts: {
  existing?: unknown[];
  listRows?: unknown[];
  insertError?: { message: string } | null;
}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      calls.push({ op: "from", args: [table] });
      let selected = "";
      const builder = {
        select(...args: unknown[]) {
          selected = String(args[0]);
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
        limit(...args: unknown[]) {
          calls.push({ op: "limit", args });
          return builder;
        },
        insert(...args: unknown[]) {
          calls.push({ op: "insert", args });
          return Promise.resolve({ error: opts.insertError ?? null });
        },
        then(resolve: (v: unknown) => unknown) {
          const data = selected === "id" ? opts.existing : opts.listRows;
          return Promise.resolve({ data: data ?? [], error: null }).then(resolve);
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as DroppedWriterClient, calls };
}

describe("SupabaseDroppedItemWriter", () => {
  it("selects on the four key columns and inserts when absent", async () => {
    const { client, calls } = fakeClient({ existing: [] });
    const result = await new SupabaseDroppedItemWriter(client).writeOnce(
      row({ thresholdValue: 3 }), // TEST ONLY
    );
    expect(result).toBe("written");
    expect(calls.filter((c) => c.op === "eq").map((c) => c.args)).toEqual([
      ["run_id", RUN],
      ["item_ref", "it-1@v1"],
      ["stage", "item_writer"],
      ["reason", "TEST ONLY duplicate"],
    ]);
    const insert = calls.find((c) => c.op === "insert");
    expect(insert?.args[0]).toEqual({
      run_id: RUN,
      item_ref: "it-1@v1",
      stage: "item_writer",
      reason: "TEST ONLY duplicate",
      metric_values: { similarity: 1 },
      threshold_value: 3,
      config_hash: "TEST-ONLY-HASH",
    });
  });

  it("does not insert when a row exists", async () => {
    const { client, calls } = fakeClient({ existing: [{ id: "x" }] });
    const result = await new SupabaseDroppedItemWriter(client).writeOnce(row());
    expect(result).toBe("exists");
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("names the table when the insert fails", async () => {
    const { client } = fakeClient({
      existing: [],
      insertError: { message: "permission denied" },
    });
    await expect(
      new SupabaseDroppedItemWriter(client).writeOnce(row()),
    ).rejects.toThrow(/public\.dropped_items.*permission denied/);
  });

  it("maps listed rows back, converting a numeric threshold", async () => {
    const { client } = fakeClient({
      listRows: [
        {
          run_id: RUN,
          item_ref: "it-1@v1",
          stage: "item_writer",
          reason: "TEST ONLY duplicate",
          metric_values: null,
          threshold_value: "2.5", // TEST ONLY
          config_hash: "TEST-ONLY-HASH",
        },
      ],
    });
    const rows = await new SupabaseDroppedItemWriter(client).listForRun(RUN);
    expect(rows).toEqual([row({ metricValues: null, thresholdValue: 2.5 })]);
  });

  it("rejects a listed row with an unknown stage", async () => {
    const { client } = fakeClient({
      listRows: [
        {
          run_id: RUN,
          item_ref: "it-1@v1",
          stage: "nope",
          reason: "r",
          metric_values: null,
          threshold_value: null,
          config_hash: "h",
        },
      ],
    });
    await expect(
      new SupabaseDroppedItemWriter(client).listForRun(RUN),
    ).rejects.toThrow(/unknown stage nope/);
  });
});
