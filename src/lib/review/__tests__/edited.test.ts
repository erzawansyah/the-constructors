/**
 * Tests for src/lib/review/edited.ts, pure part (report-and-review task 2.5).
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.array, fc.record, fc.constantFrom, fc.nat.
 * Seed: fixed at 20260101 (TEST ONLY).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { classifyEdits, type ItemEditRow } from "../edited";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

function row(
  item_id: string,
  edit_type: ItemEditRow["edit_type"],
  second: number,
): ItemEditRow {
  return {
    item_id,
    edit_type,
    previous_text: null,
    new_text: null,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
  };
}

describe("classifyEdits", () => {
  it("collects text changes and modified rows as edited", () => {
    const out = classifyEdits([
      row("it-1", "text_changed", 1),
      row("it-2", "modified", 2),
    ]);
    expect(out).toEqual({ edited: ["it-1", "it-2"], added: [] });
  });

  it("an added item is added; removed afterwards it is not", () => {
    expect(classifyEdits([row("it-9", "added", 1)]).added).toEqual(["it-9"]);
    expect(
      classifyEdits([row("it-9", "added", 1), row("it-9", "removed", 2)]).added,
    ).toEqual([]);
  });

  it("a removed-then-added item is added again", () => {
    const out = classifyEdits([
      row("it-2", "removed", 1),
      row("it-2", "added", 2),
    ]);
    expect(out.added).toEqual(["it-2"]);
  });

  it("orders by created_at, not by input order", () => {
    const out = classifyEdits([row("it-2", "added", 2), row("it-2", "removed", 1)]);
    expect(out.added).toEqual(["it-2"]);
  });

  it("returns empty lists for no rows", () => {
    expect(classifyEdits([])).toEqual({ edited: [], added: [] });
  });

  // Feature: report-and-review, Property 11: classifyEdits
  it("Property 11: results hold only input ids; a last 'removed' is never added", () => {
    const rowArb = fc.record({
      id: fc.nat({ max: 5 }),
      type: fc.constantFrom(
        "added" as const,
        "removed" as const,
        "text_changed" as const,
        "modified" as const,
      ),
    });
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 15 }), (specs) => {
        const rows = specs.map((s, i) => row(`it-${s.id + 1}`, s.type, i));
        const out = classifyEdits(rows);
        const ids = new Set(rows.map((r) => r.item_id));
        for (const id of [...out.edited, ...out.added]) expect(ids.has(id)).toBe(true);
        for (const id of ids) {
          const addRemove = rows.filter(
            (r) => r.item_id === id && (r.edit_type === "added" || r.edit_type === "removed"),
          );
          const last = addRemove[addRemove.length - 1];
          if (last?.edit_type === "removed") expect(out.added).not.toContain(id);
        }
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});
