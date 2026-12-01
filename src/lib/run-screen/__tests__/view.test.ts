/**
 * Unit and type tests for the run-screen display model (run-screen
 * Requirements 5.5, 5.7, 11.3, 11.4). Dates and ids are `TEST ONLY`.
 */
import { describe, expect, it } from "vitest";
import type { StageAttemptStatus } from "@/pipeline/read-model";
import type { RunStatus } from "@/pipeline/state-machine";
import {
  ATTEMPT_STATUS_TONE,
  ATTEMPT_STATUS_VALUES,
  RUN_STATUS_TONE,
  RUN_STATUSES,
  TERMINAL_RUN_STATUSES,
  orderRunList,
} from "../view";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
function assertType<_T extends true>(): void {}

// Compile-time checks: a mismatch fails `npm run typecheck`.
assertType<Equal<(typeof RUN_STATUSES)[number], RunStatus>>();
assertType<
  Equal<
    (typeof ATTEMPT_STATUS_VALUES)[number],
    StageAttemptStatus | "not_started"
  >
>();
// TERMINAL is a subset of RunStatus (enforced by `satisfies`) and exactly the
// three terminal statuses.
assertType<
  Equal<
    (typeof TERMINAL_RUN_STATUSES)[number],
    Extract<RunStatus, "succeeded" | "failed" | "cancelled">
  >
>();

describe("status lists", () => {
  it("have no duplicates and TERMINAL is inside RUN_STATUSES", () => {
    expect(new Set(RUN_STATUSES).size).toBe(RUN_STATUSES.length);
    expect(new Set(ATTEMPT_STATUS_VALUES).size).toBe(
      ATTEMPT_STATUS_VALUES.length,
    );
    for (const s of TERMINAL_RUN_STATUSES) {
      expect(RUN_STATUSES).toContain(s);
    }
  });
});

describe("tone maps", () => {
  it("awaiting_input and asked are waiting", () => {
    expect(RUN_STATUS_TONE.awaiting_input).toBe("waiting");
    expect(ATTEMPT_STATUS_TONE.asked).toBe("waiting");
  });

  it("a succeeded run is neutral", () => {
    expect(RUN_STATUS_TONE.succeeded).toBe("neutral");
  });

  it("cover every status", () => {
    expect(Object.keys(RUN_STATUS_TONE).sort()).toEqual(
      [...RUN_STATUSES].sort(),
    );
    expect(Object.keys(ATTEMPT_STATUS_TONE).sort()).toEqual(
      [...ATTEMPT_STATUS_VALUES].sort(),
    );
  });
});

describe("orderRunList", () => {
  it("returns an empty list for an empty list", () => {
    expect(orderRunList([])).toEqual([]);
  });

  it("throws naming an unparsable date", () => {
    expect(() =>
      orderRunList([{ status: "running", createdAt: "TEST ONLY not-a-date" }]),
    ).toThrow(/TEST ONLY not-a-date/);
  });

  it("puts non-terminal runs first, newest first within each group", () => {
    const rows = [
      { id: "a", status: "succeeded", createdAt: "2026-01-03T00:00:00Z" },
      { id: "b", status: "running", createdAt: "2026-01-01T00:00:00Z" },
      { id: "c", status: "awaiting_input", createdAt: "2026-01-02T00:00:00Z" },
      { id: "d", status: "failed", createdAt: "2026-01-04T00:00:00Z" },
    ] as const;
    expect(orderRunList(rows).map((r) => r.id)).toEqual(["c", "b", "d", "a"]);
  });
});
