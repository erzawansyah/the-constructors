/**
 * Tests for src/lib/review/items.ts (report-and-review task 2.4).
 *
 * Names verified against the installed fast-check 4.x types: fc.assert,
 * fc.property, fc.array, fc.constantFrom, fc.uniqueArray, fc.string, fc.boolean,
 * fc.record, fc.nat.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  addItem,
  belowMinimum,
  dimensionCounts,
  removeItem,
  replaceItemText,
  type ScaleItem,
} from "../items";

const SEED = 20260101; // TEST ONLY
const RUNS = 100;

function item(id: string, dimension: string, text = `TEST ONLY ${id}`): ScaleItem {
  return { id, text, dimension, reverse_keyed: false, origin: "ai_initial" };
}

const dimensionArb = fc.constantFrom<string[]>(
  "Alpha",
  "Beta",
  "Gamma",
  "__proto__",
);

const itemsArb = fc
  .uniqueArray(fc.nat({ max: 40 }), { maxLength: 12 })
  .chain((numbers) =>
    fc
      .array(dimensionArb, {
        minLength: numbers.length,
        maxLength: numbers.length,
      })
      .map((dims) => numbers.map((n, i) => item(`it-${n + 1}`, dims[i]))),
  );

describe("replaceItemText", () => {
  it("changes only the text of the target", () => {
    const items = [item("it-1", "A"), item("it-2", "A")];
    const out = replaceItemText(items, "it-2", "TEST ONLY new");
    expect(out[0]).toEqual(items[0]);
    expect(out[1]).toEqual({ ...items[1], text: "TEST ONLY new" });
    expect(items[1].text).toBe("TEST ONLY it-2");
  });

  it("handles the id __proto__", () => {
    const items = [item("__proto__", "A"), item("it-2", "A")];
    const out = replaceItemText(items, "__proto__", "TEST ONLY x");
    expect(out[0].text).toBe("TEST ONLY x");
    expect(out).toHaveLength(2);
  });

  it("throws RangeError for an unknown id", () => {
    expect(() => replaceItemText([item("it-1", "A")], "it-9", "x")).toThrow(
      RangeError,
    );
  });

  // Feature: report-and-review, Property 7: replaceItemText
  it("Property 7: only the target text changes", () => {
    fc.assert(
      fc.property(itemsArb, fc.string(), (items, text) => {
        fc.pre(items.length > 0);
        const target = items[items.length - 1].id;
        const out = replaceItemText(items, target, text);
        expect(out).toHaveLength(items.length);
        out.forEach((o, i) => {
          expect(o.id).toBe(items[i].id);
          if (items[i].id === target) {
            expect(o).toEqual({ ...items[i], text });
          } else {
            expect(o).toEqual(items[i]);
          }
        });
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

describe("removeItem", () => {
  it("removes the item and keeps the order", () => {
    const items = [item("it-1", "A"), item("it-2", "A"), item("it-3", "B")];
    expect(removeItem(items, "it-2").map((i) => i.id)).toEqual(["it-1", "it-3"]);
  });

  it("throws RangeError for an unknown id", () => {
    expect(() => removeItem([], "it-1")).toThrow(RangeError);
  });

  // Feature: report-and-review, Property 8: removeItem
  it("Property 8: removes exactly one item and keeps the order", () => {
    fc.assert(
      fc.property(itemsArb, (items) => {
        fc.pre(items.length > 0);
        const target = items[0].id;
        const out = removeItem(items, target);
        expect(out.map((i) => i.id)).toEqual(
          items.filter((i) => i.id !== target).map((i) => i.id),
        );
        expect(out).toHaveLength(items.length - 1);
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

describe("addItem", () => {
  it("places the item after the last item of its dimension", () => {
    const items = [item("it-1", "A"), item("it-2", "B"), item("it-3", "A")];
    const out = addItem(items, item("it-9", "A"));
    expect(out.map((i) => i.id)).toEqual(["it-1", "it-2", "it-3", "it-9"]);
    const out2 = addItem(items, item("it-8", "B"));
    expect(out2.map((i) => i.id)).toEqual(["it-1", "it-2", "it-8", "it-3"]);
  });

  it("appends when the dimension has no item", () => {
    const out = addItem([item("it-1", "A")], item("it-2", "C"));
    expect(out.map((i) => i.id)).toEqual(["it-1", "it-2"]);
  });

  it("throws RangeError on a duplicate id, including a removed-then-added id", () => {
    expect(() => addItem([item("it-1", "A")], item("it-1", "A"))).toThrow(
      RangeError,
    );
    const items = [item("it-1", "A"), item("it-2", "A")];
    const again = addItem(removeItem(items, "it-2"), item("it-2", "A"));
    expect(again.map((i) => i.id)).toEqual(["it-1", "it-2"]);
  });

  // Feature: report-and-review, Property 9: addItem
  it("Property 9: adds one item after the last item of its dimension", () => {
    fc.assert(
      fc.property(itemsArb, dimensionArb, (items, dimension) => {
        const added = item("it-new", dimension);
        const out = addItem(items, added);
        expect(out).toHaveLength(items.length + 1);
        expect(out.filter((i) => i.id !== "it-new").map((i) => i.id)).toEqual(
          items.map((i) => i.id),
        );
        const at = out.findIndex((i) => i.id === "it-new");
        const rest = out.slice(at + 1);
        expect(rest.some((i) => i.dimension === dimension)).toBe(false);
      }),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});

describe("dimensionCounts and belowMinimum", () => {
  it("counts a dimension named __proto__ as an own key", () => {
    const items = [item("it-1", "__proto__"), item("it-2", "A")];
    const counts = dimensionCounts(items, ["__proto__", "A", "B"]);
    expect(Object.keys(counts)).toEqual(["__proto__", "A", "B"]);
    expect(Object.getOwnPropertyDescriptor(counts, "__proto__")?.value).toBe(1);
    expect(belowMinimum(counts, 2)).toEqual([
      { dimension: "__proto__", count: 1 },
      { dimension: "A", count: 1 },
      { dimension: "B", count: 0 },
    ]);
  });

  // Feature: report-and-review, Property 10: dimensionCounts and belowMinimum
  it("Property 10: counts sum to listed items; belowMinimum matches count < minimum", () => {
    fc.assert(
      fc.property(
        itemsArb,
        fc.uniqueArray(dimensionArb, { maxLength: 4 }),
        fc.nat({ max: 5 }),
        (items, dimensions, minimum) => {
          const counts = dimensionCounts(items, dimensions);
          const sum = Object.values(counts).reduce((a, b) => a + b, 0);
          expect(sum).toBe(
            items.filter((i) => dimensions.includes(i.dimension)).length,
          );
          const below = belowMinimum(counts, minimum).map((b) => b.dimension);
          expect(below).toEqual(dimensions.filter((d) => counts[d] < minimum));
        },
      ),
      { numRuns: RUNS, seed: SEED, verbose: true },
    );
  });
});
