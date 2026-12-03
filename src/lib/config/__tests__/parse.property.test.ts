// Feature: config-structure
/**
 * Property tests for `parseConfigText` (design "Correctness Properties",
 * Properties 4 to 7). Each property lives in its own `describe` block so
 * later tasks can add Properties 5, 6 and 7 to this file.
 *
 * Pure and in memory: configs come from `arbitraries.ts`, are serialised with
 * `YAML.stringify` and parsed back from the string. No file is read or
 * written, and the committed `app-config/` files are never touched.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 *
 * APIs verified against the installed packages: `YAML.stringify(value)`
 * (yaml 2.x, `node_modules/yaml/dist/public-api.d.ts`) omits map entries whose
 * value is `undefined` and quotes strings that would otherwise resolve to
 * another type; `fc.assert`, `fc.property`, `fc.constantFrom` (fast-check
 * 4.11.0); `schema.parse` (zod 4).
 */
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { z } from "zod";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { parseConfigText } from "../parse";
import { ConfigError } from "../errors";
import {
  ABSENT,
  LEAF_TABLE,
  NUMERIC_CATEGORIES,
  arbConfigFor,
  arbOutOfRange,
  arbValidNumber,
  arbWrongType,
  getAtPath,
  isNumericCategory,
  setAtPath,
  type BaseType,
  type LeafSpec,
  type NumericCategory,
} from "./arbitraries";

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

describe("Property 4: YAML round trip", () => {
  // Feature: config-structure, Property 4: YAML round trip
  // Validates: Requirements 8.2, 8.5, 14.8
  it.each(FILES)(
    "parse(stringify(x)) equals the schema-parsed x and is a fixed point (%s)",
    (file) => {
      const schema = CONFIG_FILES[file].schema;
      fc.assert(
        fc.property(arbConfigFor(file), (x) => {
          const once = parseConfigText(file, YAML.stringify(x), FAKE_SOURCE);

          // Same result as validating the object directly: the YAML layer
          // neither adds, drops nor retypes anything.
          expect(once).toStrictEqual(schema.parse(x));

          // Parsing the serialised result again changes nothing.
          const twice = parseConfigText(
            file,
            YAML.stringify(once),
            FAKE_SOURCE,
          );
          expect(twice).toStrictEqual(once);

          // Null_Value normalisation per leaf: "" becomes null, null stays
          // null, absent stays absent (Requirement 10.7, design D5).
          for (const spec of LEAF_TABLE[file]) {
            const raw = getAtPath(x, spec.path);
            const parsed = getAtPath(once, spec.path);
            if (raw === ABSENT) expect(parsed).toBe(ABSENT);
            else if (raw === "" || raw === null) expect(parsed).toBeNull();
          }
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    },
  );
});

/** zod's `expected` name for each leaf base type, as it appears in the message. */
const EXPECTED_TYPE: Record<BaseType, string> = {
  number: "number",
  string: "string",
  boolean: "boolean",
  stringArray: "array",
  objectArray: "array",
};

/** Throws unless `fn` throws a ConfigError; returns it. */
function catchConfigError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error("expected parseConfigText to throw a ConfigError");
}

describe("Property 5: Wrong types rejected with key and expected type", () => {
  // Feature: config-structure, Property 5: Wrong types rejected with key and expected type
  // Validates: Requirements 8.3, 14.4
  //
  // The whole leaf is replaced (never a list element), so the reported key is
  // the leaf path itself. arbWrongType yields no null and no "", so the
  // replacement is never a Null_Value.
  it.each(FILES)(
    "a wrong-typed leaf fails with its key and expected type (%s)",
    (file) => {
      fc.assert(
        fc.property(
          arbConfigFor(file),
          fc
            .constantFrom<LeafSpec>(...LEAF_TABLE[file])
            .chain((spec) =>
              arbWrongType(spec).map((wrong) => ({ spec, wrong })),
            ),
          (config, { spec, wrong }) => {
            const mutated = setAtPath(config, spec.path, wrong);
            const error = catchConfigError(() =>
              parseConfigText(file, YAML.stringify(mutated), FAKE_SOURCE),
            );

            expect(error.key).toBe(spec.path);
            expect(error.file).toBe(FAKE_SOURCE);

            if (spec.category === "enumOf") {
              // zod 4 reports a non-member of z.enum as invalid_value; the
              // message names the allowed literals (design Property 5).
              const allowed = (spec.enumValues ?? []).join(", ");
              expect(error.reason).toBe("invalid_value");
              expect(error.message).toBe(
                `Configuration value '${spec.path}' in ${FAKE_SOURCE} is invalid: must be one of: ${allowed}.`,
              );
            } else {
              expect(error.reason).toBe("invalid_type");
              expect(error.message).toBe(
                `Configuration value '${spec.path}' in ${FAKE_SOURCE} is invalid: expected ${EXPECTED_TYPE[spec.baseType]}.`,
              );
            }
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    },
  );
});

// ---------------------------------------------------------------------------
// Property 6 helpers: sections derived from the zod schemas
// ---------------------------------------------------------------------------

/**
 * An object node of a config file where a key can be injected.
 * - `object`: a section at `path` ("" is the document root).
 * - `arrayElement`: each element of the list at `path` is a strict object
 *   (the content panel judges); the injected key path uses the element index.
 */
interface SectionTarget {
  readonly kind: "object" | "arrayElement";
  readonly path: string;
  readonly keys: ReadonlySet<string>;
}

/**
 * Walks the zod schema shape and lists every strict object node: the root,
 * every nested section and every list whose elements are objects. Derived from
 * the schemas, so a new section is covered without editing this test.
 * The config schemas use plain `z.strictObject` and `z.array` nodes for
 * sections and the judge list (`superRefine` keeps the node class in zod 4).
 */
function sectionTargets(schema: z.ZodObject): SectionTarget[] {
  const out: SectionTarget[] = [];
  const walk = (section: z.ZodObject, path: string): void => {
    out.push({
      kind: "object",
      path,
      keys: new Set(Object.keys(section.shape)),
    });
    for (const [key, child] of Object.entries(section.shape)) {
      const childPath = path === "" ? key : `${path}.${key}`;
      if (child instanceof z.ZodObject) walk(child, childPath);
      else if (
        child instanceof z.ZodArray &&
        child.element instanceof z.ZodObject
      ) {
        out.push({
          kind: "arrayElement",
          path: childPath,
          keys: new Set(Object.keys(child.element.shape)),
        });
      }
    }
  };
  walk(schema, "");
  return out;
}

const SECTION_TARGETS: Readonly<
  Record<ConfigFileId, readonly SectionTarget[]>
> = {
  procedure: sectionTargets(CONFIG_FILES.procedure.schema),
  model: sectionTargets(CONFIG_FILES.model.schema),
  copy: sectionTargets(CONFIG_FILES.copy.schema),
  runtime: sectionTargets(CONFIG_FILES.runtime.schema),
};

/**
 * YAML-safe key names matching `[a-z][a-z0-9_]{0,15}`. The first character is
 * a letter, so `__proto__` can never be generated: as an injected key it is
 * unreliable, because JS object semantics (and the YAML-to-JS conversion) treat
 * it as the prototype rather than an own key.
 */
const arbKeyName: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz".split("")),
    fc.string({
      unit: fc.constantFrom(
        ..."abcdefghijklmnopqrstuvwxyz0123456789_".split(""),
      ),
      maxLength: 15,
    }),
  )
  .map(([first, rest]) => first + rest);

/** Any JSON value for the injected key, including null, "", 0, [] and {}. */
const arbInjectedValue: fc.Arbitrary<unknown> = fc.jsonValue({ maxDepth: 2 });

/** Returns a deep copy of `config` with `name: value` added to the node at `nodePath` ("" = root). */
function injectKey(
  config: Record<string, unknown>,
  nodePath: string,
  name: string,
  value: unknown,
): Record<string, unknown> {
  const copy = structuredClone(config);
  let node: unknown = copy;
  if (nodePath !== "") {
    for (const segment of nodePath.split(".")) {
      node = (node as Record<string, unknown> | unknown[])[segment as never];
    }
  }
  if (typeof node !== "object" || node === null || Array.isArray(node)) {
    throw new Error(`test setup: no object at '${nodePath}'`);
  }
  (node as Record<string, unknown>)[name] = value;
  return copy;
}

describe("Property 6: Unknown keys in file rejected", () => {
  // Feature: config-structure, Property 6: Unknown keys in file rejected
  // Validates: Requirements 8.4, 14.4

  it("the derived section list covers the root, nested sections and judge entries", () => {
    const paths = (file: ConfigFileId) =>
      SECTION_TARGETS[file].map((t) => `${t.kind}:${t.path}`);
    expect(paths("procedure")).toContain("object:");
    expect(paths("procedure")).toContain("object:structural_screening");
    expect(paths("model")).toContain("object:stages.interviewer");
    expect(paths("model")).toContain("object:stages.content_panel");
    expect(paths("model")).toContain(
      "arrayElement:stages.content_panel.judges",
    );
    expect(paths("copy")).toContain("object:clinical_warning.business");
  });

  it.each(FILES)(
    "an injected unknown key fails with unknown_key and its dotted path (%s)",
    (file) => {
      fc.assert(
        fc.property(
          arbConfigFor(file).chain((config) =>
            fc.constantFrom(...SECTION_TARGETS[file]).chain((target) => {
              if (target.kind === "object") {
                return fc.constant({ config, target, nodePath: target.path });
              }
              const list = getAtPath(config, target.path);
              const length = Array.isArray(list) ? list.length : 0;
              return fc
                .integer({ min: 0, max: Math.max(0, length - 1) })
                .map((i) => ({
                  config,
                  target,
                  nodePath: `${target.path}.${i}`,
                }));
            }),
          ),
          arbKeyName,
          arbInjectedValue,
          ({ config, target, nodePath }, rawName, value) => {
            // Not an existing key of that section: such a name would be valid.
            fc.pre(!target.keys.has(rawName));
            const mutated = injectKey(config, nodePath, rawName, value);
            const expectedKey =
              nodePath === "" ? rawName : `${nodePath}.${rawName}`;

            const error = catchConfigError(() =>
              parseConfigText(file, YAML.stringify(mutated), FAKE_SOURCE),
            );

            expect(error.reason).toBe("unknown_key");
            expect(error.key).toBe(expectedKey);
            expect(error.file).toBe(FAKE_SOURCE);
            expect(error.message).toContain(expectedKey);
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    },
  );
});

// ---------------------------------------------------------------------------
// Property 7 helpers: numeric targets, oracle, number generator
// ---------------------------------------------------------------------------

/**
 * A numeric field to set. `judgeIndex` marks the temperature of a content
 * panel judge, which sits inside the `stages.content_panel.judges` list leaf;
 * its key path uses the element index (design D9).
 */
interface NumericTarget {
  readonly file: ConfigFileId;
  readonly path: string;
  readonly category: NumericCategory;
  readonly judgeField?: "temperature" | "max_tokens" | "timeout_seconds";
}

const JUDGES_PATH = "stages.content_panel.judges";

/** Every numeric leaf of the three files, plus the judge temperature. */
const NUMERIC_TARGETS: readonly NumericTarget[] = [
  ...FILES.flatMap((file) =>
    LEAF_TABLE[file].flatMap((spec): NumericTarget[] =>
      isNumericCategory(spec.category)
        ? [{ file, path: spec.path, category: spec.category }]
        : [],
    ),
  ),
  {
    file: "model",
    path: `${JUDGES_PATH}.<i>.temperature`,
    category: "nonNegativeNumber",
    judgeField: "temperature",
  },
  {
    file: "model",
    path: `${JUDGES_PATH}.<i>.max_tokens`,
    category: "positiveInt",
    judgeField: "max_tokens",
  },
  {
    file: "model",
    path: `${JUDGES_PATH}.<i>.timeout_seconds`,
    category: "positiveNumber",
    judgeField: "timeout_seconds",
  },
];

/**
 * Independent oracle for the field category rules (Requirements 8.7 to 8.11,
 * design D12, D13). Written from the requirements, not from the schemas.
 */
function oracleAccepts(category: NumericCategory, n: number): boolean {
  switch (category) {
    case "positiveInt":
      return Number.isInteger(n) && n > 0;
    case "positiveNumber":
      return n > 0;
    case "seed":
      return Number.isInteger(n) && n >= 0;
    case "unitInterval":
      return n >= 0 && n <= 1;
    case "correlation":
      return n >= -1 && n <= 1;
    case "nonNegativeNumber":
      return n >= 0;
    case "unboundedNumber":
      return true;
  }
}

/** Rule text in the invalid_value message per category (schemas/fields.ts). */
const RULE_TEXT: Record<Exclude<NumericCategory, "unboundedNumber">, string> = {
  positiveInt: "must be a positive integer",
  positiveNumber: "must be a number greater than 0",
  seed: "must be an integer greater than or equal to 0",
  unitInterval: "must be a number between 0 and 1 (inclusive)",
  correlation: "must be a number between -1 and 1 (inclusive)",
  nonNegativeNumber: "must be a number greater than or equal to 0",
};

const EPS = Number.EPSILON;
/**
 * Boundary values for every rule (TEST ONLY). YAML handling, checked on the
 * installed yaml 2.x: `-0` is written as `-0` and read back as `-0`;
 * `Number.MIN_VALUE` is written as `5e-324` and read back exactly; values one
 * ulp from 1 (`1.0000000000000002`, `0.9999999999999999`) round-trip exactly.
 */
const BOUNDARIES: readonly number[] = [
  0,
  -0,
  1,
  -1,
  0.5,
  -0.5,
  1.5,
  2,
  Number.MIN_VALUE,
  -Number.MIN_VALUE,
  1 + EPS,
  1 - EPS / 2,
  -1 - EPS,
  -1 + EPS / 2,
  Number.MAX_SAFE_INTEGER,
  Number.MAX_VALUE,
  -Number.MAX_VALUE,
];

/** Finite numbers on both sides of the rule for `category`. */
function arbNumberFor(category: NumericCategory): fc.Arbitrary<number> {
  const outside = arbOutOfRange(category);
  return fc.oneof(
    arbValidNumber(category),
    ...(outside ? [outside] : []),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.integer(),
    fc.constantFrom(...BOUNDARIES),
  );
}

/** Returns a copy of `config` with `n` at the target; the error key it should report. */
function insertNumber(
  config: Record<string, unknown>,
  target: NumericTarget,
  judgeIndex: number,
  n: number,
): { mutated: Record<string, unknown>; key: string } {
  if (target.judgeField === undefined) {
    let mutated = setAtPath(config, target.path, n);
    // band_cut_low < band_cut_high is a cross-field rule (FR-SIM-30), not a
    // number rule: clear the partner so only the number rule is exercised.
    if (target.path === "simulation.band_cut_low") {
      mutated = setAtPath(mutated, "simulation.band_cut_high", null);
    } else if (target.path === "simulation.band_cut_high") {
      mutated = setAtPath(mutated, "simulation.band_cut_low", null);
    }
    return { mutated, key: target.path };
  }
  const mutated = structuredClone(config);
  const judges = getAtPath(mutated, JUDGES_PATH);
  if (!Array.isArray(judges) || judges.length === 0) {
    throw new Error("test setup: generated judge list is empty");
  }
  const i = judgeIndex % judges.length;
  (judges[i] as Record<string, unknown>)[target.judgeField] = n;
  return { mutated, key: `${JUDGES_PATH}.${i}.${target.judgeField}` };
}

/** Parses the config with `n` inserted; returns the parsed value at the key or the ConfigError. */
function parseWithNumber(
  config: Record<string, unknown>,
  target: NumericTarget,
  judgeIndex: number,
  n: number,
):
  | { ok: true; key: string; value: unknown }
  | { ok: false; key: string; error: ConfigError } {
  const { mutated, key } = insertNumber(config, target, judgeIndex, n);
  const text = YAML.stringify(mutated);
  try {
    const parsed = parseConfigText(target.file, text, FAKE_SOURCE);
    const value =
      target.judgeField === undefined
        ? getAtPath(parsed, key)
        : (getAtPath(parsed, JUDGES_PATH) as Array<Record<string, unknown>>)[
            Number(key.split(".")[3])
          ]?.[target.judgeField];
    return { ok: true, key, value };
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, key, error };
    throw error;
  }
}

describe("Property 7: Number rules match field category", () => {
  // Feature: config-structure, Property 7: Number rules match field category
  // Validates: Requirements 8.7, 8.8, 8.9, 8.10, 8.11, 14.4

  it("covers every numeric category and the judge temperature", () => {
    const categories = new Set(NUMERIC_TARGETS.map((t) => t.category));
    expect([...categories].sort()).toEqual([...NUMERIC_CATEGORIES].sort());
    const paths = NUMERIC_TARGETS.map((t) => t.path);
    expect(paths).toContain("structural_screening.boot_iterations");
    expect(paths).toContain("stages.interviewer.temperature");
    expect(paths).toContain("stages.reporter.max_tokens");
    expect(paths).toContain("stages.reporter.timeout_seconds");
    expect(paths).toContain("structured_output_attempts");
    expect(paths).toContain("embedding.dimensions");
    expect(paths).toContain(`${JUDGES_PATH}.<i>.temperature`);
    expect(paths).toContain(`${JUDGES_PATH}.<i>.max_tokens`);
    expect(paths).toContain(`${JUDGES_PATH}.<i>.timeout_seconds`);
  });

  it.each([...NUMERIC_CATEGORIES])(
    "accepts n exactly when the %s rule holds; rejection names the field",
    (category) => {
      const targets = NUMERIC_TARGETS.filter((t) => t.category === category);
      fc.assert(
        fc.property(
          fc
            .constantFrom(...targets)
            .chain((target) =>
              fc.tuple(
                fc.constant(target),
                arbConfigFor(target.file),
                fc.nat({ max: 10 }),
                arbNumberFor(category),
              ),
            ),
          ([target, config, judgeIndex, n]) => {
            const result = parseWithNumber(config, target, judgeIndex, n);
            if (oracleAccepts(category, n)) {
              if (!result.ok) throw result.error;
              // The value survives YAML and the schema unchanged (incl. -0).
              expect(Object.is(result.value, n)).toBe(true);
            } else {
              expect(result.ok).toBe(false);
              if (result.ok) return;
              expect(result.error.reason).toBe("invalid_value");
              expect(result.error.key).toBe(result.key);
              expect(result.error.file).toBe(FAKE_SOURCE);
              if (category !== "unboundedNumber") {
                expect(result.error.message).toBe(
                  `Configuration value '${result.key}' in ${FAKE_SOURCE} is invalid: ${RULE_TEXT[category]}.`,
                );
              }
            }
          },
        ),
        { seed: SEED, numRuns: 200 },
      );
    },
  );

  // Named examples from Requirements 8.7 to 8.11 (TEST ONLY values).
  const EXAMPLES: ReadonlyArray<
    readonly [file: ConfigFileId, path: string, n: number, accepted: boolean]
  > = [
    ["procedure", "structural_screening.boot_iterations", 0, false],
    ["procedure", "structural_screening.boot_iterations", 1.5, false],
    ["procedure", "structural_screening.boot_iterations", -3, false],
    ["procedure", "structural_screening.boot_iterations", 1, true],
    ["procedure", "content_panel.max_revision_rounds", 0, false],
    ["procedure", "interview.max_iterations", 2.5, false],
    ["procedure", "item_generation.pool_multiplier", 0, false],
    ["procedure", "item_generation.pool_multiplier", -0.5, false],
    ["procedure", "item_generation.pool_multiplier", 0.25, true],
    ["procedure", "simulation.persona_multiplier", 0, false],
    ["procedure", "simulation.persona_multiplier", 1.5, true],
    ["procedure", "structural_screening.random_seed", -1, false],
    ["procedure", "structural_screening.random_seed", 0.5, false],
    ["procedure", "structural_screening.random_seed", 0, true],
    ["procedure", "simulation.sampling_seed", -1, false],
    ["procedure", "simulation.sampling_seed", 0, true],
    ["procedure", "structural_screening.wto_threshold", 1.01, false],
    ["procedure", "structural_screening.wto_threshold", -0.01, false],
    ["procedure", "structural_screening.wto_threshold", 1, true],
    ["procedure", "structural_screening.stability_threshold", 0, true],
    ["procedure", "content_panel.i_cvi_threshold", 1.01, false],
    ["procedure", "content_panel.s_cvi_ave_threshold", -0.1, false],
    ["procedure", "content_panel.kappa_star_threshold", 2, false],
    [
      "procedure",
      "content_panel.definitional_correspondence_threshold",
      -5,
      true,
    ],
    [
      "procedure",
      "content_panel.definitional_correspondence_threshold",
      100,
      true,
    ],
    ["procedure", "content_panel.distinctiveness_threshold", -5, true],
    ["procedure", "content_panel.distinctiveness_threshold", 100, true],
    ["model", "stages.interviewer.temperature", -0.1, false],
    ["model", "stages.interviewer.temperature", 0, true],
    ["model", "embedding.dimensions", 0, false],
    ["model", "embedding.dimensions", 1.5, false],
    ["model", "stages.reporter.timeout_seconds", 0, false],
  ];

  it.each(EXAMPLES)("%s %s = %d accepted: %s", (file, keyPath, n, accepted) => {
    const target: NumericTarget = {
      file,
      path: keyPath,
      category: (() => {
        const spec = LEAF_TABLE[file].find((s) => s.path === keyPath);
        if (!spec || !isNumericCategory(spec.category)) {
          throw new Error(`test setup: '${keyPath}' is not numeric`);
        }
        return spec.category;
      })(),
    };
    const config = fc.sample(arbConfigFor(file, { nulls: "none" }), {
      seed: SEED,
      numRuns: 1,
    })[0] as Record<string, unknown>;
    const result = parseWithNumber(config, target, 0, n);
    expect(result.ok).toBe(accepted);
    if (!result.ok) {
      expect(result.error.reason).toBe("invalid_value");
      expect(result.error.key).toBe(keyPath);
    }
  });
});
