/**
 * Property tests for the Framework_Revision (literature-agent Requirement 22).
 *
 * Feature: literature-agent, Properties 25 and 26.
 *
 * Both properties test pure functions: `needsFrameworkRevision` and the
 * grounded revision schema (`groundedRevisionSchema`).
 *
 * fast-check names used (fc.assert, fc.property, fc.record, fc.array,
 * fc.integer, fc.constantFrom, fc.nat, fc.uniqueArray, fc.option) were checked
 * against the installed fast-check node_modules/fast-check/lib/fast-check.d.ts.
 *
 * Every value is TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed of
 * the existing property tests. No network, no model call.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BRIEF_CHECKLIST_IDS } from "../../interviewer/brief-schema";
import { briefMarkOf, type DraftChoice } from "../brief-settled";
import { groundedRevisionSchema, needsFrameworkRevision } from "../framework-revision";
import type { TheoryResolution } from "../report";
import { cited, fakeCall, fakeWork } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const UUID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY

const choiceSpecArb = fc.record({
  // undefined models a draft stored before the brief marks existed.
  field: fc.constantFrom<"unset" | "null" | (typeof BRIEF_CHECKLIST_IDS)[number]>(
    "unset",
    "null",
    ...BRIEF_CHECKLIST_IDS,
  ),
  alternatives: fc.integer({ min: 2, max: 4 }),
  follows: fc.nat({ max: 3 }),
  resolved: fc.nat({ max: 3 }),
  by: fc.constantFrom("creator", "committee"),
});

function toChoice(
  spec: { field: string; alternatives: number; follows: number },
  i: number,
): DraftChoice {
  const follows = spec.follows % spec.alternatives;
  const marked = spec.field !== "unset" && spec.field !== "null";
  return {
    id: `tc${i + 1}`,
    point: "TEST ONLY point",
    ...(spec.field === "unset"
      ? {}
      : {
          brief_field: marked
            ? (spec.field as (typeof BRIEF_CHECKLIST_IDS)[number])
            : null,
        }),
    alternatives: Array.from({ length: spec.alternatives }, (_, j) => ({
      ...cited("w-1"),
      ...(marked ? { follows_brief: j === follows } : {}),
    })),
  };
}

function toResolution(
  spec: { alternatives: number; resolved: number; by: string },
  i: number,
): TheoryResolution {
  const alternativeIndex = spec.resolved % spec.alternatives;
  return spec.by === "creator"
    ? { by: "creator", alternativeIndex, interruptId: UUID }
    : { by: "committee", alternativeIndex, decisionId: UUID };
}

describe("Framework_Revision properties", () => {
  // Feature: literature-agent, Property 25: The revision runs exactly when a resolution leaves the brief
  it("needsFrameworkRevision is true iff a resolution leaves the brief or a choice has no brief_field", () => {
    fc.assert(
      fc.property(
        fc.array(choiceSpecArb, { minLength: 0, maxLength: 6 }),
        (specs) => {
          const choices = specs.map(toChoice);
          const resolutions = new Map(
            specs.map((spec, i) => [`tc${i + 1}`, toResolution(spec, i)]),
          );
          const expected = choices.some((choice) => {
            if (choice.brief_field === undefined || choice.brief_field === null) {
              return true;
            }
            const mark = briefMarkOf(choice);
            const picked = resolutions.get(choice.id)?.alternativeIndex;
            return mark === null || picked !== mark.followsIndex;
          });
          expect(needsFrameworkRevision(choices, resolutions)).toBe(expected);
          // No choice, no call.
          if (choices.length === 0) {
            expect(needsFrameworkRevision(choices, resolutions)).toBe(false);
          }
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });

  // Feature: literature-agent, Property 26: A revision is accepted only when grounded
  it("the revision schema accepts exactly the grounded revisions", () => {
    const KNOWN = 4; // works w-1 .. w-4 are in the record; w-90 .. w-93 are not
    const MINIMUM = 2; // TEST ONLY citation minimum
    const record = {
      works: new Map(
        Array.from({ length: KNOWN }, (_, i) => [`w-${i + 1}`, fakeWork(i + 1)]),
      ),
      toolCalls: new Map([["t-1", fakeCall(1)]]),
    };
    const schema = groundedRevisionSchema(record, MINIMUM);
    const keyArb = fc.oneof(
      fc.integer({ min: 1, max: KNOWN }).map((n) => `w-${n}`),
      fc.integer({ min: 90, max: 93 }).map((n) => `w-${n}`),
    );
    const listArb = fc.uniqueArray(keyArb, { minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(
        listArb,
        fc.array(fc.record({ definition: listArb, indicator: listArb }), {
          minLength: 1,
          maxLength: 3,
        }),
        listArb,
        (definition, dimensions, orbiting) => {
          const revision = {
            framework: {
              definition: cited(...definition),
              dimensions: dimensions.map((d, i) => ({
                name: `TEST ONLY dimension ${i + 1}`,
                definition: cited(...d.definition),
                indicators: [{ description: cited(...d.indicator) }],
              })),
            },
            orbiting_constructs: [
              { name: "TEST ONLY orbiting", definition: cited(...orbiting) },
            ],
          };
          const known = (keys: string[]) =>
            keys.every((k) => Number(k.slice(2)) <= KNOWN);
          const expected =
            known(definition) &&
            definition.length >= MINIMUM &&
            dimensions.every(
              (d) =>
                known(d.definition) &&
                d.definition.length >= MINIMUM &&
                known(d.indicator),
            ) &&
            known(orbiting);
          expect(schema.safeParse(revision).success).toBe(expected);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
