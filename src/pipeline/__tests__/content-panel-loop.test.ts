/**
 * Orchestrator proof for content-panel (task 9.2, FR-PANEL-30).
 *
 * Runs the real orchestrator with a scripted content_panel variant that returns
 * loop_back panel_revision until the bound, then completes once boundReached is
 * set. Same in-memory harness as orchestrator-loops.property.test.ts.
 * Every config value is TEST ONLY, in a temporary copy of the config directory.
 */
import fs from "node:fs";

import YAML from "yaml";
import { z } from "zod";
import { afterAll, afterEach, describe, expect, it } from "vitest";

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
  type FinishRunParams,
  type StageRunners,
} from "../orchestrator";
import type {
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState } from "../resume-state";

const PANEL_BOUND = 2; // TEST ONLY

const originals = { ...STAGE_REGISTRY };
const registry = STAGE_REGISTRY as unknown as Record<
  StageName,
  StageImplementation
>;

afterAll(() => {
  Object.assign(registry, originals);
});

const dirs: string[] = [];
afterEach(() => {
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});

function makeConfigDir(): string {
  const dir = copyCommittedConfig();
  dirs.push(dir);
  const edit = (
    file: "procedure" | "runtime",
    sets: Array<[string[], number]>,
  ) => {
    const p = configFilePath(dir, file);
    const doc = YAML.parseDocument(fs.readFileSync(p, "utf8"));
    for (const [keyPath, value] of sets) doc.setIn(keyPath, value);
    fs.writeFileSync(p, String(doc), "utf8");
  };
  edit("procedure", [
    [["content_panel", "max_revision_rounds"], PANEL_BOUND],
    [["rewrite", "max_rounds_scientist"], 1], // TEST ONLY
    [["rewrite", "max_rounds_business"], 1], // TEST ONLY
  ]);
  edit("runtime", [
    [["stages", "max_attempts"], 3], // TEST ONLY
    [["stages", "attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "literature_attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "item_writer_attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "language_reviewer_attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "content_panel_attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "structural_screening_attempt_timeout_seconds"], 60], // TEST ONLY
    [["stages", "simulation_attempt_timeout_seconds"], 60], // TEST ONLY
  ]);
  return dir;
}

interface Seen {
  boundReasons: Array<string | undefined>;
}

function installFakes(seen: Seen): void {
  for (const name of STAGE_ORDER) {
    registry[name] = {
      name,
      inputSchema: z.unknown(),
      outputSchema: z.unknown(),
      modelKey: null,
      isStub: true,
      async run(ctx: StageContext): Promise<StageOutcome> {
        if (name !== "content_panel") {
          return { kind: "completed", output: {} };
        }
        seen.boundReasons.push(ctx.boundReached?.reason);
        return ctx.boundReached !== undefined
          ? { kind: "completed", output: {} }
          : { kind: "loop_back", reason: "panel_revision" };
      },
    };
  }
}

describe("content_panel under the real orchestrator", () => {
  it("receives boundReached panel_revision after the bound and no InvalidLoopBack is raised", async () => {
    const seen: Seen = { boundReasons: [] };
    installFakes(seen);
    const ends: EndAttemptParams[] = [];
    const finish: FinishRunParams[] = [];
    let n = 0;
    const deps: StageRunners = {
      async startAttempt() {
        return { result: "applied", attemptId: `attempt-${n++}` };
      },
      async endAttempt(p) {
        ends.push(p);
        return "applied";
      },
      async openInterrupt() {
        return "applied";
      },
      async abandonRun() {
        return "applied";
      },
      async finishRun(p) {
        finish.push(p);
        return "applied";
      },
      async appendConfigSnapshot() {
        return "applied";
      },
      async heartbeat() {
        return "applied";
      },
      async readCancelRequested() {
        return false;
      },
    };
    const run: ClaimedRun = {
      runId: "run-TEST-ONLY",
      creatorRole: "scientist",
      resumeState: initialResumeState("TEST ONLY", "scientist"),
      pendingInterrupt: null,
      attemptHistory: [],
      recordedValues: [],
      claimHashes: null,
      configOptions: { configDir: makeConfigDir() },
    };

    // An InvalidLoopBack would reject here.
    await expect(
      runClaimedRun(run, deps, new AbortController().signal),
    ).resolves.not.toThrow();

    // PANEL_BOUND loops, then one rerun with the bound reached.
    expect(seen.boundReasons).toEqual([
      ...Array<undefined>(PANEL_BOUND + 1).fill(undefined),
      "panel_revision",
    ]);
    const looped = ends.filter((e) => e.status === "looped_back");
    expect(looped).toHaveLength(PANEL_BOUND);
    expect(looped.every((e) => e.loopReason === "panel_revision")).toBe(true);
    expect(finish).toHaveLength(1);
    expect(finish[0]?.status).toBe("succeeded");
  });
});
