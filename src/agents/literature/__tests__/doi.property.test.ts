/**
 * Property test for the Normalized_DOI rule (literature-agent task 1.5).
 *
 * Feature: literature-agent, Property 2: DOI normalization is idempotent and
 * yields the stored form.
 *
 * Arbitrary names verified against the installed fast-check 4.11.0
 * `lib/fast-check.d.ts`: fc.assert, fc.property, fc.constantFrom, fc.array,
 * fc.tuple, fc.integer, fc.string.
 *
 * Fixtures are TEST ONLY: the DOI core is built on the fake registrant prefix
 * "10." + "0" (never a real DOI). Seed: fixed at 20260101 (TEST ONLY), the
 * seed constant of the property tests in src/agents/__tests__/.
 *
 * **Validates: Requirements 2.18, 9.4, 9.5**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DOI_SHAPE, RESOLVER_PREFIXES, normalizeDoi } from "../doi";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

/** Unicode whitespace that String.prototype.trim removes. */
const WS_CHARS = [" ", "\t", "\n", "\r", "\u00a0", "\u2003", "\u2028", "\u3000", "\ufeff"];
const wsArb = fc
  .array(fc.constantFrom(...WS_CHARS), { maxLength: 4 })
  .map((a) => a.join(""));

/** Suffix characters: ASCII upper and lower case, digits, punctuation, non-ASCII; no whitespace. */
const SUFFIX_CHARS = [
  ..."abcXYZ019-._;()",
  "é", "Ä", "ß", "İ", "日", "本", "Ω", "😀",
];
const suffixArb = fc
  .array(fc.constantFrom(...SUFFIX_CHARS), { minLength: 1, maxLength: 12 })
  .map((a) => a.join(""));

/** Applies upper case to the letters selected by the bits of `mask`. */
function mixCase(text: string, mask: number): string {
  return [...text]
    .map((ch, i) => ((mask >> i) & 1 ? ch.toUpperCase() : ch))
    .join("");
}

const prefixArb = fc
  .tuple(
    fc.constantFrom(...RESOLVER_PREFIXES),
    fc.integer({ min: 0, max: 0x7fffffff }),
    wsArb,
  )
  .map(([prefix, mask, ws]) => mixCase(prefix, mask) + ws);

const asciiFold = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

describe("literature-agent Property 2", () => {
  // Feature: literature-agent, Property 2: DOI normalization is idempotent and yields the stored form
  it("normalizeDoi is idempotent and yields the stored form", () => {
    fc.assert(
      fc.property(
        wsArb,
        fc.array(prefixArb, { maxLength: 4 }),
        suffixArb,
        fc.integer({ min: 0, max: 0x7fffffff }),
        wsArb,
        (lead, prefixes, suffix, mask, trail) => {
          const core = "10." + "0" + "/test-only-" + mixCase(suffix, mask); // TEST ONLY registrant
          const raw = lead + prefixes.join("") + core + trail;

          const once = normalizeDoi(raw);
          expect(once).not.toBeNull();
          const value = once as string;

          expect(normalizeDoi(value)).toBe(value); // idempotent
          expect(DOI_SHAPE.test(value)).toBe(true);
          expect(/[A-Z]/.test(value)).toBe(false);
          expect(value).toBe(asciiFold(core.trim())); // trimmed form, ASCII fold only
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
