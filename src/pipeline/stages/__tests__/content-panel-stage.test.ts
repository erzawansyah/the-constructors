/**
 * Unit tests for the content_panel stage adapter (content-panel task 7.2).
 * The core is never run, so no model is called and no config is read.
 */
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";

vi.mock("server-only", () => ({}));

const spies = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));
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

import { STAGE_REGISTRY } from "../../registry";
import { content_panelStage } from "../content_panel";
import { structural_screeningStage } from "../structural_screening";

describe("content_panel stage registry entry", () => {
  it("declares its fields and schemas", () => {
    expect(STAGE_REGISTRY.content_panel).toBe(content_panelStage);
    expect(content_panelStage.name).toBe("content_panel");
    expect(content_panelStage.modelKey).toBeNull();
    expect(content_panelStage.isStub).toBe(false);
    expect(content_panelStage.persistOutput).toBe(true);
    expect(content_panelStage.inputSchema).toBe(languageReviewOutputSchema);
    expect(content_panelStage.outputSchema).toBe(contentPanelOutputSchema);
  });

  it("feeds structural_screening with exactly its output schema", () => {
    expect(structural_screeningStage.inputSchema).toBe(
      contentPanelOutputSchema,
    );
    expect(structural_screeningStage.inputSchema).toBe(
      content_panelStage.outputSchema,
    );
  });

  it("reads no config or prompt file and creates no client on import", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(String(p)) &&
      /\.(ya?ml|md)$/.test(String(p));
    const mod = await import("../content_panel");
    expect(mod.content_panelStage.name).toBe("content_panel");
    expect(spies.loadConfig).not.toHaveBeenCalled();
    expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
    expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    read.mockRestore();
    readAsync.mockRestore();
  });
});
