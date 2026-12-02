/**
 * Importing `stages/interviewer.ts` performs no config read, file read or
 * client creation (interviewer-agent task 12.3, Requirement 2.3). Separate
 * file because it resets the module registry.
 */
import fs from "node:fs";

import { describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config/loader", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/config/loader")>();
  return {
    ...actual,
    loadConfig: (...args: Parameters<typeof actual.loadConfig>) => {
      spies.loadConfig(...args);
      return actual.loadConfig(...args);
    },
  };
});
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: (...args: unknown[]) => {
    spies.createServiceRoleClient(...args);
    return {};
  },
}));

describe("importing stages/interviewer.ts", () => {
  it("reads no config, no config or prompt file, and creates no client", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const readPath = (p: unknown) => String(p);
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(readPath(p)) && /\.(ya?ml|md)$/.test(readPath(p));

    const mod = await import("../stages/interviewer");

    expect(mod.interviewerStage.name).toBe("interviewer");
    expect(spies.loadConfig).not.toHaveBeenCalled();
    expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
    expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    read.mockRestore();
    readAsync.mockRestore();
  });
});
