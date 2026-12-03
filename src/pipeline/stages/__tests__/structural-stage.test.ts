/**
 * Unit tests for the structural_screening stage adapter (structural-and-rehearsal task 8.2).
 * The core is replaced by a stand-in, so no embedding, R service or database is used.
 */
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { contentPanelOutputSchema } from "@/agents/content-panel/schemas";
import { structuralOutputSchema } from "@/agents/structural/schemas";
import type { StructuralDeps } from "@/agents/structural/screening";

vi.mock("server-only", () => ({}));

const spies = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  createServiceRoleClient: vi.fn(),
  coreRun: vi.fn(),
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
vi.mock("@/agents/structural/screening", async (importActual) => {
  const actual =
    await importActual<typeof import("@/agents/structural/screening")>();
  return {
    ...actual,
    createStructuralCore: () => ({ run: spies.coreRun }),
  };
});

import { StructuralScreeningFailure } from "@/agents/structural/screening";
import { NonRetryableStageFailure, type StageContext } from "../../outcomes";
import { STAGE_REGISTRY } from "../../registry";
import { initialResumeState } from "../../resume-state";
import { stubSimulationVariant } from "../test-variants";
import {
  createStructuralScreeningStage,
  structural_screeningStage,
} from "../structural_screening";

const CTX: StageContext = {
  runId: "00000000-0000-4000-8000-000000000000", // TEST ONLY
  creatorRole: "scientist",
  input: {},
  resumeState: initialResumeState("TEST ONLY request", "scientist"),
};

describe("structural_screening stage registry entry", () => {
  it("declares its fields and schemas", () => {
    expect(STAGE_REGISTRY.structural_screening).toBe(structural_screeningStage);
    expect(structural_screeningStage.name).toBe("structural_screening");
    expect(structural_screeningStage.modelKey).toBeNull();
    expect(structural_screeningStage.isStub).toBe(false);
    expect(structural_screeningStage.persistOutput).toBe(true);
    expect(structural_screeningStage.inputSchema).toBe(
      contentPanelOutputSchema,
    );
    expect(structural_screeningStage.outputSchema).toBe(structuralOutputSchema);
  });

  it("feeds simulation with exactly its output schema", () => {
    const simulation = stubSimulationVariant();
    expect(simulation.inputSchema).toBe(structuralOutputSchema);
    expect(simulation.inputSchema).toBe(structural_screeningStage.outputSchema);
    expect(STAGE_REGISTRY.simulation.inputSchema).toBe(
      structural_screeningStage.outputSchema,
    );
  });
});

describe("structural_screening adapter error mapping", () => {
  const deps = {} as StructuralDeps;

  it("maps StructuralScreeningFailure to NonRetryableStageFailure with the same fields", async () => {
    spies.coreRun.mockRejectedValueOnce(
      new StructuralScreeningFailure({
        code: "test_only_code",
        copyKey: "test_only.copy_key",
        details: { key: "TEST ONLY value" },
        message: "TEST ONLY message",
      }),
    );
    const stage = createStructuralScreeningStage(() => deps);
    const err = await stage.run(CTX).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NonRetryableStageFailure);
    const f = err as NonRetryableStageFailure;
    expect(f.code).toBe("test_only_code");
    expect(f.copyKey).toBe("test_only.copy_key");
    expect(f.details).toEqual({ key: "TEST ONLY value" });
    expect(f.message).toBe("TEST ONLY message");
  });

  it("rethrows any other error unchanged", async () => {
    const boom = new Error("TEST ONLY other error");
    spies.coreRun.mockRejectedValueOnce(boom);
    const stage = createStructuralScreeningStage(() => deps);
    await expect(stage.run(CTX)).rejects.toBe(boom);
  });

  it("returns the core outcome unchanged and builds deps only on run", async () => {
    const outcome = { kind: "loop_back", reason: "too_few_items" } as const;
    spies.coreRun.mockResolvedValueOnce(outcome);
    const getDeps = vi.fn(() => deps);
    const stage = createStructuralScreeningStage(getDeps);
    expect(getDeps).not.toHaveBeenCalled();
    await expect(stage.run(CTX)).resolves.toBe(outcome);
    expect(getDeps).toHaveBeenCalledTimes(1);
  });
});

describe("structural_screening import", () => {
  it("reads no config or prompt file and creates no client on import", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(String(p)) &&
      /\.(ya?ml|md)$/.test(String(p));
    const mod = await import("../structural_screening");
    expect(mod.structural_screeningStage.name).toBe("structural_screening");
    expect(spies.loadConfig).not.toHaveBeenCalled();
    expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
    expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    read.mockRestore();
    readAsync.mockRestore();
  });
});
