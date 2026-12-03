// Feature: agent-foundation
/**
 * Property tests for the prompt template functions in
 * `../prompt-registry/template.ts` (design "Correctness Properties").
 * Property 11 (task 10.3) is the first block. Properties 12 to 14 (tasks 10.4
 * to 10.6) are appended as further top-level `describe` blocks and reuse
 * `SEED`, `NUM_RUNS` and the arbitraries of the shared section.
 *
 * Names verified against the installed fast-check 4.x: `fc.assert`,
 * `fc.property`, `fc.stringMatching`, `fc.string({ unit })`,
 * `fc.constantFrom`, `fc.array`, `fc.oneof`, `fc.boolean`.
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { findNumericLiterals } from "./prompt-literal-scanner";
import {
  formatTemplate,
  parseTemplate,
  renderBody,
  TemplateSyntaxError,
} from "../prompt-registry/template";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

// ---------------------------------------------------------------------------
// Shared arbitraries (used by Property 11 and available to Properties 12 to 14)
// ---------------------------------------------------------------------------

/** A version string matching `[0-9A-Za-z.+-]+`. */
export const versionArb: fc.Arbitrary<string> =
  fc.stringMatching(/^[0-9A-Za-z.+-]+$/);

/** Text without braces and without carriage returns; newlines are allowed. */
const TEXT_CHARS: readonly string[] = [
  ..."abcXYZ019 .,:;!?'\"()[]<>-_+=*/\\|#%&@~`$^",
  "\n",
  "\n",
  "é",
  "☃",
];
export const plainTextArb: fc.Arbitrary<string> = fc.oneof(
  fc.string({ unit: fc.constantFrom(...TEXT_CHARS), maxLength: 40 }),
  // Lines that look like header syntax, to prove the body is not re-read as header.
  fc.constantFrom("---", "---\n", "\n---\n", "version: 1", "\nversion: 2\n---"),
);

/** A placeholder name matching `[a-z][a-z0-9_]*`. */
export const placeholderNameArb: fc.Arbitrary<string> = fc.stringMatching(
  /^[a-z][a-z0-9_]{0,8}$/,
);

/** A valid template body: placeholder-free segments interleaved with placeholders. */
export const validBodyArb: fc.Arbitrary<string> = fc
  .array(
    fc.oneof(
      plainTextArb,
      placeholderNameArb.map((name) => `{{${name}}}`),
    ),
    { maxLength: 8 },
  )
  .map((parts) => parts.join(""));

// ---------------------------------------------------------------------------
// Property 11: Template header round trip
// ---------------------------------------------------------------------------

describe("Property 11: Template header round trip", () => {
  it("parseTemplate(formatTemplate(version, body)) returns the same version and body, also with CRLF", () => {
    // **Validates: Requirements 9.2, 9.4**
    fc.assert(
      fc.property(
        versionArb,
        validBodyArb,
        fc.boolean(),
        (version, body, crlf) => {
          const formatted = formatTemplate(version, body);
          const text = crlf ? formatted.replace(/\n/g, "\r\n") : formatted;
          const parsed = parseTemplate(text);
          expect(parsed.version).toBe(version);
          expect(parsed.body).toBe(body);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 12: Rendering fills every placeholder and keeps the text
// ---------------------------------------------------------------------------

type BodyPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "placeholder"; readonly name: string };

const bodyPartArb: fc.Arbitrary<BodyPart> = fc.oneof(
  plainTextArb.map((text): BodyPart => ({ kind: "text", text })),
  placeholderNameArb.map((name): BodyPart => ({ kind: "placeholder", name })),
);

describe("Property 12: Rendering fills every placeholder and keeps the text", () => {
  // Feature: agent-foundation, Property 12: Rendering fills every placeholder and keeps the text
  it("renderBody returns the segments with each placeholder replaced by its value and no placeholder syntax", () => {
    // **Validates: Requirements 9.6, 9.12, 11.11**
    fc.assert(
      fc.property(
        fc.array(bodyPartArb, { maxLength: 8 }),
        // Values contain no braces, so they hold no placeholder syntax.
        fc.array(plainTextArb, { minLength: 8, maxLength: 8 }),
        (parts, valuePool) => {
          const values: Record<string, string> = {};
          let next = 0;
          for (const part of parts) {
            if (
              part.kind === "placeholder" &&
              !Object.hasOwn(values, part.name)
            ) {
              values[part.name] = valuePool[next];
              next += 1;
            }
          }
          const body = parts
            .map((p) => (p.kind === "text" ? p.text : `{{${p.name}}}`))
            .join("");
          const expected = parts
            .map((p) => (p.kind === "text" ? p.text : values[p.name]))
            .join("");

          const rendered = renderBody(body, values);
          expect(rendered).toBe(expected);
          expect(rendered).not.toContain("{{");
          expect(rendered).not.toContain("}}");
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 13: Placeholder mismatches are rejected
// ---------------------------------------------------------------------------

/** Distinct placeholder names of a body. */
const distinctNamesArb = (minLength: number): fc.Arbitrary<string[]> =>
  fc.uniqueArray(placeholderNameArb, { minLength, maxLength: 5 });

function expectRejectionNaming(
  body: string,
  values: Record<string, string>,
  offending: readonly string[],
): void {
  let thrown: unknown;
  try {
    renderBody(body, values);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TemplateSyntaxError);
  const message = (thrown as TemplateSyntaxError).message;
  expect(offending.some((name) => message.includes(`'${name}'`))).toBe(true);
}

describe("Property 13: Placeholder mismatches are rejected", () => {
  // Feature: agent-foundation, Property 13: Placeholder mismatches are rejected
  it("renderBody throws naming a missing or extra placeholder when the key set differs from the body's placeholder set", () => {
    // **Validates: Requirements 9.7**
    fc.assert(
      fc.property(
        distinctNamesArb(0),
        fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
        distinctNamesArb(0),
        fc.array(plainTextArb, { minLength: 10, maxLength: 10 }),
        (names, dropFlags, extraCandidates, valuePool) => {
          const kept = names.filter((_n, i) => !dropFlags[i]);
          const missing = names.filter((_n, i) => dropFlags[i]);
          const extra = extraCandidates.filter((n) => !names.includes(n));
          // Only key sets that differ from the placeholder set are in scope.
          fc.pre(missing.length + extra.length > 0);

          const values: Record<string, string> = {};
          [...kept, ...extra].forEach((name, i) => {
            values[name] = valuePool[i];
          });
          const body = names.map((n) => `{{${n}}}`).join(" ");
          expectRejectionNaming(body, values, [...missing, ...extra]);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("renderBody throws naming the placeholder whose value contains placeholder syntax", () => {
    // **Validates: Requirements 9.7**
    fc.assert(
      fc.property(
        distinctNamesArb(1),
        fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
        fc.array(plainTextArb, { minLength: 5, maxLength: 5 }),
        fc.array(fc.constantFrom("{{", "}}", "{{x}}"), {
          minLength: 5,
          maxLength: 5,
        }),
        (names, taintFlags, valuePool, syntax) => {
          const tainted = names.filter((_n, i) => taintFlags[i]);
          fc.pre(tainted.length > 0);

          const values: Record<string, string> = {};
          names.forEach((name, i) => {
            values[name] = taintFlags[i]
              ? `${valuePool[i]}${syntax[i]}`
              : valuePool[i];
          });
          const body = names.map((n) => `{{${n}}}`).join(" ");
          expectRejectionNaming(body, values, tainted);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 14: The numeric literal finder reports exactly the inserted literals
// ---------------------------------------------------------------------------

type LiteralPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "placeholder"; readonly name: string }
  | { readonly kind: "literal"; readonly value: string };

/** Digit-free text: the shared character set without digits. */
const digitFreeTextArb: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(...TEXT_CHARS.filter((c) => !/\d/.test(c))),
  maxLength: 40,
});

/** A numeric literal: digits with up to two `.` or `,` separated digit groups. */
const numericLiteralArb: fc.Arbitrary<string> = fc.stringMatching(
  /^[0-9]+([.,][0-9]+){0,2}$/,
);

const textOrPlaceholderArb: fc.Arbitrary<LiteralPart> = fc.oneof(
  digitFreeTextArb.map((text): LiteralPart => ({ kind: "text", text })),
  placeholderNameArb.map((name): LiteralPart => ({
    kind: "placeholder",
    name,
  })),
);

const literalPartArb: fc.Arbitrary<LiteralPart> = fc.oneof(
  textOrPlaceholderArb,
  numericLiteralArb.map((value): LiteralPart => ({ kind: "literal", value })),
);

/** Joins parts; each inserted literal gets space guards so neighbours never join it. */
function joinParts(parts: readonly LiteralPart[]): string {
  return parts
    .map((p) => {
      if (p.kind === "text") return p.text;
      if (p.kind === "placeholder") return `{{${p.name}}}`;
      return ` ${p.value} `;
    })
    .join("");
}

describe("Property 14: The numeric literal finder reports exactly the inserted literals", () => {
  // Feature: agent-foundation, Property 14: The numeric literal finder reports exactly the inserted literals
  it("findNumericLiterals returns exactly the inserted literals in order, ignoring digits in placeholder names", () => {
    // **Validates: Requirements 9.9, 9.10**
    fc.assert(
      fc.property(fc.array(literalPartArb, { maxLength: 10 }), (parts) => {
        const expected = parts.flatMap((p) =>
          p.kind === "literal" ? [p.value] : [],
        );
        expect(findNumericLiterals(joinParts(parts))).toEqual(expected);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("findNumericLiterals reports nothing for a body without inserted literals", () => {
    // **Validates: Requirements 9.9, 9.10**
    fc.assert(
      fc.property(
        fc.array(textOrPlaceholderArb, { maxLength: 10 }),
        (parts) => {
          expect(findNumericLiterals(joinParts(parts))).toEqual([]);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
