// Feature: config-structure
/**
 * Property tests for the `/ega` config builder (design "Correctness
 * Properties", Properties 8 to 10; one `describe` per property).
 *
 * `buildEgaConfigFrom` is pure, so every section is generated in memory by
 * `arbitraries.ts`. No test reads or writes the committed `app-config/` files.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EGA_CONTRACT_FIELDS, buildEgaConfigFrom } from "../ega";
import { ConfigError } from "../errors";
import {
  ABSENT,
  arbNonEmptyString,
  arbNullValue,
  arbValidValue,
  leafSpecOf,
} from "./arbitraries";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 100;
/** In-memory source path used in messages; never read. */
const FAKE_SOURCE = path.join("virtual", "psychometric-procedure.yaml");

const CONTRACT_KEYS: ReadonlySet<string> = new Set(EGA_CONTRACT_FIELDS);

/** "mbr" in a random letter case, for example "mBr" (TEST ONLY). */
const arbMbrAnyCase: fc.Arbitrary<string> = fc
  .tuple(fc.boolean(), fc.boolean(), fc.boolean())
  .map((upper) =>
    "mbr"
      .split("")
      .map((ch, i) => (upper[i] ? ch.toUpperCase() : ch))
      .join(""),
  );

/**
 * The eight contract fields, each a valid non-null value of its field
 * category (TEST ONLY); `uva_method` is "mbr" in any letter case.
 */
const arbContractFields: fc.Arbitrary<Record<string, unknown>> = fc.record(
  Object.fromEntries(
    EGA_CONTRACT_FIELDS.map((field) => [
      field,
      field === "uva_method"
        ? arbMbrAnyCase
        : arbValidValue(
            leafSpecOf("procedure", `structural_screening.${field}`),
          ),
    ]),
  ),
);

/** Extra keys outside the contract, with any values (TEST ONLY). */
const arbExtraKeys: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
  fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((k) => !CONTRACT_KEYS.has(k) && k !== "__proto__"),
  fc.anything(),
  { maxKeys: 6 },
);

/**
 * A `structural_screening` section: contract fields plus extra keys, with
 * the extra keys placed before or after the contract fields.
 */
const arbSectionWithExtras = fc
  .tuple(arbContractFields, arbExtraKeys, fc.boolean())
  .map(([contract, extras, extrasFirst]) => ({
    contract,
    extras,
    section: extrasFirst
      ? { ...extras, ...contract }
      : { ...contract, ...extras },
  }));

describe("buildEgaConfigFrom", () => {
  describe("Property 8: /ega builder returns exactly contract fields", () => {
    // Feature: config-structure, Property 8: /ega builder returns exactly contract fields
    // **Validates: Requirements 4.3, 11.1, 11.2, 14.6**
    it("returns a new object with exactly the eight contract fields, values unchanged", () => {
      fc.assert(
        fc.property(arbSectionWithExtras, ({ contract, extras, section }) => {
          const out = buildEgaConfigFrom(section, FAKE_SOURCE);
          const outRecord: Record<string, unknown> = { ...out };

          expect(out).not.toBe(section);
          expect(Object.keys(out)).toEqual([...EGA_CONTRACT_FIELDS]);
          expect([...Object.keys(out)].sort()).toEqual(
            [...EGA_CONTRACT_FIELDS].sort(),
          );
          for (const field of EGA_CONTRACT_FIELDS) {
            expect(Object.is(outRecord[field], contract[field])).toBe(true);
          }
          expect(out.uva_method).toBe(contract["uva_method"]);
          for (const key of Object.keys(extras)) {
            expect(Object.prototype.hasOwnProperty.call(out, key)).toBe(false);
          }
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  describe("Property 9: /ega builder rejects any null contract field", () => {
    // Feature: config-structure, Property 9: /ega builder rejects any null contract field
    // **Validates: Requirements 11.3, 14.7**

    /** A non-empty string other than "mbr" in any letter case (TEST ONLY). */
    const arbNonMbr: fc.Arbitrary<string> = arbNonEmptyString.filter(
      (s) => s.toLowerCase() !== "mbr",
    );

    /**
     * A section with a random non-empty subset of contract fields set to a
     * Null_Value (each independently null, "" or absent), the other contract
     * fields valid, plus extra keys. In some runs a non-null `uva_method` is
     * not "mbr", so the null check must run before the contract check.
     */
    const arbSectionWithNulls = fc
      .tuple(
        arbSectionWithExtras,
        fc.subarray([...EGA_CONTRACT_FIELDS], { minLength: 1 }),
        fc.option(arbNonMbr, { nil: undefined }),
      )
      .chain(([{ section }, nulled, badUva]) =>
        fc.tuple(...nulled.map(() => arbNullValue)).map((forms) => {
          const out: Record<string, unknown> = { ...section };
          if (badUva !== undefined && !nulled.includes("uva_method")) {
            out["uva_method"] = badUva;
          }
          nulled.forEach((field, i) => {
            const form = forms[i];
            if (form === ABSENT) {
              delete out[field];
            } else {
              out[field] = form;
            }
          });
          const first = EGA_CONTRACT_FIELDS.find((f) => nulled.includes(f));
          if (first === undefined) throw new Error("unreachable: empty subset");
          return { section: out, first };
        }),
      );

    /** Calls the builder and returns what it threw and what it returned. */
    function run(section: Record<string, unknown>): {
      thrown: unknown;
      returned: unknown;
    } {
      let returned: unknown = undefined;
      try {
        returned = buildEgaConfigFrom(section, FAKE_SOURCE);
      } catch (e) {
        return { thrown: e, returned };
      }
      return { thrown: undefined, returned };
    }

    function expectUnset(thrown: unknown, key: string): void {
      expect(thrown).toBeInstanceOf(ConfigError);
      const err = thrown as ConfigError;
      expect(err.reason).toBe("unset");
      expect(err.key).toBe(key);
      expect(err.message).toContain(key);
      expect(err.message).toContain("Owner decision required");
      expect(err.message).toBe(
        `Configuration value '${key}' in ${FAKE_SOURCE} has not been set. Owner decision required.`,
      );
    }

    it("throws unset naming the first null contract field in contract order, returning nothing", () => {
      fc.assert(
        fc.property(arbSectionWithNulls, ({ section, first }) => {
          const { thrown, returned } = run(section);
          expect(returned).toBeUndefined();
          expectUnset(thrown, `structural_screening.${first}`);
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });

    it("names the field when exactly one contract field is null (Requirement 14.7)", () => {
      fc.assert(
        fc.property(
          arbSectionWithExtras,
          fc.constantFrom(...EGA_CONTRACT_FIELDS),
          ({ section }, field) => {
            const { thrown, returned } = run({ ...section, [field]: null });
            expect(returned).toBeUndefined();
            expectUnset(thrown, `structural_screening.${field}`);
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  describe('Property 10: /ega builder accepts only "mbr" for uva_method', () => {
    // Feature: config-structure, Property 10: /ega builder accepts only "mbr" for uva_method
    // **Validates: Requirements 11.4**

    /**
     * Near misses of "mbr" (TEST ONLY): whitespace, extra or missing letters,
     * fullwidth and accented forms, and characters with special case mappings
     * (Turkish dotted/dotless I, Kelvin sign, long s). None of these lowercase
     * to exactly "mbr" in JavaScript: no code point other than "M", "B", "R"
     * lowercases to "m", "b" or "r", so the oracle below rejects them all.
     */
    const arbNearMiss: fc.Arbitrary<string> = fc.constantFrom(
      " mbr",
      "mbr ",
      "mbr2",
      "mb",
      "m b r",
      "MBR\n",
      "\tmbr",
      "\uFF4D\uFF42\uFF52", // fullwidth "ｍｂｒ"
      "\uFF2D\uFF22\uFF32", // fullwidth "ＭＢＲ"
      "mb\u0155", // "mbŕ"
      "mbr\u0301", // "mbr" + combining acute
      "\u0130mbr", // Turkish dotted capital I
      "\u0131mbr", // Turkish dotless i
      "\u212Ambr", // Kelvin sign
      "\u017Fmbr", // long s
      "mbrr",
      "mmbr",
      "mbr\u0000",
    );

    /** Arbitrary non-empty strings, ASCII and full Unicode (TEST ONLY). */
    const arbAnyNonEmpty: fc.Arbitrary<string> = fc.oneof(
      arbNonEmptyString,
      fc.string({ unit: "binary", minLength: 1, maxLength: 10 }),
    );

    const arbUva: fc.Arbitrary<string> = fc.oneof(
      { weight: 2, arbitrary: arbMbrAnyCase },
      { weight: 2, arbitrary: arbNearMiss },
      { weight: 3, arbitrary: arbAnyNonEmpty },
    );

    it('succeeds exactly when s.toLowerCase() === "mbr", keeping s unchanged', () => {
      fc.assert(
        fc.property(arbSectionWithExtras, arbUva, ({ section }, s) => {
          const input = { ...section, uva_method: s };
          let returned: ReturnType<typeof buildEgaConfigFrom> | undefined;
          let thrown: unknown = undefined;
          try {
            returned = buildEgaConfigFrom(input, FAKE_SOURCE);
          } catch (e) {
            thrown = e;
          }

          if (s.toLowerCase() === "mbr") {
            expect(thrown).toBeUndefined();
            expect(returned).toBeDefined();
            expect(returned?.uva_method).toBe(s);
          } else {
            expect(returned).toBeUndefined();
            expect(thrown).toBeInstanceOf(ConfigError);
            const err = thrown as ConfigError;
            expect(err.reason).toBe("contract");
            expect(err.key).toBe("structural_screening.uva_method");
            expect(err.message).toContain("mbr");
          }
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });
});
