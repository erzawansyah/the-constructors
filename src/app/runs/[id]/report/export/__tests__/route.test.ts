/** Tests for the export route (report-and-review task 8.2). All data is TEST ONLY. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/report/read-model", () => ({ getReportExport: vi.fn() }));

import {
  TEST_ONLY_RUN_REPORT,
  TEST_RUN_ID,
} from "@/agents/reporter/__tests__/fixtures";
import { getReportExport } from "@/lib/report/read-model";

import { GET } from "../route";

const exportMock = vi.mocked(getReportExport);
const call = (id: string) =>
  GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });

beforeEach(() => exportMock.mockReset());

describe("GET /runs/[id]/report/export", () => {
  it("returns 404 with an empty body when there is no ready report", async () => {
    exportMock.mockResolvedValue(null);
    const res = await call(TEST_RUN_ID);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("returns the report and the human edits with download headers", async () => {
    const edits = [
      { item_id: "it-1", edit_type: "text_changed" as const, previous_text: "a", new_text: "b", created_at: "2026-01-01T00:00:00Z" },
    ];
    exportMock.mockResolvedValue({ report: TEST_ONLY_RUN_REPORT, humanEdits: edits });
    const res = await call(TEST_RUN_ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="${TEST_RUN_ID}-report.json"`);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["humanEdits", "report"]);
    expect(body.humanEdits).toEqual(edits);
    expect(body.report).toEqual(JSON.parse(JSON.stringify(TEST_ONLY_RUN_REPORT)));
  });
});
