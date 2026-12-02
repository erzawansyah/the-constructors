/**
 * Property test for the Interview_Brief schema (interviewer-agent design,
 * Property 9).
 *
 * Fast-check names verified against node_modules/fast-check/lib/fast-check.d.ts
 * (4.x): fc.assert, fc.property, fc.record, fc.string, fc.constantFrom,
 * fc.integer, fc.oneof, fc.constant.
 *
 * Fixture values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed
 * of the existing property tests in src/agents/__tests__/.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { interviewBriefSchema, type InterviewBrief } from "../brief-schema";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

const PARAMS = { seed: SEED, numRuns: NUM_RUNS, verbose: true } as const;

const text = fc.string({ minLength: 1 });

const briefArb: fc.Arbitrary<InterviewBrief> = fc.record({
  requestText: text,
  creatorRole: fc.constantFrom("scientist" as const, "business" as const),
  constructName: text,
  checklist: fc.record({
    construct_definition: text,
    target_population: text,
    intended_dimensions: text,
    time_frame: text,
    context_of_use: text,
  }),
  clinical: fc.record({
    classification: fc.constantFrom("clinical" as const, "non_clinical" as const),
    gateChoice: fc.constantFrom(
      "proceed" as const,
      "cancel" as const,
      "accept" as const,
      "revise" as const,
      null,
    ),
    constructSource: fc.constantFrom("request" as const, "nearby_construct" as const),
  }),
  interviewTurns: fc.integer({ min: 1, max: 1_000_000 }),
});

const TOP_KEYS = new Set([
  "requestText",
  "creatorRole",
  "constructName",
  "checklist",
  "clinical",
  "interviewTurns",
]);
const CHECKLIST_KEYS = new Set([
  "construct_definition",
  "target_population",
  "intended_dimensions",
  "time_frame",
  "context_of_use",
]);
const CLINICAL_KEYS = new Set(["classification", "gateChoice", "constructSource"]);

const extraKey = (known: Set<string>) =>
  fc.string({ minLength: 1 }).filter((key) => !known.has(key) && key !== "__proto__");

// Feature: interviewer-agent, Property 9: Interview_Brief JSON round trip
describe("Interview_Brief JSON round trip", () => {
  it("parse(JSON.parse(JSON.stringify(brief))) deep-equals the brief", () => {
    // **Validates: Requirements 7.2, 7.12**
    fc.assert(
      fc.property(briefArb, (brief) => {
        const parsed = interviewBriefSchema.parse(JSON.parse(JSON.stringify(brief)));
        expect(parsed).toEqual(brief);
      }),
      PARAMS,
    );
  });

  it("fails for an unknown key at the top level, in checklist or in clinical", () => {
    // **Validates: Requirements 7.2, 7.12**
    const where = fc.constantFrom("top", "checklist", "clinical");
    fc.assert(
      fc.property(
        briefArb,
        where,
        extraKey(new Set([...TOP_KEYS, ...CHECKLIST_KEYS, ...CLINICAL_KEYS])),
        fc.string(),
        (brief, place, key, value) => {
          const copy = JSON.parse(JSON.stringify(brief)) as Record<string, unknown>;
          if (place === "top") {
            copy[key] = value;
          } else {
            (copy[place] as Record<string, unknown>)[key] = value;
          }
          expect(interviewBriefSchema.safeParse(copy).success).toBe(false);
        },
      ),
      PARAMS,
    );
  });
});
