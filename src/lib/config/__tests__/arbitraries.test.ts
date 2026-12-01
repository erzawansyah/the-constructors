// Feature: config-structure
/**
 * Guards the property-test generators in `arbitraries.ts`
 * (Requirements 14.5 to 14.8):
 * - the leaf table covers exactly `listLeafPaths(schema)` for each file;
 * - every whole-config generator yields objects the real schema accepts;
 * - generated objects are YAML-serialisable (finite numbers, no -0, no undefined);
 * - the mixed mode actually produces each Null_Value form and set values;
 * - invalid-value generators are rejected by the matching category rule.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { listLeafPaths } from "../access";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import {
  ABSENT,
  LEAF_TABLE,
  NUMERIC_CATEGORIES,
  acceptsNumber,
  arbConfigFor,
  arbOutOfRange,
  arbValidNumber,
  arbWrongType,
  getAtPath,
  leafPathsOf,
} from "./arbitraries";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;
const FILES: readonly ConfigFileId[] = [
  "procedure",
  "model",
  "copy",
  "runtime",
];

function assertSerialisable(value: unknown, path = "$"): void {
  if (value === undefined) throw new Error(`undefined at ${path}`);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error(`non-finite number at ${path}`);
    if (Object.is(value, -0)) throw new Error(`-0 at ${path}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertSerialisable(v, `${path}.${i}`));
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value))
      assertSerialisable(v, `${path}.${k}`);
  }
}

describe("leaf table", () => {
  it.each(FILES)("covers exactly the schema leaf paths of %s", (file) => {
    expect(leafPathsOf(file)).toEqual(listLeafPaths(CONFIG_FILES[file].schema));
  });
});

describe("whole-config generators", () => {
  it.each(FILES)(
    "%s: 100 samples pass the real schema and are serialisable",
    (file) => {
      const schema = CONFIG_FILES[file].schema;
      fc.assert(
        fc.property(arbConfigFor(file), (config) => {
          assertSerialisable(config);
          const result = schema.safeParse(config);
          if (!result.success) {
            throw new Error(JSON.stringify(result.error.issues));
          }
        }),
        { numRuns: NUM_RUNS, seed: SEED },
      );
    },
  );

  it.each(FILES)("%s: nulls 'none' sets every nullable leaf", (file) => {
    const schema = CONFIG_FILES[file].schema;
    fc.assert(
      fc.property(arbConfigFor(file, { nulls: "none" }), (config) => {
        expect(schema.safeParse(config).success).toBe(true);
        for (const spec of LEAF_TABLE[file]) {
          const v = getAtPath(config, spec.path);
          expect(v === ABSENT || v === null || v === "").toBe(false);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  it("mixed mode produces null, absent, empty string and set leaves", () => {
    const seen = { null: false, absent: false, empty: false, set: false };
    const samples = fc.sample(arbConfigFor("procedure"), {
      numRuns: NUM_RUNS,
      seed: SEED,
    });
    const nullable = LEAF_TABLE.procedure.filter((s) => s.nullable);
    for (const config of samples) {
      for (const spec of nullable) {
        const v = getAtPath(config, spec.path);
        if (v === ABSENT) seen.absent = true;
        else if (v === null) seen.null = true;
        else if (v === "") seen.empty = true;
        else seen.set = true;
      }
    }
    expect(seen).toEqual({ null: true, absent: true, empty: true, set: true });
  });
});

describe("value generators match the category rules", () => {
  it.each(NUMERIC_CATEGORIES)(
    "%s: valid numbers accepted, out-of-range rejected",
    (category) => {
      fc.assert(
        fc.property(arbValidNumber(category), (n) =>
          acceptsNumber(category, n),
        ),
        { numRuns: NUM_RUNS, seed: SEED },
      );
      const invalid = arbOutOfRange(category);
      if (invalid === undefined) {
        expect(category).toBe("unboundedNumber");
        return;
      }
      fc.assert(
        fc.property(
          invalid,
          (n) => Number.isFinite(n) && !acceptsNumber(category, n),
        ),
        { numRuns: NUM_RUNS, seed: SEED },
      );
    },
  );

  it("wrong-type values are non-null and differ from the base type", () => {
    for (const file of FILES) {
      for (const spec of LEAF_TABLE[file]) {
        for (const v of fc.sample(arbWrongType(spec), {
          numRuns: 20,
          seed: SEED,
        })) {
          expect(v === null || v === "" || v === undefined).toBe(false);
          if (spec.baseType === "number") expect(typeof v).not.toBe("number");
          if (spec.baseType === "string") expect(typeof v).not.toBe("string");
          if (
            spec.baseType === "stringArray" ||
            spec.baseType === "objectArray"
          ) {
            expect(Array.isArray(v)).toBe(false);
          }
        }
      }
    }
  });
});
