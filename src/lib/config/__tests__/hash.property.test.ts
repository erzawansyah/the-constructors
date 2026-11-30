// Feature: config-structure
/**
 * Property tests for config hashing (design "Correctness Properties",
 * Properties 15 and 16; one `describe` per property).
 *
 * `hashConfigText` is pure, so every input is generated in memory. No test
 * reads or writes the committed `app-config/` files.
 *
 * Verified against the installed fast-check 4.11.0 types (`fast-check.d.ts`):
 * `fc.string({ unit: "binary" })` generates full-Unicode strings, including
 * lone surrogates. Lone surrogates encode to U+FFFD in UTF-8; the oracle
 * `Buffer.from(t, "utf8")` does the same, so both sides agree.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import { createHash } from "node:crypto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hashConfigText } from "../hash";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Independent oracle: SHA-256 hex of the text encoded as UTF-8. */
function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

/** Full-Unicode text with every "\r" removed. */
const arbSegment = fc
  .string({ unit: "binary", maxLength: 40 })
  .map((s) => s.replaceAll("\r", ""));

/**
 * Lines of text without "\r". Each line ends in a newline, and a flag picks
 * whether that newline is written as CRLF in the mixed variant. A trailing
 * segment without a newline follows the lines.
 */
const arbLines = fc.record({
  lines: fc.array(fc.tuple(arbSegment, fc.boolean()), { maxLength: 20 }),
  tail: arbSegment,
});

describe("Property 15: Hash ignores line-ending style", () => {
  // Feature: config-structure, Property 15: Hash ignores line-ending style
  // Validates: Requirements 13.1, 14.13
  it("gives the same SHA-256 hex for LF, CRLF and mixed line endings", () => {
    fc.assert(
      fc.property(arbLines, ({ lines, tail }) => {
        const lf = lines.map(([s]) => `${s}\n`).join("") + tail;
        const crlf = lf.replaceAll("\n", "\r\n");
        const mixed =
          lines.map(([s, useCrlf]) => s + (useCrlf ? "\r\n" : "\n")).join("") +
          tail;

        expect(lf.includes("\r")).toBe(false);

        const expected = sha256Hex(lf);
        const hashLf = hashConfigText(lf);

        expect(hashLf).toMatch(SHA256_HEX);
        expect(hashLf).toBe(expected);
        expect(hashConfigText(crlf)).toBe(expected);
        expect(hashConfigText(mixed)).toBe(expected);
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});

/**
 * Property 16 generators.
 *
 * Strings use `unit: "grapheme"` (well-formed Unicode, no lone surrogates).
 * Config text comes from `readFileSync(path, "utf8")`, which never yields
 * lone surrogates, and distinct lone surrogates all encode to U+FFFD in
 * UTF-8, so they would hash equal by encoding, not by a hashing defect.
 * Edits work on code points (`Array.from`) so no surrogate pair is split.
 */
const arbText = fc.string({ unit: "grapheme", maxLength: 60 });

/** One code point to insert or replace with; "\r" has its own edit kind. */
const arbEditChar = fc.oneof(
  fc.constantFrom(" ", "\t", "\n", "\u00a0"),
  fc
    .string({ unit: "grapheme", minLength: 1, maxLength: 1 })
    .map((s) => Array.from(s)[0] ?? "x")
    .filter((c) => c !== "\r"),
);

type Edit =
  | { kind: "insert"; at: number; char: string }
  | { kind: "delete"; at: number }
  | { kind: "replace"; at: number; char: string }
  | { kind: "trailing_newline" }
  | { kind: "lone_cr"; at: number };

const arbEdit: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({
    kind: fc.constant("insert" as const),
    at: fc.nat(),
    char: arbEditChar,
  }),
  fc.record({ kind: fc.constant("delete" as const), at: fc.nat() }),
  fc.record({
    kind: fc.constant("replace" as const),
    at: fc.nat(),
    char: arbEditChar,
  }),
  fc.constant({ kind: "trailing_newline" as const }),
  fc.record({ kind: fc.constant("lone_cr" as const), at: fc.nat() }),
);

/** Applies one edit; positions wrap modulo the valid range. */
function applyEdit(text: string, edit: Edit): string {
  const cps = Array.from(text);
  switch (edit.kind) {
    case "insert":
      cps.splice(edit.at % (cps.length + 1), 0, edit.char);
      break;
    case "delete":
      if (cps.length === 0) return "x";
      cps.splice(edit.at % cps.length, 1);
      break;
    case "replace": {
      if (cps.length === 0) return edit.char;
      const i = edit.at % cps.length;
      cps[i] =
        cps[i] === edit.char ? (edit.char === "a" ? "b" : "a") : edit.char;
      break;
    }
    case "trailing_newline":
      cps.push("\n");
      break;
    case "lone_cr": {
      // Insert "\r" only where the next code point is not "\n", so it stays
      // a lone "\r" that normalisation must keep. The end is always allowed.
      const slots: number[] = [];
      for (let i = 0; i <= cps.length; i++) {
        if (cps[i] !== "\n") slots.push(i);
      }
      cps.splice(slots[edit.at % slots.length] ?? cps.length, 0, "\r");
      break;
    }
  }
  return cps.join("");
}

/** Pairs of strings: independent pairs and one-edit neighbours. */
const arbPair: fc.Arbitrary<[string, string]> = fc.oneof(
  fc.tuple(arbText, arbText),
  fc
    .tuple(arbText, arbEdit)
    .map(([a, edit]): [string, string] => [a, applyEdit(a, edit)]),
);

/** Independent oracle for LF normalisation. */
function oracleNormalize(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

describe("Property 16: Hash changes when content changes", () => {
  // Feature: config-structure, Property 16: Hash changes when content changes
  // Validates: Requirements 13.2
  it("gives different hashes for strings whose LF-normalised forms differ", () => {
    fc.assert(
      fc.property(arbPair, ([a, b]) => {
        fc.pre(oracleNormalize(a) !== oracleNormalize(b));
        const hashA = hashConfigText(a);
        const hashB = hashConfigText(b);
        expect(hashA).toMatch(SHA256_HEX);
        expect(hashB).toMatch(SHA256_HEX);
        expect(hashA).not.toBe(hashB);
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });

  // Validates: Requirements 13.1, 13.2
  it("normalises only CRLF: lone \\r line endings hash differently", () => {
    const crlf = "a: 1\r\nb: 2\r\n";
    const loneCr = "a: 1\rb: 2\r";
    expect(hashConfigText(crlf)).toBe(sha256Hex("a: 1\nb: 2\n"));
    expect(hashConfigText(loneCr)).toBe(sha256Hex(loneCr));
    expect(hashConfigText(crlf)).not.toBe(hashConfigText(loneCr));
  });
});
