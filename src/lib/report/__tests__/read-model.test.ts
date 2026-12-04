/**
 * Tests for src/lib/report/read-model.ts (report-and-review task 8.1).
 * `server-only` is mocked to an empty module. Rows and ids are TEST ONLY.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import {
  TEST_ONLY_RUN_REPORT,
  TEST_RUN_ID,
  TEST_SCALE_ID,
} from "@/agents/reporter/__tests__/fixtures";
import type { SourceClient, SourceQuery } from "@/agents/reporter/source";

import { readReportView } from "../read-model";

function fakeClient(tables: Record<string, Record<string, unknown>[]>): SourceClient {
  return {
    from(table) {
      return {
        select() {
          const eqs: [string, unknown][] = [];
          let max = Number.MAX_SAFE_INTEGER;
          const q: SourceQuery = {
            eq(c, v) {
              eqs.push([c, v]);
              return q;
            },
            in: () => q,
            order: () => q,
            range: () => q,
            limit(n) {
              max = n;
              return q;
            },
            then(ok, bad) {
              const data = (tables[table] ?? [])
                .filter((r) => eqs.every(([c, v]) => r[c] === undefined || r[c] === v))
                .slice(0, max);
              return Promise.resolve({ data, error: null }).then(ok, bad);
            },
          };
          return q;
        },
      };
    },
  };
}

const OUTPUT = { report: TEST_ONLY_RUN_REPORT, scaleId: TEST_SCALE_ID, validityTier: 3 };

function tables(over: Partial<Record<string, Record<string, unknown>[]>> = {}) {
  return {
    pipeline_runs: [{ id: TEST_RUN_ID, status: "succeeded" }],
    stage_results: [{ run_id: TEST_RUN_ID, stage_name: "reporter", status: "succeeded", output: OUTPUT }],
    item_edits: [
      { scale_id: TEST_SCALE_ID, item_id: "it-1", edit_type: "text_changed", previous_text: "a", new_text: "b", created_at: "2026-01-01T00:00:00Z" },
    ],
    scales: [{ id: TEST_SCALE_ID }],
    ...over,
  } as Record<string, Record<string, unknown>[]>;
}

describe("readReportView", () => {
  it("a bad id is not_found", async () => {
    expect(await readReportView(fakeClient(tables()), "not-a-uuid")).toEqual({ kind: "not_found" });
  });

  it("an unknown run (or another user's run, hidden by RLS) is not_found", async () => {
    expect(await readReportView(fakeClient(tables({ pipeline_runs: [] })), TEST_RUN_ID)).toEqual({
      kind: "not_found",
    });
  });

  it("a run that is not succeeded is unavailable", async () => {
    const view = await readReportView(
      fakeClient(tables({ pipeline_runs: [{ id: TEST_RUN_ID, status: "running" }] })),
      TEST_RUN_ID,
    );
    expect(view).toEqual({ kind: "unavailable", runStatus: "running" });
  });

  it("a succeeded run without a reporter output is unavailable", async () => {
    const view = await readReportView(fakeClient(tables({ stage_results: [] })), TEST_RUN_ID);
    expect(view.kind).toBe("unavailable");
  });

  it("a ready run returns the report, the edits and scaleExists", async () => {
    const view = await readReportView(fakeClient(tables()), TEST_RUN_ID);
    expect(view.kind).toBe("ready");
    if (view.kind !== "ready") return;
    expect(view.scaleId).toBe(TEST_SCALE_ID);
    expect(view.validityTier).toBe(3);
    expect(view.edits).toHaveLength(1);
    expect(view.scaleExists).toBe(true);
    expect(view.report.runId).toBe(TEST_RUN_ID);
  });

  it("a deleted scale gives scaleExists false and still shows the report", async () => {
    const view = await readReportView(fakeClient(tables({ scales: [] })), TEST_RUN_ID);
    expect(view.kind === "ready" && view.scaleExists).toBe(false);
  });

  it("an unparsable stored output throws naming the run id", async () => {
    const bad = tables({
      stage_results: [{ run_id: TEST_RUN_ID, stage_name: "reporter", status: "succeeded", output: { nope: 1 } }],
    });
    await expect(readReportView(fakeClient(bad), TEST_RUN_ID)).rejects.toThrow(TEST_RUN_ID);
  });
});
