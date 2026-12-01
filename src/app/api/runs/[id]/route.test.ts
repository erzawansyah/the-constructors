/**
 * Unit tests for the run poll Route Handler (run-screen task 11.4).
 * All ids, texts and values below are TEST ONLY.
 * Requirements: 6.4, 6.7, 6.9, 13.7
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getRunView = vi.fn();
const toScreenView = vi.fn();

vi.mock("@/pipeline/read-model", () => ({
  getRunView: (...args: unknown[]) => getRunView(...args),
}));
vi.mock("@/lib/run-screen/project", () => ({
  toScreenView: (...args: unknown[]) => toScreenView(...args),
}));

import { ConfigError } from "@/lib/config/errors";
import { GET } from "./route";

const RUN_ID = "test-only-run-id";
const ctx = { params: Promise.resolve({ id: RUN_ID }) };
const req = new Request(`http://localhost/api/runs/${RUN_ID}`);

// TEST ONLY: read-model view that carries the internal fields.
const readModelView = {
  status: "running",
  currentStage: null,
  loopRound: 2,
  loopCounts: { a: 1 },
  requestText: "TEST ONLY request",
};
// TEST ONLY: projected screen view (no internal fields).
const screenView = { runId: RUN_ID, status: "running", stages: [] };

beforeEach(() => {
  getRunView.mockReset();
  toScreenView.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/runs/[id]", () => {
  it("gives not_found for a null view", async () => {
    getRunView.mockResolvedValue(null);
    const res = await GET(req, ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: "not_found" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(getRunView).toHaveBeenCalledWith(RUN_ID);
  });

  it("gives 500 with an empty body when getRunView throws", async () => {
    getRunView.mockRejectedValue(new Error("TEST ONLY secret detail"));
    const res = await GET(req, ctx);
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("gives reload when the projection throws a ConfigError", async () => {
    getRunView.mockResolvedValue(readModelView);
    toScreenView.mockImplementation(() => {
      throw new ConfigError(
        "run_screen.test_only_key",
        "unset",
        "TEST ONLY copy key missing",
      );
    });
    const res = await GET(req, ctx);
    expect(await res.json()).toEqual({ kind: "reload" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("gives the projected view with no internal keys", async () => {
    getRunView.mockResolvedValue(readModelView);
    toScreenView.mockReturnValue(screenView);
    const res = await GET(req, ctx);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(toScreenView).toHaveBeenCalledWith(RUN_ID, readModelView);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ kind: "view", view: screenView });
    for (const key of ["loopCounts", "loopRound", "basis"]) {
      expect(text).not.toContain(key);
    }
  });
});
