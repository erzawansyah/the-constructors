/**
 * Tests for src/agents/reporter/source.ts (report-and-review task 7.1).
 * Fixtures are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY).
 * Names verified against fast-check 4.x: fc.assert, fc.asyncProperty, fc.nat.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  loadReportSource,
  readAllPages,
  type SourceClient,
  type SourceQuery,
  type SourceResult,
} from "../source";
import {
  fullSource,
  testContentPanelOutput,
  testLiteratureReport,
  testStructuralOutput,
  TEST_ATTEMPT_IDS,
  TEST_RUN_ID,
} from "./fixtures";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

describe("readAllPages", () => {
  it("returns 1203 rows whole and in order", async () => {
    const all = Array.from({ length: 1203 }, (_, i) => i);
    const out = await readAllPages(async (from, to) => all.slice(from, to + 1));
    expect(out).toEqual(all);
  });

  // Feature: report-and-review, Property 6: Paging
  it("Property 6: any row count comes back whole and in order", async () => {
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: 2500 }), async (n) => {
        const all = Array.from({ length: n }, (_, i) => i);
        expect(await readAllPages(async (from, to) => all.slice(from, to + 1))).toEqual(all);
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

type Filter = { column: string; value: unknown };
interface Recorded {
  table: string;
  eqs: Filter[];
}

/** A fake client: tables hold rows; `from()` records its eq filters. */
function fakeClient(tables: Record<string, Record<string, unknown>[]>) {
  const log: Recorded[] = [];
  const client: SourceClient = {
    from(table) {
      return {
        select() {
          const rec: Recorded = { table, eqs: [] };
          log.push(rec);
          let from = 0;
          let to = Number.MAX_SAFE_INTEGER;
          let limit: number | null = null;
          const self: SourceQuery = {
            eq(column, value) {
              rec.eqs.push({ column, value });
              return self;
            },
            in() {
              return self;
            },
            order() {
              return self;
            },
            range(f, t) {
              from = f;
              to = t;
              return self;
            },
            limit(n) {
              limit = n;
              return self;
            },
            then(onfulfilled, onrejected) {
              const all = (tables[table] ?? []).filter((row) =>
                rec.eqs.every((e) => row[e.column] === undefined || row[e.column] === e.value),
              );
              const sliced = all.slice(from, to + 1).slice(0, limit ?? undefined);
              const result: SourceResult = { data: sliced, error: null };
              return Promise.resolve(result).then(onfulfilled, onrejected);
            },
          };
          return self;
        },
      };
    },
  };
  return { client, log };
}

function stageRow(
  id: string,
  stage_name: string,
  loop_round: number,
  attempt: number,
  output: unknown,
  status = "succeeded",
) {
  return { id, run_id: TEST_RUN_ID, stage_name, loop_round, attempt, status, output };
}

function build(over: { stages?: Record<string, unknown>[]; calls?: Record<string, unknown>[] } = {}) {
  const base = fullSource();
  const report = testLiteratureReport();
  const dropped = Array.from({ length: 1203 }, (_, i) => ({
    run_id: TEST_RUN_ID,
    item_ref: `it-${i + 1}@v1`,
    stage: "structural_screening",
    reason: "TEST ONLY",
    metric_values: null,
    threshold_value: null,
    config_hash: null,
    created_at: "2026-01-01T00:00:00.000Z",
  }));
  const tables = {
    pipeline_runs: [
      {
        id: TEST_RUN_ID,
        creator_role: "scientist",
        config_snapshot: {
          entries: [
            { at: "t", hashes: { "TEST ONLY.yaml": "h1" } },
            { at: "t", file: "TEST ONLY.yaml", key: "k", value: 1 },
            { at: "t", file: "TEST ONLY.yaml", key: "k", value: 2 },
          ],
        },
      },
    ],
    stage_results:
      over.stages ??
      [
        stageRow(TEST_ATTEMPT_IDS[0], "content_panel", 0, 1, testContentPanelOutput(report)),
        stageRow(TEST_ATTEMPT_IDS[1], "structural_screening", 0, 1, testStructuralOutput(report)),
      ],
    dropped_items: dropped,
    agent_decisions: [],
    interrupts: [],
    agent_calls: over.calls ?? [],
    sim_cfa_rehearsals: [
      { run_id: TEST_RUN_ID, round: 0, label_text: "TEST ONLY", results: { a: 1 } },
    ],
  };
  const fake = fakeClient(tables);
  const deps = { client: fake.client, pool: { load: async () => base.pool } };
  return { fake, deps, base };
}

describe("loadReportSource", () => {
  it("pages 1203 dropped rows whole and in order", async () => {
    const { deps, base } = build();
    const source = await loadReportSource(deps, TEST_RUN_ID, base.input);
    expect(source.dropped).toHaveLength(1203);
    expect(source.dropped[1202].item_ref).toBe("it-1203@v1");
  });

  it("chooses the latest succeeded attempt", async () => {
    const report = testLiteratureReport();
    const newer = { ...testContentPanelOutput(report), round: 1 };
    const { deps, base } = build({
      stages: [
        stageRow(TEST_ATTEMPT_IDS[0], "content_panel", 0, 1, testContentPanelOutput(report)),
        stageRow("33333333-3333-4333-8333-333333333399", "content_panel", 1, 1, newer),
        stageRow("33333333-3333-4333-8333-333333333398", "content_panel", 1, 2, newer, "failed"),
        stageRow(TEST_ATTEMPT_IDS[1], "structural_screening", 0, 1, testStructuralOutput(report)),
      ],
    });
    const source = await loadReportSource(deps, TEST_RUN_ID, base.input);
    expect(source.contentPanel?.attemptId).toBe("33333333-3333-4333-8333-333333333399");
    expect(source.contentPanel?.output.round).toBe(1);
  });

  it("a missing structural output gives structural null", async () => {
    const report = testLiteratureReport();
    const { deps, base } = build({
      stages: [stageRow(TEST_ATTEMPT_IDS[0], "content_panel", 0, 1, testContentPanelOutput(report))],
    });
    const source = await loadReportSource(deps, TEST_RUN_ID, base.input);
    expect(source.structural).toBeNull();
    expect(source.contentPanel).not.toBeNull();
  });

  it("aggregates agent_calls per distinct tuple and reads config", async () => {
    const call = (judge: string) => ({
      run_id: TEST_RUN_ID,
      stage: "content_panel",
      judge_id: judge,
      prompt_stage: "content_panel",
      prompt_version: "v",
      vendor: "vendor",
      model_id: "model",
      model_version: null,
      temperature: "0",
    });
    const { deps, base } = build({ calls: [call("j1"), call("j1"), call("j2")] });
    const source = await loadReportSource(deps, TEST_RUN_ID, base.input);
    expect(source.modelUse.map((m) => [m.judge_id, m.calls, m.temperature])).toEqual([
      ["j1", 2, 0],
      ["j2", 1, 0],
    ]);
    expect(source.configSnapshot).toEqual({
      hashes: { "TEST ONLY.yaml": "h1" },
      values: [{ file: "TEST ONLY.yaml", key: "k", value: 2 }],
    });
    expect(source.rehearsal).toEqual({ round: 0, labelText: "TEST ONLY", results: { a: 1 } });
  });

  it("filters every query by the given run and touches no respondent table", async () => {
    const { fake, deps, base } = build();
    await loadReportSource(deps, TEST_RUN_ID, base.input);
    expect(fake.log.length).toBeGreaterThan(0);
    for (const rec of fake.log) {
      const filter = rec.eqs.find(
        (e) => (e.column === "run_id" || (rec.table === "pipeline_runs" && e.column === "id")) && e.value === TEST_RUN_ID,
      );
      expect(filter, `table ${rec.table}`).toBeDefined();
    }
    const tables = fake.log.map((r) => r.table);
    expect(tables).not.toContain("human_responses");
    expect(tables.some((t) => t.startsWith("sim_") && t !== "sim_cfa_rehearsals")).toBe(false);
  });

  it("skips the rehearsal query when the simulation was skipped", async () => {
    const { fake, deps, base } = build();
    await loadReportSource(deps, TEST_RUN_ID, { ...base.input, skipped: true, rehearsal: null });
    expect(fake.log.map((r) => r.table)).not.toContain("sim_cfa_rehearsals");
  });
});
