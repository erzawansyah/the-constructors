import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Feature: run-screen, task 7.2. Requirements 1.1, 1.8, 2.5, 2.6, 15.4.

const getUser = vi.hoisted(() => vi.fn());
const startRun = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser } }),
}));
vi.mock("../pipeline-run", () => ({ startRun }));

import { generateRun } from "../generate";

const TEXT = "TEST ONLY request text & more/ß?x=1";

describe("generateRun", () => {
  const spies = (["log", "info", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );

  beforeEach(() => {
    getUser.mockReset();
    startRun.mockReset();
    spies.forEach((s) => s.mockClear());
  });
  afterEach(() => {
    spies.forEach((s) => s.mockClear());
  });

  it("returns signed_out without the text in the href and starts no run", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const result = await generateRun(TEXT, "scientist");

    expect(result.status).toBe("signed_out");
    const href = (result as { signUpHref: string }).signUpHref;
    expect(href).not.toContain(TEXT);
    expect(href).not.toContain(encodeURIComponent(TEXT));
    expect(href).not.toContain("TEST ONLY");
    expect(href).not.toContain(encodeURIComponent("TEST ONLY"));
    expect(startRun).not.toHaveBeenCalled();
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
  });

  it.each([
    [{ status: "started", runId: "TEST ONLY run" }],
    [{ status: "refused", message: "TEST ONLY refusal" }],
  ])("passes the startRun result through unchanged: %j", async (res) => {
    getUser.mockResolvedValue({ data: { user: { id: "TEST ONLY user" } } });
    startRun.mockResolvedValue(res);

    const result = await generateRun(TEXT, "business");

    expect(result).toBe(res);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(startRun).toHaveBeenCalledWith(TEXT, "business");
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
  });
});
