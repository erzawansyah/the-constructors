/**
 * run-screen property tests for projectRunView (design "Correctness Properties").
 *
 * fast-check API checked against the installed fast-check 4.x types
 * (read-model.property.test.ts uses the same names): fc.assert, fc.property,
 * fc.record, fc.array, fc.constantFrom, fc.option, fc.integer, fc.boolean,
 * fc.string, fc.oneof, fc.constant, fc.uuid, fc.dictionary.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: 20260101 (TEST ONLY), the constant the other property tests use.
 */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// project.ts imports read-model, which imports the Supabase server client.
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
// runScreenLabels() reads every label through copy(); a TEST ONLY stand-in
// records which keys were read.
const copyCalls: string[] = [];
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string, values?: Record<string, string>) => {
    copyCalls.push(key);
    return `TEST ONLY ${key} ${JSON.stringify(values ?? {})}`;
  },
}));

import { LOOP_REASONS } from "@/pipeline/outcomes";
import type { RunView } from "@/pipeline/read-model";
import { STAGE_ORDER } from "@/pipeline/registry";
import type { RunStatus } from "@/pipeline/state-machine";
import {
  projectRunView,
  runScreenLabels,
  type ProjectionDeps,
} from "../project";
import {
  ATTEMPT_STATUS_VALUES,
  RUN_STATUSES,
  STAGE_DISPLAY_STATUS_VALUES,
  TERMINAL_RUN_STATUSES,
} from "../view";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const deps: ProjectionDeps = {
  text: (key, values) => `TEST ONLY ${key} ${JSON.stringify(values ?? {})}`,
  failureText: (f) => `TEST ONLY failure ${f.code}`,
  logMissingFailure: () => {},
};

const arbStage = fc.constantFrom(...STAGE_ORDER);
const arbStatus = fc.constantFrom(...ATTEMPT_STATUS_VALUES);

const arbStageRow = fc.record({
  name: arbStage,
  status: arbStatus,
  attempt: fc.integer({ min: 1, max: 5 }),
  isStub: fc.boolean(),
});

const arbLoopCounts = fc.record(
  Object.fromEntries(
    LOOP_REASONS.map((r) => [r, fc.integer({ min: 0, max: 5 })]),
  ),
) as fc.Arbitrary<RunView["loopCounts"]>;

function arbRunView(
  stages: fc.Arbitrary<
    Array<{
      name: (typeof STAGE_ORDER)[number];
      status: string;
      attempt: number;
      isStub: boolean;
    }>
  >,
): fc.Arbitrary<RunView> {
  return fc
    .record({
      status: fc.constantFrom<RunStatus>(...RUN_STATUSES),
      currentStage: fc.option(arbStage, { nil: null }),
      loopRound: fc.integer({ min: 0, max: 5 }),
      loopCounts: arbLoopCounts,
      stubCoverage: fc.constantFrom("all", "some", "none"),
      brief: fc.constant(null),
      requestText: fc.option(fc.string({ maxLength: 20 }), { nil: null }),
      stages,
      openQuestion: fc.option(
        fc.record({
          id: fc.uuid(),
          stage: arbStage,
          question: fc.string({ maxLength: 20 }),
          options: fc.option(
            fc.array(fc.string({ maxLength: 10 }), { maxLength: 4 }),
            { nil: null },
          ),
        }),
        { nil: undefined },
      ),
    })
    .map((r) => ({
      ...r,
      stages: r.stages.map((s) => ({
        name: s.name,
        nameKey: `stage_names.${s.name}` as const,
        status: s.status,
        attempt: s.attempt,
        isStub: s.isStub,
      })),
    })) as fc.Arbitrary<RunView>;
}

describe("projectRunView stage list properties", () => {
  // Feature: run-screen, Property 2: Stage_List projection and label coverage
  // Validates: Requirements 5.2, 5.4, 5.5, 15.2
  it("keeps stage order and carries each non-asked status unchanged", () => {
    fc.assert(
      fc.property(
        arbRunView(fc.array(arbStageRow, { maxLength: 12 })),
        (view) => {
          const out = projectRunView("TEST ONLY run", view, deps);
          expect(out.stages.map((s) => s.name)).toEqual(
            view.stages.map((s) => s.name),
          );
          out.stages.forEach((s, i) => {
            if (view.stages[i].status !== "asked") {
              expect(s.status).toBe(view.stages[i].status);
            }
          });
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: run-screen, Property 2: Stage_List projection and label coverage
  // Validates: Requirements 5.2, 5.4, 5.5, 15.2
  it("projects every Stage_Order stage with a status in STAGE_DISPLAY_STATUS_VALUES", () => {
    const full = fc
      .array(arbStatus, {
        minLength: STAGE_ORDER.length,
        maxLength: STAGE_ORDER.length,
      })
      .chain((statuses) =>
        arbRunView(
          fc.constant(
            STAGE_ORDER.map((name, i) => ({
              name,
              status: statuses[i],
              attempt: 1,
              isStub: false,
            })),
          ),
        ),
      );
    fc.assert(
      fc.property(full, (view) => {
        const out = projectRunView("TEST ONLY run", view, deps);
        expect(out.stages.map((s) => s.name)).toEqual([...STAGE_ORDER]);
        out.stages.forEach((s, i) => {
          if (view.stages[i].status !== "asked") {
            expect(s.status).toBe(view.stages[i].status);
          }
          expect(STAGE_DISPLAY_STATUS_VALUES).toContain(s.status);
        });
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: run-screen, Property 2: Stage_List projection and label coverage
  // Validates: Requirements 5.4, 5.6, 15.2
  it("throws naming any status outside ATTEMPT_STATUS_VALUES", () => {
    const unknownStatus = fc
      .string({ maxLength: 20 })
      .filter((s) => !(ATTEMPT_STATUS_VALUES as readonly string[]).includes(s));
    const withUnknown = fc
      .tuple(
        fc.array(arbStageRow, { maxLength: 5 }),
        fc.record({ ...arbStageRow_shape(), status: unknownStatus }),
        fc.array(arbStageRow, { maxLength: 5 }),
      )
      .chain(([before, bad, after]) =>
        arbRunView(fc.constant([...before, bad, ...after])),
      )
      .map((view) => view);
    fc.assert(
      fc.property(withUnknown, (view) => {
        const bad = view.stages.find(
          (s) =>
            !(ATTEMPT_STATUS_VALUES as readonly string[]).includes(s.status),
        )!;
        expect(() => projectRunView("TEST ONLY run", view, deps)).toThrowError(
          `No run_page.attempt_status label for stage status "${bad.status}".`,
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  // Feature: run-screen, Property 2: Stage_List projection and label coverage
  // Validates: Requirements 5.5, 15.2
  it("runScreenLabels reads a label for every run status, attempt status and stage", () => {
    copyCalls.length = 0;
    const labels = runScreenLabels();
    for (const s of ATTEMPT_STATUS_VALUES) {
      expect(labels.attemptStatus[s]).toBe(
        `TEST ONLY run_page.attempt_status.${s} {}`,
      );
    }
    for (const s of RUN_STATUSES) {
      expect(labels.runStatus[s]).toBe(`TEST ONLY pipeline_run.status_${s} {}`);
    }
    for (const n of STAGE_ORDER) {
      expect(labels.stageNames[n]).toBe(`TEST ONLY stage_names.${n} {}`);
    }
    expect(Object.keys(labels.attemptStatus).sort()).toEqual(
      [...ATTEMPT_STATUS_VALUES].sort(),
    );
  });
});

function arbStageRow_shape() {
  return {
    name: arbStage,
    attempt: fc.integer({ min: 1, max: 5 }),
    isStub: fc.boolean(),
  };
}

// ---------------------------------------------------------------------------
// Property 5 (task 3.3)
// ---------------------------------------------------------------------------
const BASIS_MARKER = "TEST ONLY basis-marker"; // TEST ONLY
const REQUEST_MARKER = "TEST ONLY request-marker"; // TEST ONLY
const CONFIG_KEY_MARKER = "TEST ONLY config-key-marker"; // TEST ONLY
const CONFIG_FILE_MARKER = "TEST ONLY config-file-marker.yaml"; // TEST ONLY

// RunScreenView keys, from view.ts (type RunScreenView).
const RUN_SCREEN_VIEW_KEYS = [
  "status",
  "currentStage",
  "stubCoverage",
  "preparingNextQuestion",
  "brief",
  "stages",
  "openQuestion",
  "terminal",
].sort();
const FORBIDDEN_FIELD_NAMES = [
  "loopRound",
  "loopCounts",
  "attempt",
  "isStub",
  "basis",
  "requestText",
  "configKey",
  "configFile",
];

function collectKeys(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) collectKeys(v, into);
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      collectKeys(v, into);
    }
  }
}

const arbFailure = fc.record({
  code: fc.string({ minLength: 1, maxLength: 10 }),
  copyKey: fc.string({ maxLength: 10 }),
  stage: fc.option(arbStage, { nil: null }),
  stageNameKey: fc.constant(null),
  configKey: fc.constant(CONFIG_KEY_MARKER),
  configFile: fc.option(fc.constant(CONFIG_FILE_MARKER), { nil: undefined }),
});

const arbEarlyEnd = fc.record({
  code: fc.constant("existing_scale"),
  stage: arbStage,
  basis: fc.record({
    marker: fc.constant(BASIS_MARKER),
    n: fc.integer({ min: 0, max: 9 }),
  }),
});

const arbTerminal = fc.oneof(
  fc.constant(undefined),
  fc.record({ earlyEnd: arbEarlyEnd }),
  fc.record({ failure: arbFailure }),
  fc.record({ earlyEnd: arbEarlyEnd, failure: arbFailure }),
);

describe("projectRunView displayed fields only", () => {
  // Feature: run-screen, Property 5: Projection carries only displayed fields
  // Validates: Requirements 9.6, 9.11, 13.7, 14.5
  it("leaks no basis, loop field, request text or failure config key", () => {
    const arbView = fc
      .tuple(
        arbRunView(fc.array(arbStageRow, { maxLength: 12 })),
        arbTerminal,
        fc.string({ maxLength: 10 }),
      )
      .map(
        ([v, terminal, req]) =>
          ({
            ...v,
            requestText: `${REQUEST_MARKER} ${req}`,
            terminal,
          }) as unknown as RunView,
      );
    fc.assert(
      fc.property(arbView, (view) => {
        const out = projectRunView("TEST ONLY run", view, deps);
        const json = JSON.stringify(out);
        expect(json).not.toContain(BASIS_MARKER);
        expect(json).not.toContain(REQUEST_MARKER);
        expect(json).not.toContain(CONFIG_KEY_MARKER);
        expect(Object.keys(out).sort()).toEqual(RUN_SCREEN_VIEW_KEYS);
        const keys = new Set<string>();
        collectKeys(out, keys);
        for (const name of FORBIDDEN_FIELD_NAMES) {
          expect(keys.has(name)).toBe(false);
        }
        // The config file name is displayed only on a failed terminal panel.
        if (json.includes(CONFIG_FILE_MARKER)) {
          expect(out.terminal?.kind).toBe("failed");
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 6 (task 3.4)
// ---------------------------------------------------------------------------
// Distinct TEST ONLY text per key and per failure, so a wrong key or a swapped
// field shows up as a different string.
const spyText = (key: string, values?: Record<string, string>): string =>
  `TEST ONLY text<${key}|${JSON.stringify(values ?? {})}>`;
const spyFailureText = (f: { code: string; copyKey: string }): string =>
  `TEST ONLY failure<${f.code}|${f.copyKey}>`;

function spyDeps(): { deps: ProjectionDeps; logged: string[] } {
  const logged: string[] = [];
  return {
    logged,
    deps: {
      text: spyText as ProjectionDeps["text"],
      failureText: spyFailureText as ProjectionDeps["failureText"],
      logMissingFailure: (id) => {
        logged.push(id);
      },
    },
  };
}

const NON_TERMINAL = ["queued", "running", "awaiting_input"] as const;

describe("projectRunView terminal display", () => {
  const arbBase = arbRunView(fc.array(arbStageRow, { maxLength: 4 }));
  const arbRunId = fc.uuid();

  // Feature: run-screen, Property 6: Terminal display matches the outcome
  // Validates: Requirements 9.1, 9.2, 9.7, 9.8, 9.9, 9.10
  it("maps every status and terminal combination to the right display", () => {
    fc.assert(
      fc.property(arbBase, arbTerminal, arbRunId, (base, terminal, runId) => {
        const view = { ...base, terminal } as unknown as RunView;
        const { deps: d, logged } = spyDeps();
        const out = projectRunView(runId, view, d);
        const loose = terminal as
          | {
              earlyEnd?: { stage: string };
              failure?: { code: string; copyKey: string; configFile?: string };
            }
          | null
          | undefined;
        const earlyEnd = loose?.earlyEnd;
        const failure = loose?.failure;

        if (view.status === "cancelled") {
          expect(out.terminal).toEqual({ kind: "cancelled" });
          expect(logged).toHaveLength(0);
        } else if (view.status === "succeeded") {
          expect(logged).toHaveLength(0);
          if (!earlyEnd) {
            expect(out.terminal).toEqual({
              kind: "succeeded",
              linkText: spyText("run_page.report_link"),
              href: `/runs/${runId}/report`,
            });
          } else {
            expect(out.terminal).toEqual({
              kind: "early_end",
              heading: spyText("run_page.early_end_heading"),
              body: spyText("pipeline_run.early_end_existing_scale"),
              stageLine: spyText("run_page.early_end_stage_template", {
                stage: spyText(`stage_names.${earlyEnd.stage}`),
              }),
            });
          }
        } else if (view.status === "failed") {
          if (failure) {
            expect(logged).toHaveLength(0);
            expect(out.terminal).toEqual({
              kind: "failed",
              body: spyFailureText(failure),
              configFileLine: failure.configFile
                ? spyText("run_page.failure_config_file_template", {
                    file: failure.configFile,
                  })
                : null,
            });
          } else {
            expect(logged).toEqual([runId]);
            expect(out.terminal).toEqual({
              kind: "failed",
              body: spyText("pipeline_run.failed_generic"),
              configFileLine: null,
            });
          }
        } else {
          expect(
            (NON_TERMINAL as readonly string[]).includes(view.status),
          ).toBe(true);
          expect(out.terminal).toBeNull();
          expect(logged).toHaveLength(0);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 11 (task 17.4)
// ---------------------------------------------------------------------------
describe("projectRunView displayed stage status and current step", () => {
  // Feature: run-screen, Property 11: Displayed stage status and current step
  // Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.14
  it("derives each slot's status from the attempt status and Run_Status, and nulls currentStage when terminal", () => {
    fc.assert(
      fc.property(
        arbRunView(fc.array(arbStageRow, { maxLength: 12 })),
        (view) => {
          const out = projectRunView("TEST ONLY run", view, deps);
          expect(out.stages).toHaveLength(view.stages.length);
          out.stages.forEach((s, i) => {
            const attempt = view.stages[i].status;
            expect(s.name).toBe(view.stages[i].name);
            if (attempt !== "asked") {
              expect(s.status).toBe(attempt);
            } else if (view.status === "awaiting_input") {
              expect(s.status).toBe("asked");
            } else if (view.status === "cancelled") {
              expect(s.status).toBe("cancelled");
            } else {
              expect(s.status).toBe("answered");
            }
          });
          const terminal = (
            TERMINAL_RUN_STATUSES as readonly string[]
          ).includes(view.status);
          expect(out.currentStage).toBe(terminal ? null : view.currentStage);
          // 16.3: same input, same output (no stored state).
          expect(projectRunView("TEST ONLY run", view, deps)).toEqual(out);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
