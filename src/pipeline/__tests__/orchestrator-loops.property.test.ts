/**
 * Property test for loop bounds (pipeline-skeleton, task 6.3).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.asyncProperty, fc.record, fc.array, fc.constantFrom, fc.integer.
 *
 * Every config value is TEST ONLY, written into a temporary copy of the
 * committed config directory; no committed file is modified.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fs from "node:fs";

import fc from "fast-check";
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
  LoopReason,
  StageContext,
  StageImplementation,
  StageOutcome,
} from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState } from "../resume-state";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100; // TEST ONLY

type Role = "scientist" | "business";
type Entry = "pass" | "loop";

/** Stages that script a loop_back, with the reason each may use. */
const SCRIPTED: ReadonlyArray<readonly [StageName, LoopReason]> = [
  ["content_panel", "panel_revision"],
  ["structural_screening", "too_few_items"],
  ["simulation", "too_few_items"],
];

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

/** Temp config dir with TEST ONLY bounds and runtime values. */
function makeConfigDir(bounds: {
  panel: number;
  scientist: number;
  business: number;
}): string {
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
    [["content_panel", "max_revision_rounds"], bounds.panel],
    [["rewrite", "max_rounds_scientist"], bounds.scientist],
    [["rewrite", "max_rounds_business"], bounds.business],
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

/** Installs fake stages that follow the per-stage scripts. */
function installFakes(scripts: Record<string, Entry[]>): void {
  const cursor: Record<string, number> = {};
  for (const name of STAGE_ORDER) {
    const loopReason = SCRIPTED.find(([s]) => s === name)?.[1];
    registry[name] = {
      name,
      inputSchema: z.unknown(),
      outputSchema: z.unknown(),
      modelKey: null,
      isStub: true,
      async run(ctx: StageContext): Promise<StageOutcome> {
        if (loopReason === undefined || ctx.boundReached !== undefined) {
          return { kind: "completed", output: {} };
        }
        const i = (cursor[name] = (cursor[name] ?? 0) + 1) - 1;
        const entry = scripts[name]?.[i] ?? "pass";
        return entry === "loop"
          ? { kind: "loop_back", reason: loopReason }
          : { kind: "completed", output: {} };
      },
    };
  }
}

interface Recorded {
  ends: EndAttemptParams[];
  finish: FinishRunParams[];
}

function makeDeps(rec: Recorded): StageRunners {
  let n = 0;
  return {
    async startAttempt() {
      return { result: "applied", attemptId: `attempt-${n++}` };
    },
    async endAttempt(p) {
      rec.ends.push(p);
      return "applied";
    },
    async openInterrupt() {
      return "applied";
    },
    async abandonRun() {
      return "applied";
    },
    async finishRun(p) {
      rec.finish.push(p);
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
}

/** Expected loop counts, simulated from Requirement 8 on the scripts alone. */
function expectedCounts(
  scripts: Record<string, Entry[]>,
  bounds: { panel: number; tooFew: number },
): { panel_revision: number; too_few_items: number } {
  const counts = { panel_revision: 0, too_few_items: 0 };
  const cursor: Record<string, number> = {};
  const next = (s: string): Entry => {
    const i = (cursor[s] = (cursor[s] ?? 0) + 1) - 1;
    return scripts[s]?.[i] ?? "pass";
  };
  for (;;) {
    let looped = false;
    for (const [stage, reason] of SCRIPTED) {
      const bound = reason === "panel_revision" ? bounds.panel : bounds.tooFew;
      if (next(stage) === "loop" && counts[reason] < bound) {
        counts[reason] += 1;
        looped = true;
        break;
      }
      // else pass, or bound reached: the stage reruns and completes
    }
    if (!looped) return counts;
  }
}

const entriesArb = fc.array(fc.constantFrom<Entry>("pass", "loop"), {
  maxLength: 8,
});

describe("orchestrator loop bounds", () => {
  it("Property 3: loop counts stay within their bounds and always target item_writer", async () => {
    // Feature: pipeline-skeleton, Property 3: Loop counts stay within their bounds and always target item_writer
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          role: fc.constantFrom<Role>("scientist", "business"),
          panel: fc.integer({ min: 1, max: 4 }),
          scientist: fc.integer({ min: 1, max: 4 }),
          business: fc.integer({ min: 1, max: 4 }),
          scripts: fc.record({
            content_panel: entriesArb,
            structural_screening: entriesArb,
            simulation: entriesArb,
          }),
        }),
        async ({ role, panel, scientist, business, scripts }) => {
          const dir = makeConfigDir({ panel, scientist, business });
          installFakes(scripts);
          const tooFew = role === "scientist" ? scientist : business;
          const rec: Recorded = { ends: [], finish: [] };
          const run: ClaimedRun = {
            runId: "run-TEST-ONLY",
            creatorRole: role,
            resumeState: initialResumeState("TEST ONLY", role),
            pendingInterrupt: null,
            attemptHistory: [],
            recordedValues: [],
            claimHashes: null,
            configOptions: { configDir: dir },
          };
          await runClaimedRun(run, makeDeps(rec), new AbortController().signal);
          clearConfigCache();

          const looped = rec.ends.filter((e) => e.status === "looped_back");
          // Every loop targets item_writer with a reason and one more round.
          looped.forEach((e, i) => {
            expect(e.loopReason).not.toBeNull();
            expect(e.resumeState?.nextStage).toBe("item_writer");
            expect(e.resumeState?.loopRound).toBe(i + 1);
          });
          // Only looped_back attempts carry a loop reason.
          for (const e of rec.ends) {
            if (e.status !== "looped_back") expect(e.loopReason).toBeNull();
          }
          // Counts never exceed their bounds.
          const n = (r: LoopReason) =>
            looped.filter((e) => e.loopReason === r).length;
          expect(n("panel_revision")).toBeLessThanOrEqual(panel);
          expect(n("too_few_items")).toBeLessThanOrEqual(tooFew);
          // Counts match the model; the run still finishes.
          const expected = expectedCounts(scripts, { panel, tooFew });
          expect(n("panel_revision")).toBe(expected.panel_revision);
          expect(n("too_few_items")).toBe(expected.too_few_items);
          const last = looped.at(-1)?.resumeState;
          if (last) expect(last.loopCounts).toBeDefined();
          expect(rec.finish).toHaveLength(1);
          expect(rec.finish[0]?.status).toBe("succeeded");
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
