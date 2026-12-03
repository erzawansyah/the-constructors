/**
 * Importing the item_writer and language_reviewer stages performs no config
 * read, file read or client creation (item-pool task 11.2). Separate file
 * because it resets the module registry.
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

describe("importing the item pool stages", () => {
  it("reads no config or prompt file and creates no client", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(String(p)) &&
      /\.(ya?ml|md)$/.test(String(p));

    const writer = await import("../stages/item_writer");
    const reviewer = await import("../stages/language_reviewer");

    expect(writer.item_writerStage.name).toBe("item_writer");
    expect(reviewer.language_reviewerStage.name).toBe("language_reviewer");
    expect(spies.loadConfig).not.toHaveBeenCalled();
    expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
    expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    read.mockRestore();
    readAsync.mockRestore();
  });
});
