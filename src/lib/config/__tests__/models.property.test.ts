// Feature: config-structure
/**
 * Property tests for the `model-config.yaml` accessors (design "Correctness
 * Properties", Properties 11 to 13; one `describe` per property inside the
 * outer `describe`, so later properties are added to this file).
 *
 * `getJudgesFrom` is pure, so every judge list is generated in memory.
 * `getPromptVersion` reads from disk, so Property 13 writes a small pool of
 * generated model configs into temp dirs (removed after the test). No test
 * reads or writes the committed `app-config/` files.
 *
 * Vendor and model strings are generated or obviously fake (TEST ONLY); no
 * real vendor or model name appears here.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import {
  getJudgesFrom,
  getPromptVersion,
  PROMPT_STAGES,
  type Judge,
} from "../models";
import type { RawJudge } from "../schemas/model";
import {
  ABSENT,
  arbModelConfig,
  arbNonEmptyString,
  arbNullValue,
  arbValidNumber,
} from "./arbitraries";
import { useTempDirs } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200;
/** In-memory source path used in messages; never read. */
const FAKE_SOURCE = path.join("virtual", "model-config.yaml");

const JUDGE_FIELDS = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;
type JudgeField = (typeof JUDGE_FIELDS)[number];

/** Obviously fake vendor names (TEST ONLY). */
const FAKE_VENDORS = [
  "TEST ONLY vendor a",
  "TEST ONLY vendor b",
  " test only VENDOR a ", // same vendor as the first after trim + lower case
] as const;

/** A slot value: a valid value or one of the three Null_Value forms. */
function arbSlot<T>(valid: fc.Arbitrary<T>): fc.Arbitrary<unknown> {
  return fc.oneof(
    { weight: 1, arbitrary: arbNullValue },
    { weight: 2, arbitrary: valid },
  );
}

/**
 * Vendor values. In "single" mode every set vendor is the same fake vendor
 * (modulo case and spaces), so the list has fewer than two distinct vendors
 * and only the null check can explain the error.
 */
function arbVendor(single: boolean): fc.Arbitrary<string> {
  return single
    ? fc.constantFrom(FAKE_VENDORS[0], FAKE_VENDORS[2])
    : fc.oneof(fc.constantFrom(...FAKE_VENDORS), arbNonEmptyString);
}

interface RawSlots {
  id: string;
  vendor: unknown;
  model: unknown;
  temperature: unknown;
  max_tokens: unknown;
  timeout_seconds: unknown;
}

/** Builds a raw judge; ABSENT omits the key. */
function toJudge(slots: RawSlots): Record<string, unknown> {
  const out: Record<string, unknown> = { id: slots.id };
  for (const field of JUDGE_FIELDS) {
    if (slots[field] !== ABSENT) out[field] = slots[field];
  }
  return out;
}

/**
 * Judge lists of length 1 to 6 with unique ids and at least one Null_Value
 * among the five judge fields (one is forced at a chosen spot; the
 * other slots are independently null, "", absent or valid).
 */
const arbJudgesWithNull = fc
  .boolean()
  .chain((single) =>
    fc.tuple(
      fc.constant(single),
      fc.uniqueArray(
        fc.record({
          id: arbNonEmptyString.map((s) => `TEST ONLY judge ${s}`),
          vendor: arbSlot(arbVendor(single)),
          model: arbSlot(arbNonEmptyString.map((s) => `TEST ONLY model ${s}`)),
          temperature: arbSlot(arbValidNumber("nonNegativeNumber")),
          max_tokens: arbSlot(arbValidNumber("positiveInt")),
          timeout_seconds: arbSlot(arbValidNumber("positiveNumber")),
        }),
        { minLength: 1, maxLength: 6, selector: (j) => j.id },
      ),
    ),
  )
  .chain(([single, slots]) =>
    fc
      .tuple(
        fc.nat({ max: slots.length - 1 }),
        fc.constantFrom<JudgeField>(...JUDGE_FIELDS),
        arbNullValue,
      )
      .map(([index, field, nullValue]) => {
        const forced = slots.map((s) => ({ ...s }));
        const target = forced[index] as RawSlots;
        target[field] = nullValue;
        return { single, judges: forced.map(toJudge) };
      }),
  );

/** Independent oracle: first Null_Value in list order, then field order. */
function firstNullKey(judges: readonly Record<string, unknown>[]): string {
  for (let i = 0; i < judges.length; i++) {
    const judge = judges[i] as Record<string, unknown>;
    for (const field of JUDGE_FIELDS) {
      const present = Object.prototype.hasOwnProperty.call(judge, field);
      const v = judge[field];
      if (!present || v === null || v === "") {
        return `stages.content_panel.judges.${i}.${field}`;
      }
    }
  }
  throw new Error("generator produced a judge list without a Null_Value");
}

/** Distinct vendors among judges whose vendor is set (trimmed, lower case). */
function distinctSetVendors(
  judges: readonly Record<string, unknown>[],
): number {
  const set = new Set<string>();
  for (const j of judges) {
    const v = j["vendor"];
    if (typeof v === "string" && v !== "") set.add(v.trim().toLowerCase());
  }
  return set.size;
}

/** Base names for Property 12 (TEST ONLY); distinct after trim + lower case. */
const FAKE_VENDOR_POOL = [
  "test only vendor alpha",
  "test only vendor beta",
  "test only vendor gamma",
] as const;

/** Surrounding whitespace that `trim()` removes. */
const arbPadding = fc.constantFrom("", " ", "  ", "\t", " \t ");

/** Applies a random upper/lower case to each character. */
function arbRandomCase(base: string): fc.Arbitrary<string> {
  return fc
    .array(fc.boolean(), { minLength: base.length, maxLength: base.length })
    .map((flags) =>
      Array.from(base)
        .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
        .join(""),
    );
}

/**
 * Fully set judge lists of length 1 to 6 with unique ids. Vendors are drawn
 * from a sub-pool of 1 to 3 fake vendor names, with random case and padding,
 * so lists with one and with several distinct vendors both occur often.
 */
const arbFullySetJudges: fc.Arbitrary<Judge[]> = fc
  .subarray([...FAKE_VENDOR_POOL], { minLength: 1 })
  .chain((pool) =>
    fc.uniqueArray(
      fc.record({
        id: arbNonEmptyString.map((s) => `TEST ONLY judge ${s}`),
        vendor: fc
          .tuple(arbPadding, fc.constantFrom(...pool), arbPadding)
          .chain(([pre, name, post]) =>
            arbRandomCase(name).map((cased) => `${pre}${cased}${post}`),
          ),
        model: arbNonEmptyString.map((s) => `TEST ONLY model ${s}`),
        temperature: arbValidNumber("nonNegativeNumber"),
        max_tokens: arbValidNumber("positiveInt"),
        timeout_seconds: arbValidNumber("positiveNumber"),
      }),
      { minLength: 1, maxLength: 6, selector: (j) => j.id },
    ),
  );

/** Number of generated model configs written to temp dirs for Property 13. */
const PROMPT_POOL_SIZE = 4;

const KNOWN_STAGES: ReadonlySet<string> = new Set(PROMPT_STAGES);

/** Near misses of known stage names: case, whitespace, prefixes, suffixes, truncation. */
const arbNearMissStage: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...PROMPT_STAGES),
    fc.constantFrom(
      (s: string) => s.toUpperCase(),
      (s: string) => s.charAt(0).toUpperCase() + s.slice(1),
      (s: string) => ` ${s}`,
      (s: string) => `${s} `,
      (s: string) => `\t${s}\n`,
      (s: string) => `${s}_v2`,
      (s: string) => `x${s}`,
      (s: string) => s.slice(0, -1),
      (s: string) => `prompt_versions.${s}`,
      (s: string) => `${s}.version`,
      (s: string) => s.replaceAll("_", "-"),
    ),
  )
  .map(([stage, mutate]) => mutate(stage));

/** Valid stages, near misses, prototype names and arbitrary strings. */
const arbStageName: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...PROMPT_STAGES) },
  { weight: 2, arbitrary: arbNearMissStage },
  {
    weight: 1,
    // "content_panel" is a model-config stage but not a prompt stage.
    arbitrary: fc.constantFrom(
      "content_panel",
      "toString",
      "__proto__",
      "constructor",
      "hasOwnProperty",
      "valueOf",
      "",
    ),
  },
  { weight: 1, arbitrary: fc.string({ maxLength: 30 }) },
);

describe("models.ts properties", () => {
  // Feature: config-structure, Property 11: Judges with null field name first null
  describe("Property 11: Judges with a null field name the first null field", () => {
    /** **Validates: Requirements 6.11** */
    it("throws ConfigError unset naming the first null judge field", () => {
      let fewVendorRuns = 0;
      fc.assert(
        fc.property(arbJudgesWithNull, ({ judges }) => {
          const expectedKey = firstNullKey(judges);
          if (distinctSetVendors(judges) < 2) fewVendorRuns++;

          let caught: unknown;
          try {
            // "" is not in the parsed type but is a Null_Value (Requirement 10.7).
            getJudgesFrom(judges as unknown as RawJudge[], FAKE_SOURCE);
          } catch (e) {
            caught = e;
          }
          expect(caught).toBeInstanceOf(ConfigError);
          const err = caught as ConfigError;
          expect(err.reason).toBe("unset");
          expect(err.key).toBe(expectedKey);
          expect(err.message).toContain(expectedKey);
          expect(err.message).toContain("Owner decision required");
        }),
        { numRuns: NUM_RUNS, seed: SEED },
      );
      // The null check must win over the vendor-count check in these runs.
      expect(fewVendorRuns).toBeGreaterThan(0);
    });
  });

  // Feature: config-structure, Property 12: Judges need at least two distinct vendors
  describe("Property 12: Judges need at least two distinct vendors", () => {
    /** **Validates: Requirements 6.12** */
    it("succeeds exactly when there are two or more distinct vendors", () => {
      let successRuns = 0;
      let failureRuns = 0;
      fc.assert(
        fc.property(arbFullySetJudges, (judges) => {
          const input = judges.map((j) => ({ ...j }));
          const distinct = new Set(
            input.map((j) => j.vendor.trim().toLowerCase()),
          ).size;

          if (distinct >= 2) {
            successRuns++;
            const result = getJudgesFrom(input, FAKE_SOURCE);
            // Same length, order and values; vendors are not normalised.
            expect(result).toEqual(judges);
          } else {
            failureRuns++;
            let caught: unknown;
            try {
              getJudgesFrom(input, FAKE_SOURCE);
            } catch (e) {
              caught = e;
            }
            expect(caught).toBeInstanceOf(ConfigError);
            const err = caught as ConfigError;
            expect(err.reason).toBe("contract");
            expect(err.key).toBe("stages.content_panel.judges");
            expect(err.message).toContain("FR-PANEL-3");
          }
        }),
        { numRuns: NUM_RUNS, seed: SEED },
      );
      // Both branches must be exercised.
      expect(successRuns).toBeGreaterThan(0);
      expect(failureRuns).toBeGreaterThan(0);
    });
  });

  // Feature: config-structure, Property 13: Prompt versions resolve only for known stages
  describe("Property 13: Prompt versions resolve only for known stages", () => {
    // Removes every temp dir and clears the loader cache after each test.
    const temp = useTempDirs();

    /** **Validates: Requirements 13.4** */
    it("returns the configured version for known stages and throws unknown_key otherwise", () => {
      // A small pool of generated model configs (TEST ONLY), written once, so
      // the property does not write a file per run.
      const configs = fc.sample(arbModelConfig(), {
        numRuns: PROMPT_POOL_SIZE,
        seed: SEED,
      });
      const pool = configs.map((config) => ({
        configDir: temp.writeConfigDir({ model: config }),
        versions: config["prompt_versions"] as Record<string, unknown>,
      }));

      let knownRuns = 0;
      let unknownRuns = 0;
      fc.assert(
        fc.property(
          fc.nat({ max: pool.length - 1 }),
          arbStageName,
          (index, stage) => {
            const entry = pool[index] as (typeof pool)[number];
            const options = { configDir: entry.configDir };

            if (KNOWN_STAGES.has(stage)) {
              knownRuns++;
              const expected = entry.versions[stage];
              expect(typeof expected).toBe("string");
              expect(getPromptVersion(stage, options)).toBe(expected);
              return;
            }

            unknownRuns++;
            const expectedKey = `prompt_versions.${stage}`;
            let caught: unknown;
            try {
              getPromptVersion(stage, options);
            } catch (e) {
              caught = e;
            }
            expect(caught).toBeInstanceOf(ConfigError);
            const err = caught as ConfigError;
            expect(err.reason).toBe("unknown_key");
            expect(err.key).toBe(expectedKey);
            expect(err.message).toContain(expectedKey);
          },
        ),
        { numRuns: NUM_RUNS, seed: SEED },
      );
      // Both branches must be exercised.
      expect(knownRuns).toBeGreaterThan(0);
      expect(unknownRuns).toBeGreaterThan(0);
    });
  });
});
