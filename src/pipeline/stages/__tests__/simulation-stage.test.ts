/**
 * Unit tests for the simulation stage adapter (structural-and-rehearsal task 18.2).
 * The core is replaced by a stand-in, so no model, R service or database is used.
 */
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { simulationOutputSchema } from "@/agents/simulation/schemas";
import { structuralOutputSchema } from "@/agents/structural/schemas";
import type { SimulationDeps } from "@/agents/simulation/rehearsal";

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
vi.mock("@/agents/simulation/rehearsal", async (importActual) => {
  const actual =
    await importActual<typeof import("@/agents/simulation/rehearsal")>();
  return {
    ...actual,
    createSimulationCore: () => ({ run: spies.coreRun }),
  };
});

import YAML from "yaml";
import { z } from "zod";
import { clearConfigCache } from "@/lib/config/loader";
import {
  configFilePath,
  copyCommittedConfig,
  removeDir,
} from "@/lib/config/__tests__/fixtures";
import {
  runClaimedRun,
  type ClaimedRun,
  type EndAttemptParams,
  type StageRunners,
  type StartAttemptParams,
} from "../../orchestrator";
import type { StageImplementation } from "../../outcomes";
import type { StageName } from "../../registry";
import type { ResumeState } from "../../resume-state";
import { SimulationFailure } from "@/agents/simulation/rehearsal";
import { NonRetryableStageFailure, type StageContext } from "../../outcomes";
import { STAGE_REGISTRY } from "../../registry";
import { initialResumeState } from "../../resume-state";
import { createSimulationStage, simulationStage } from "../simulation";
import { reporterStage } from "../reporter";

const CTX: StageContext = {
  runId: "00000000-0000-4000-8000-000000000000", // TEST ONLY
  creatorRole: "scientist",
  input: {},
  resumeState: initialResumeState("TEST ONLY request", "scientist"),
};

describe("simulation stage registry entry", () => {
  it("declares its fields and schemas", () => {
    expect(STAGE_REGISTRY.simulation).toBe(simulationStage);
    expect(simulationStage.name).toBe("simulation");
    expect(simulationStage.modelKey).toBe("persona_simulator");
    expect(simulationStage.isStub).toBe(false);
    expect(simulationStage.persistOutput).toBe(true);
    expect(simulationStage.inputSchema).toBe(structuralOutputSchema);
    expect(simulationStage.outputSchema).toBe(simulationOutputSchema);
  });

  it("feeds the reporter with exactly its output schema (the reporter is real since report-and-review 7.3)", () => {
    expect(reporterStage.inputSchema).toBe(simulationStage.outputSchema);
    expect(reporterStage.isStub).toBe(false);
  });
});

describe("simulation adapter error mapping", () => {
  const deps = {} as SimulationDeps;

  it("maps SimulationFailure to NonRetryableStageFailure with the same fields", async () => {
    spies.coreRun.mockRejectedValueOnce(
      new SimulationFailure({
        code: "test_only_code",
        copyKey: "test_only.copy_key",
        details: { key: "TEST ONLY value" },
        message: "TEST ONLY message",
      }),
    );
    const stage = createSimulationStage(() => deps);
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
    const stage = createSimulationStage(() => deps);
    await expect(stage.run(CTX)).rejects.toBe(boom);
  });

  it("returns the core outcome unchanged and builds deps only on run", async () => {
    const outcome = { kind: "loop_back", reason: "too_few_items" } as const;
    spies.coreRun.mockResolvedValueOnce(outcome);
    const getDeps = vi.fn(() => deps);
    const stage = createSimulationStage(getDeps);
    expect(getDeps).not.toHaveBeenCalled();
    await expect(stage.run(CTX)).resolves.toBe(outcome);
    expect(getDeps).toHaveBeenCalledTimes(1);
  });
});

describe("simulation stage_results model columns", () => {
  it("a run through the stage writes no model fields (persona calls are traced in agent_calls by the core)", async () => {
    const dir = copyCommittedConfig();
    const originals = { ...STAGE_REGISTRY };
    const registry = STAGE_REGISTRY as unknown as Record<
      StageName,
      StageImplementation
    >;
    try {
      const edit = (
        file: "procedure" | "runtime",
        sets: Array<[string[], number | null]>,
      ) => {
        const p = configFilePath(dir, file);
        const doc = YAML.parseDocument(fs.readFileSync(p, "utf8"));
        for (const [k, v] of sets) doc.setIn(k, v);
        fs.writeFileSync(p, String(doc), "utf8");
      };
      edit("procedure", [
        [["content_panel", "max_revision_rounds"], 2], // TEST ONLY
        [["rewrite", "max_rounds_scientist"], 2], // TEST ONLY
        [["rewrite", "max_rounds_business"], 2], // TEST ONLY
      ]);
      edit("runtime", [
        [["stages", "max_attempts"], 1], // TEST ONLY
        [["stages", "attempt_timeout_seconds"], 60], // TEST ONLY
        [["stages", "simulation_attempt_timeout_seconds"], 60], // TEST ONLY
      ]);

      // The real adapter with a stand-in core; schemas relaxed so the
      // structural output is not needed.
      const real = createSimulationStage(() => ({}) as SimulationDeps);
      registry.simulation = {
        ...real,
        inputSchema: z.unknown(),
        outputSchema: z.unknown(),
      };
      registry.reporter = {
        ...originals.reporter,
        inputSchema: z.unknown(),
        outputSchema: z.unknown(),
        async run() {
          return { kind: "completed", output: {} };
        },
      } as StageImplementation;
      spies.coreRun.mockResolvedValueOnce({ kind: "completed", output: {} });

      const starts: StartAttemptParams[] = [];
      const ends: EndAttemptParams[] = [];
      let n = 0;
      const deps: StageRunners = {
        async startAttempt(p) {
          starts.push(p);
          return { result: "applied", attemptId: `attempt-${n++}` };
        },
        async endAttempt(p) {
          ends.push(p);
          return "applied";
        },
        openInterrupt: async () => "applied",
        abandonRun: async () => "applied",
        finishRun: async () => "applied",
        appendConfigSnapshot: async () => "applied",
        heartbeat: async () => "applied",
        readCancelRequested: async () => false,
      };
      const run: ClaimedRun = {
        runId: CTX.runId,
        creatorRole: "scientist",
        resumeState: {
          ...initialResumeState("TEST ONLY request", "scientist"),
          nextStage: "simulation",
          stageInput: {},
        } as ResumeState,
        pendingInterrupt: null,
        attemptHistory: [],
        recordedValues: [],
        claimHashes: null,
        configOptions: { configDir: dir },
      };
      clearConfigCache();
      await runClaimedRun(run, deps, new AbortController().signal);

      expect(spies.coreRun).toHaveBeenCalled();
      const simStart = starts.find((s) => s.stage === "simulation");
      expect(simStart).toEqual({
        stage: "simulation",
        attempt: 1,
        loopRound: 0,
        isStub: false,
      });
      // No model, temperature or sampling field reaches any stage_results write.
      const modelLike = /model|temperature|sampling|provider|prompt/i;
      for (const rec of [...starts, ...ends]) {
        expect(Object.keys(rec).filter((k) => modelLike.test(k))).toEqual([]);
      }
      const simEnd = ends.find((e) => e.attemptId === "attempt-0");
      expect(simEnd?.status).toBe("succeeded");
    } finally {
      Object.assign(registry, originals);
      clearConfigCache();
      removeDir(dir);
    }
  });
});

// Keep last: vi.resetModules affects later imports.
describe("simulation import", () => {
  it("reads no config or prompt file and creates no client on import", async () => {
    vi.resetModules();
    spies.loadConfig.mockClear();
    spies.createServiceRoleClient.mockClear();
    const read = vi.spyOn(fs, "readFileSync");
    const readAsync = vi.spyOn(fs.promises, "readFile");
    const isRuntimeFile = (p: unknown) =>
      /app-config|[\\/]prompts[\\/]/.test(String(p)) &&
      /\.(ya?ml|md)$/.test(String(p));
    const mod = await import("../simulation");
    expect(mod.simulationStage.name).toBe("simulation");
    expect(spies.loadConfig).not.toHaveBeenCalled();
    expect(spies.createServiceRoleClient).not.toHaveBeenCalled();
    expect(read.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    expect(readAsync.mock.calls.filter(([p]) => isRuntimeFile(p))).toEqual([]);
    read.mockRestore();
    readAsync.mockRestore();
  });
});
