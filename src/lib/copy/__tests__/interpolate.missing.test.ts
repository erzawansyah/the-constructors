// Feature: ui-shell, Property 2: Missing placeholder is an error
/**
 * Property 2 (Requirement 1.5). For any copy text with at least one
 * placeholder and any value map missing at least one of those placeholders,
 * `fillPlaceholders` throws an error whose message names the key and the
 * first missing placeholder in text order.
 *
 * Generator: a text is a list of parts, each a literal segment (no braces, so
 * no accidental token) or a `{lower_snake_case}` token. The value map holds a
 * chosen subset of the token names that misses at least one, plus extra keys
 * that never collide with a missing name. The "no values at all" case is also
 * covered. The expected first missing name is computed from the generated
 * parts, not by parsing the text.
 *
 * Arbitrary names and options checked against the installed fast-check
 * 4.11.0 type definitions (node_modules/fast-check/lib/fast-check.d.ts):
 * `string` (`unit`, `minLength`, `maxLength`), `constantFrom`, `oneof`,
 * `tuple`, `array`, `record`, `boolean`, `uniqueArray`, `nat` (`max`),
 * `integer`, `dictionary` (`maxKeys`), `chain`/`map` (Arbitrary methods).
 *
 * Seed: fixed at 20261201 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fillPlaceholders, type PlaceholderValues } from "../interpolate";

const SEED = 20261201; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

type Part =
  | { readonly kind: "literal"; readonly text: string }
  | { readonly kind: "token"; readonly name: string };

const nameArb = fc.string({
  unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz_".split("")),
  minLength: 1,
  maxLength: 8,
});

const literalArb = fc
  .string({ maxLength: 12 })
  .map((s) => s.replace(/[{}]/g, ""));

const partArb: fc.Arbitrary<Part> = fc.oneof(
  literalArb.map((text): Part => ({ kind: "literal", text })),
  nameArb.map((name): Part => ({ kind: "token", name })),
);

type Case = {
  readonly key: string;
  readonly text: string;
  readonly values: PlaceholderValues | undefined;
  readonly firstMissing: string;
};

const valueArb = fc.oneof(fc.string({ maxLength: 10 }), fc.integer());

const caseArb: fc.Arbitrary<Case> = fc
  .tuple(
    fc.array(partArb, { maxLength: 8 }),
    nameArb,
    fc.array(partArb, { maxLength: 8 }),
  )
  .chain(([before, forcedName, after]) => {
    // Guarantee at least one token by inserting one between two part lists.
    const parts: Part[] = [
      ...before,
      { kind: "token", name: forcedName },
      ...after,
    ];
    const names = [
      ...new Set(parts.flatMap((p) => (p.kind === "token" ? [p.name] : []))),
    ];
    return fc
      .record({
        key: fc.string({ minLength: 1, maxLength: 20 }),
        omitValues: fc.boolean(),
        // Indexes into `names` to leave without a value; at least one.
        missing: fc.uniqueArray(fc.nat({ max: names.length - 1 }), {
          minLength: 1,
          maxLength: names.length,
        }),
        suppliedValues: fc.array(valueArb, {
          minLength: names.length,
          maxLength: names.length,
        }),
        extras: fc.dictionary(nameArb, valueArb, { maxKeys: 4 }),
      })
      .map(({ key, omitValues, missing, suppliedValues, extras }): Case => {
        const missingNames = new Set(missing.map((i) => names[i]));
        const text = parts
          .map((p) => (p.kind === "token" ? `{${p.name}}` : p.text))
          .join("");
        const firstMissing = parts.find(
          (p): p is Extract<Part, { kind: "token" }> =>
            p.kind === "token" && (omitValues || missingNames.has(p.name)),
        )!.name;
        if (omitValues) {
          return { key, text, values: undefined, firstMissing };
        }
        const entries: [string, string | number][] = [
          ...Object.entries(extras).filter(([k]) => !missingNames.has(k)),
          ...names.flatMap((n, i): [string, string | number][] =>
            missingNames.has(n) ? [] : [[n, suppliedValues[i]]],
          ),
        ];
        return {
          key,
          text,
          values: Object.fromEntries(entries),
          firstMissing,
        };
      });
  });

describe("Feature: ui-shell, Property 2: Missing placeholder is an error", () => {
  it("throws naming the key and the first missing placeholder", () => {
    fc.assert(
      fc.property(caseArb, ({ key, text, values, firstMissing }) => {
        let thrown: unknown;
        try {
          fillPlaceholders(key, text, values);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(Error);
        expect((thrown as Error).message).toBe(
          `Copy key "${key}": no value supplied for placeholder {${firstMissing}}.`,
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
