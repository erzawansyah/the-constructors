// Feature: config-structure
/**
 * Property tests for key-path access (design "Correctness Properties",
 * Properties 1 to 3; one `describe` per property).
 *
 * Every config is generated in memory by `arbitraries.ts`, or written as
 * fixture YAML into a temp directory under `os.tmpdir()`. No test reads or
 * writes the committed `app-config/` files, so the null-handling checks keep
 * working after the owner replaces committed `null` values.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  isNullValue,
  isSetValue,
  listLeafPaths,
  resolveKey,
  schemaHasPath,
} from "../access";
import { ConfigError } from "../errors";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { getByPath, isSet } from "../get";
import { clearConfigCache } from "../loader";
import { parseConfigText } from "../parse";
import {
  ABSENT,
  LEAF_TABLE,
  arbConfigFor,
  arbNullValue,
  getAtPath,
  setAtPath,
  type LeafSpec,
} from "./arbitraries";
import { configFilePath, removeDir, writeConfigDir } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;
const FILES: readonly ConfigFileId[] = [
  "procedure",
  "model",
  "copy",
  "runtime",
];

/** In-memory source path used in messages; never read. */
const FAKE_SOURCE = path.join("virtual", "config.yaml");

/** True for the generated Null_Value forms: `null`, `""` and absent. */
function isGeneratedNull(v: unknown): boolean {
  return v === ABSENT || v === null || v === "";
}

/**
 * A file id with a valid raw config in which at least one nullable leaf
 * holds a Null_Value (one leaf is forced to `null`, `""` or absent; the
 * others are independently null or set).
 */
const arbConfigWithNullLeaf = fc.constantFrom(...FILES).chain((file) =>
  fc
    .tuple(
      arbConfigFor(file),
      fc.constantFrom(...LEAF_TABLE[file].filter((s) => s.nullable)),
      arbNullValue,
    )
    .map(([config, spec, nullValue]) => ({
      file,
      config: setAtPath(config, spec.path, nullValue),
    })),
);

/** Leaf paths of `file` whose value in `raw` is a Null_Value. */
function nullLeafPaths(
  file: ConfigFileId,
  raw: Record<string, unknown>,
): string[] {
  return LEAF_TABLE[file]
    .filter((s) => s.nullable && isGeneratedNull(getAtPath(raw, s.path)))
    .map((s) => s.path);
}

/** Calls `read` and returns the ConfigError it throws; fails if it returns. */
function catchConfigError(read: () => unknown): ConfigError {
  try {
    const value = read();
    throw new Error(`expected ConfigError, got value ${JSON.stringify(value)}`);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    return e;
  }
}

function expectUnset(err: ConfigError, keyPath: string, file: string): void {
  expect(err.reason).toBe("unset");
  expect(err.key).toBe(keyPath);
  expect(err.file).toBe(file);
  expect(err.message).toContain(keyPath);
  expect(err.message).toContain("Owner decision required");
  expect(err.message).toBe(
    `Configuration value '${keyPath}' in ${file} has not been set. Owner decision required.`,
  );
}

describe("Property 1: Unset keys fail with the key path", () => {
  // Feature: config-structure, Property 1: Unset keys fail with the key path
  // Validates: Requirements 10.1, 10.4, 10.7, 14.2, 14.5
  it("resolveKey throws ConfigError 'unset' naming every null leaf (in memory)", () => {
    fc.assert(
      fc.property(arbConfigWithNullLeaf, ({ file, config }) => {
        const schema = CONFIG_FILES[file].schema;
        const paths = nullLeafPaths(file, config);
        expect(paths.length).toBeGreaterThan(0);
        // Validated data ("" normalised to null) and the raw object (with ""
        // still present) must both report the leaf as unset.
        const parsed = parseConfigText(
          file,
          YAML.stringify(config),
          FAKE_SOURCE,
        );
        for (const data of [parsed, config]) {
          for (const keyPath of paths) {
            const err = catchConfigError(() =>
              resolveKey(schema, data, keyPath, FAKE_SOURCE),
            );
            expectUnset(err, keyPath, FAKE_SOURCE);
          }
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Feature: config-structure, Property 1: Unset keys fail with the key path
  // Validates: Requirements 10.1, 10.4, 10.7, 14.2, 14.5
  it("getByPath throws ConfigError 'unset' for every null leaf of fixture YAML in a temp dir", () => {
    fc.assert(
      fc.property(arbConfigWithNullLeaf, ({ file, config }) => {
        // Each run gets a fresh directory, and the cache is cleared so no run
        // sees data loaded by an earlier one.
        clearConfigCache();
        const dir = writeConfigDir({ [file]: config });
        try {
          const sourcePath = path.resolve(configFilePath(dir, file));
          for (const keyPath of nullLeafPaths(file, config)) {
            const err = catchConfigError(() =>
              getByPath(file, keyPath, { configDir: dir }),
            );
            expectUnset(err, keyPath, sourcePath);
          }
        } finally {
          clearConfigCache();
          removeDir(dir);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 2
// ---------------------------------------------------------------------------

/** Numeric categories whose rule accepts `0`. */
const ZERO_CATEGORIES: ReadonlySet<string> = new Set([
  "unitInterval",
  "unboundedNumber",
  "seed",
  "correlation",
  "nonNegativeNumber",
]);

/** List categories whose rule accepts `[]`. */
const EMPTY_LIST_CATEGORIES: ReadonlySet<string> = new Set([
  "nameList",
  "flagList",
  "placeholderList",
]);

/** Free-string categories that accept `"false"` and `"0"` (no field is boolean). */
const FREE_STRING_CATEGORIES: ReadonlySet<string> = new Set([
  "methodName",
  "openText",
  "text",
]);

/** Edge values (Requirement 10.7) the schema accepts for `spec`; empty when none apply. */
function edgeValuesFor(spec: LeafSpec): unknown[] {
  if (ZERO_CATEGORIES.has(spec.category)) return [0];
  if (EMPTY_LIST_CATEGORIES.has(spec.category)) return [[]];
  if (FREE_STRING_CATEGORIES.has(spec.category)) return ["false", "0"];
  return [];
}

/**
 * A file id with a valid raw config where one leaf is forced to an edge
 * value (`0`, `[]`, `"false"` or `"0"`) that must count as set. Other leaves
 * are independently null or set, so each run mixes set and unset leaves.
 * Setting one flag list to `[]` keeps the two lists disjoint.
 */
// Only files with at least one edge-value leaf take part; the runtime file has
// positive-only leaves (no 0, [] or free-string leaf), so it is skipped here.
const FILES_WITH_EDGE_LEAVES = FILES.filter((file) =>
  LEAF_TABLE[file].some((s) => edgeValuesFor(s).length > 0),
);

const arbConfigWithEdgeLeaf = fc
  .constantFrom(...FILES_WITH_EDGE_LEAVES)
  .chain((file) => {
    const edgeLeaves = LEAF_TABLE[file].filter(
      (s) => edgeValuesFor(s).length > 0,
    );
    return fc
      .tuple(
        arbConfigFor(file),
        fc
          .constantFrom(...edgeLeaves)
          .chain((spec) =>
            fc
              .constantFrom(...edgeValuesFor(spec))
              .map((value) => ({ spec, value })),
          ),
      )
      .map(([config, { spec, value }]) => ({
        file,
        // band_cut_low < band_cut_high is a cross-field rule (FR-SIM-30): clear
        // the partner so the edge value alone is under test.
        config: setAtPath(
          spec.path.startsWith("simulation.band_cut_")
            ? setAtPath(
                config,
                spec.path.endsWith("_low")
                  ? "simulation.band_cut_high"
                  : "simulation.band_cut_low",
                null,
              )
            : config,
          spec.path,
          value,
        ),
        edgePath: spec.path,
        edgeValue: value,
      }));
  });

/**
 * Checks every leaf of one config against Property 2, given the validated
 * data and an `isSet`-style predicate for the leaf.
 */
function checkSetLeaves(
  file: ConfigFileId,
  raw: Record<string, unknown>,
  parsed: unknown,
  leafIsSet: (keyPath: string) => boolean,
): void {
  const schema = CONFIG_FILES[file].schema;
  for (const spec of LEAF_TABLE[file]) {
    const rawValue = getAtPath(raw, spec.path);
    const expectedSet = !isGeneratedNull(rawValue);
    expect(leafIsSet(spec.path)).toBe(expectedSet);
    if (!expectedSet) continue;
    const validated = getAtPath(parsed, spec.path);
    expect(validated).not.toBe(ABSENT);
    const value = resolveKey(schema, parsed, spec.path, FAKE_SOURCE);
    expect(value).toStrictEqual(validated);
    // Outside judge lists (whose inner "" becomes null), the validated value
    // is the raw value itself: nothing is coerced or defaulted.
    if (spec.category !== "judgeList") expect(value).toStrictEqual(rawValue);
  }
}

describe("Property 2: Set values returned unchanged, isSet agrees", () => {
  // Feature: config-structure, Property 2: Set values returned unchanged, isSet agrees
  // Validates: Requirements 10.3, 10.6, 10.7
  it("isSetValue/isNullValue agree and resolveKey returns set values unchanged (in memory)", () => {
    fc.assert(
      fc.property(
        arbConfigWithEdgeLeaf,
        ({ file, config, edgePath, edgeValue }) => {
          const parsed = parseConfigText(
            file,
            YAML.stringify(config),
            FAKE_SOURCE,
          );
          checkSetLeaves(file, config, parsed, (keyPath) => {
            const v = getAtPath(parsed, keyPath);
            const value = v === ABSENT ? undefined : v;
            expect(isNullValue(value)).toBe(!isSetValue(value));
            return isSetValue(value);
          });
          // The forced edge value is set and comes back unchanged.
          expect(
            resolveKey(
              CONFIG_FILES[file].schema,
              parsed,
              edgePath,
              FAKE_SOURCE,
            ),
          ).toStrictEqual(edgeValue);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Feature: config-structure, Property 2: Set values returned unchanged, isSet agrees
  // Validates: Requirements 10.3, 10.6, 10.7
  it("isSet(file, path, { configDir }) agrees and getByPath returns set values unchanged (temp dir)", () => {
    fc.assert(
      fc.property(
        arbConfigWithEdgeLeaf,
        ({ file, config, edgePath, edgeValue }) => {
          clearConfigCache();
          const dir = writeConfigDir({ [file]: config });
          try {
            const options = { configDir: dir };
            const parsed = parseConfigText(
              file,
              YAML.stringify(config),
              FAKE_SOURCE,
            );
            checkSetLeaves(file, config, parsed, (keyPath) => {
              const set = isSet(file, keyPath, options);
              if (set) {
                expect(getByPath(file, keyPath, options)).toStrictEqual(
                  getAtPath(parsed, keyPath),
                );
              }
              return set;
            });
            expect(isSet(file, edgePath, options)).toBe(true);
            expect(getByPath(file, edgePath, options)).toStrictEqual(edgeValue);
          } finally {
            clearConfigCache();
            removeDir(dir);
          }
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 3
// ---------------------------------------------------------------------------

/**
 * Segment names mixed into generated paths: prototype-like names (which must
 * never be treated as sections or leaves), array indices (elements are not
 * addressable, D8), empty and whitespace segments, and random strings.
 */
const PROTOTYPE_NAMES = [
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "__defineGetter__",
] as const;

const arbSegment: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...PROTOTYPE_NAMES) },
  { weight: 2, arbitrary: fc.constantFrom("0", "1", "-1", "length") },
  { weight: 1, arbitrary: fc.constantFrom("", " ", "shape", "_zod") },
  { weight: 3, arbitrary: fc.string({ maxLength: 12 }) },
);

/** Every strict dotted prefix of the leaf paths: the section paths of a file. */
function sectionPathsOf(leaves: readonly string[]): string[] {
  const out = new Set<string>();
  for (const leaf of leaves) {
    const segments = leaf.split(".");
    for (let i = 1; i < segments.length; i++) {
      out.add(segments.slice(0, i).join("."));
    }
  }
  return [...out];
}

/**
 * A file id and a dotted string that is not a leaf path of the file's schema.
 * Kinds: a section path, a leaf path continued past the leaf (including
 * array-index paths), a section path followed by an unknown name, a path
 * built from random and prototype-like segments, and a raw random string.
 * All candidates are filtered against `listLeafPaths`.
 */
const arbUnknownPath = fc.constantFrom(...FILES).chain((file) => {
  const leaves = listLeafPaths(CONFIG_FILES[file].schema);
  const leafSet = new Set(leaves);
  const sections = sectionPathsOf(leaves);
  const prefixes = ["", ...sections];
  const join = (prefix: string, rest: string): string =>
    prefix === "" ? rest : `${prefix}.${rest}`;
  const pathArb = fc.oneof(
    fc.constantFrom(...sections),
    fc
      .tuple(
        fc.constantFrom(...leaves),
        fc.array(arbSegment, { minLength: 1, maxLength: 3 }),
      )
      .map(([leaf, rest]) => [leaf, ...rest].join(".")),
    fc
      .tuple(
        fc.constantFrom(...prefixes),
        fc.array(arbSegment, { minLength: 1, maxLength: 3 }),
      )
      .map(([prefix, rest]) => join(prefix, rest.join("."))),
    fc.string({ maxLength: 40 }),
  );
  return fc
    .tuple(
      pathArb.filter((p) => !leafSet.has(p)),
      arbConfigFor(file),
    )
    .map(([keyPath, config]) => ({ file, keyPath, config }));
});

function expectUnknownKey(
  err: ConfigError,
  keyPath: string,
  file: string,
): void {
  expect(err.reason).toBe("unknown_key");
  expect(err.key).toBe(keyPath);
  expect(err.file).toBe(file);
  expect(err.message).toContain(keyPath);
  expect(err.message).toBe(
    `Configuration key '${keyPath}' does not exist in ${file}.`,
  );
}

describe("Property 3: Unknown key paths fail with key path", () => {
  // Feature: config-structure, Property 3: Unknown key paths fail with key path
  // Validates: Requirements 10.2, 14.3
  it("resolveKey and schemaHasPath reject every non-leaf path with 'unknown_key' (in memory)", () => {
    fc.assert(
      fc.property(arbUnknownPath, ({ file, keyPath, config }) => {
        const schema = CONFIG_FILES[file].schema;
        expect(schemaHasPath(schema, keyPath)).toBe(false);
        const parsed = parseConfigText(
          file,
          YAML.stringify(config),
          FAKE_SOURCE,
        );
        // Both validated data and raw data: the schema decides, not the data.
        for (const data of [parsed, config]) {
          const err = catchConfigError(() =>
            resolveKey(schema, data, keyPath, FAKE_SOURCE),
          );
          expectUnknownKey(err, keyPath, FAKE_SOURCE);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Feature: config-structure, Property 3: Unknown key paths fail with key path
  // Validates: Requirements 10.2, 10.6, 14.3
  it("isSet returns false without throwing and getByPath throws 'unknown_key' (temp dir)", () => {
    fc.assert(
      fc.property(arbUnknownPath, ({ file, keyPath, config }) => {
        clearConfigCache();
        const dir = writeConfigDir({ [file]: config });
        try {
          const options = { configDir: dir };
          const sourcePath = path.resolve(configFilePath(dir, file));
          expect(isSet(file, keyPath, options)).toBe(false);
          const err = catchConfigError(() => getByPath(file, keyPath, options));
          expectUnknownKey(err, keyPath, sourcePath);
        } finally {
          clearConfigCache();
          removeDir(dir);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});
