/**
 * Property tests for the live-run fixes (literature-agent Requirements 17 to 20).
 *
 * Feature: literature-agent, Properties 21 to 24.
 *
 * All four properties test pure functions: `planTheory` with
 * `departingChoiceIds`, `canonicalWorkKeys` with `remapCitations` and the
 * Grounding_Check, `briefFollowingDecision`, and the option labels.
 *
 * fast-check names used (fc.assert, fc.property, fc.record, fc.array,
 * fc.integer, fc.constantFrom, fc.boolean, fc.nat, fc.uniqueArray) were
 * checked against the installed fast-check 4.11.0
 * node_modules/fast-check/lib/fast-check.d.ts.
 *
 * Every value is TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed of
 * the existing property tests. No network, no model call.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { BRIEF_CHECKLIST_IDS } from "../../interviewer/brief-schema";
import {
  briefFollowingDecision,
  departingChoiceIds,
  type DraftChoice,
} from "../brief-settled";
import { checkGrounding } from "../grounding";
import {
  optionIndexOfLabel,
  optionLabel,
  optionLabels,
  type DraftModelOutput,
  type Work,
} from "../schemas";
import { planTheory, type KeyCheckAnswer } from "../theory";
import {
  canonicalWorkKeys,
  distinctWorkCount,
  remapCitations,
  workDoi,
} from "../works-merge";
import { cited, fakeCall, fakeDraft, fakeWork } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const POOL = 6; // TEST ONLY: works w-1 .. w-6 in the choice generators

const keyArb = fc.integer({ min: 1, max: POOL }).map((n) => `w-${n}`);

/** A draft choice with a brief mark and per-alternative citations (TEST ONLY). */
const choiceSpecArb = fc.record({
  field: fc.option(fc.constantFrom(...BRIEF_CHECKLIST_IDS), { nil: null }),
  follows: fc.nat({ max: 2 }),
  alternatives: fc.array(fc.array(keyArb, { minLength: 1, maxLength: 4 }), {
    minLength: 2,
    maxLength: 3,
  }),
});
type ChoiceSpec =
  typeof choiceSpecArb extends fc.Arbitrary<infer T> ? T : never;

function toChoice(spec: ChoiceSpec, i: number): DraftChoice {
  const follows = spec.follows % spec.alternatives.length;
  return {
    id: `tc${i + 1}`,
    point: "TEST ONLY point",
    brief_field: spec.field,
    alternatives: spec.alternatives.map((citations, j) => ({
      text: "TEST ONLY alternative",
      citations,
      model_knowledge: false,
      empty_search_basis: [],
      follows_brief: spec.field !== null && j === follows,
    })),
  };
}

describe("Live-run fixes: properties", () => {
  it("Property 21: brief-departing choices are asked first, within the bound", () => {
    // Feature: literature-agent, Property 21: Brief-departing choices are asked first, within the bound
    // Validates: Requirements 17.5, 17.6, 17.7, 17.10
    const identity = new Map<string, string>(
      Array.from({ length: POOL }, (_, i) => [`w-${i + 1}`, `w-${i + 1}`]),
    );
    fc.assert(
      fc.property(
        fc.record({
          role: fc.constantFrom("scientist" as const, "business" as const),
          bound: fc.integer({ min: 0, max: 6 }), // TEST ONLY
          choices: fc.array(
            fc.record({
              spec: choiceSpecArb,
              check: fc.constantFrom<KeyCheckAnswer>(
                "true",
                "false",
                "uncertain",
              ),
            }),
            { minLength: 1, maxLength: 7 },
          ),
        }),
        ({ role, bound, choices }) => {
          const draftChoices = choices.map((c, i) => toChoice(c.spec, i));
          const ids = draftChoices.map((c) => c.id);
          const priority = departingChoiceIds(draftChoices, identity);

          // Independent statement of "departs": marked, and another alternative
          // has strictly more distinct works than the one that follows the brief.
          const departs = (c: DraftChoice): boolean => {
            if (c.brief_field === null || c.brief_field === undefined)
              return false;
            const counts = c.alternatives.map((a) => new Set(a.citations).size);
            const own =
              counts[c.alternatives.findIndex((a) => a.follows_brief)];
            return counts.some(
              (n, j) => !c.alternatives[j].follows_brief && n > own,
            );
          };
          expect([...priority].sort()).toEqual(
            draftChoices
              .filter(departs)
              .map((c) => c.id)
              .sort(),
          );

          const keyChecks = new Map<string, KeyCheckAnswer>(
            choices.map((c, i) => [ids[i], c.check]),
          );
          const answered = new Set<string>();
          const askedOrder: string[] = [];
          for (let guard = 0; guard < 100; guard += 1) {
            const step = planTheory({
              role,
              choiceIds: ids,
              answered,
              committee: new Set(),
              keyChecks: role === "business" ? keyChecks : new Map(),
              asked: askedOrder.length,
              bound,
              priority,
            });
            if (step.kind === "ask") {
              askedOrder.push(step.id);
              answered.add(step.id);
              continue;
            }
            if (step.kind === "check") {
              // Business checks are all present in this simulation.
              throw new Error("unexpected check step");
            }
            break;
          }

          const eligible = ids.filter(
            (id) => role === "scientist" || keyChecks.get(id) === "true",
          );
          const expected = [
            ...eligible.filter((id) => priority.has(id)),
            ...eligible.filter((id) => !priority.has(id)),
          ].slice(0, bound);
          expect(askedOrder).toEqual(expected);
          expect(askedOrder.length).toBeLessThanOrEqual(bound);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });

  it("Property 22: one Work_Key per DOI, and the citation minimum counts distinct works", () => {
    // Feature: literature-agent, Property 22: One Work_Key per DOI
    // Validates: Requirements 18.1, 18.2, 18.3, 18.6
    const workSpecArb = fc.record({
      doiN: fc.option(fc.integer({ min: 0, max: 2 }), { nil: null }),
      // How the tool wrote the DOI: stored normalized, upper case, or with a resolver prefix.
      rawForm: fc.constantFrom("plain", "upper", "prefixed"),
    });
    fc.assert(
      fc.property(
        fc.array(workSpecArb, { minLength: 2, maxLength: 8 }),
        fc.array(fc.array(fc.nat({ max: 7 }), { maxLength: 5 }), {
          minLength: 1,
          maxLength: 4,
        }),
        fc.integer({ min: 1, max: 3 }), // TEST ONLY citation minimum
        (specs, statements, minimum) => {
          const works: Work[] = specs.map((s, i) => {
            const normalized =
              s.doiN === null ? null : `10.0000/test-only-${s.doiN}`;
            const raw =
              normalized === null
                ? null
                : s.rawForm === "upper"
                  ? normalized.toUpperCase()
                  : s.rawForm === "prefixed"
                    ? `https://doi.org/${normalized.toUpperCase()}`
                    : normalized;
            // The stored `doi` is absent for the prefixed form: only the raw value carries it.
            return fakeWork(i + 1, {
              doi: s.rawForm === "prefixed" ? null : normalized,
              rawDoi: raw,
            });
          });
          const keys = works.map((w) => w.workKey);
          const canonical = canonicalWorkKeys(works);

          // Canonical keys: first of their DOI, a no-DOI work is its own.
          for (const w of works) {
            const target = canonical.get(w.workKey) as string;
            expect(canonical.get(target)).toBe(target);
            const doi = workDoi(w);
            if (doi === null) expect(target).toBe(w.workKey);
            else {
              const first = works.find((o) => workDoi(o) === doi) as Work;
              expect(target).toBe(first.workKey);
            }
          }

          const draft: DraftModelOutput = {
            ...fakeDraft(cited("w-1")),
            orbiting_constructs: statements.map((idx, i) => ({
              name: `TEST ONLY orbit ${i}`,
              definition: cited(...idx.map((n) => keys[n % keys.length])),
            })),
          };
          const remapped = remapCitations(draft, canonical);

          for (const [i, original] of statements.entries()) {
            const before = original.map((n) => keys[n % keys.length]);
            const after = remapped.orbiting_constructs[i].definition.citations;
            // Every citation is canonical and still a key of the record.
            for (const k of after) {
              expect(keys).toContain(k);
              expect(canonical.get(k)).toBe(k);
            }
            // No two cited keys share a DOI.
            const dois = after
              .map((k) => workDoi(works.find((w) => w.workKey === k) as Work))
              .filter((d): d is string => d !== null);
            expect(new Set(dois).size).toBe(dois.length);
            // The distinct count is kept.
            expect(after.length).toBe(distinctWorkCount(before, canonical));
          }

          // The Grounding_Check counts distinct publications for the definition.
          const definitionKeys = (statements[0] ?? []).map(
            (n) => keys[n % keys.length],
          );
          const definitionDraft = fakeDraft(cited(...definitionKeys));
          const view = {
            works: new Map(works.map((w) => [w.workKey, w])),
            toolCalls: new Map([["t-1", fakeCall(1)]]),
          };
          const issues = checkGrounding(definitionDraft, view, minimum).filter(
            (issue) =>
              "statement" in issue &&
              issue.statement === "framework.definition",
          );
          const distinct = distinctWorkCount(definitionKeys, canonical);
          const failed = issues.some((i) => i.kind === "too_few_citations");
          expect(failed).toBe(minimum > 1 && distinct < minimum);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });

  it("Property 23: the code decision for an unasked brief-settled choice follows the brief", () => {
    // Feature: literature-agent, Property 23: The committee never departs from a brief-settled point
    // Validates: Requirements 19.1, 19.2, 19.6
    const identity = new Map<string, string>(
      Array.from({ length: POOL }, (_, i) => [`w-${i + 1}`, `w-${i + 1}`]),
    );
    fc.assert(
      fc.property(
        choiceSpecArb.filter((s) => s.field !== null),
        (spec) => {
          const choice = toChoice(spec, 0);
          const decided = briefFollowingDecision(choice, identity);
          const marked = choice.alternatives.findIndex((a) => a.follows_brief);
          expect(decided.alternativeIndex).toBe(marked);
          expect(decided.rationale).toContain(spec.field as string);
          // Every work that only another alternative cites is named.
          const own = new Set(choice.alternatives[marked].citations);
          const away = new Set<string>();
          choice.alternatives.forEach((a, j) => {
            if (j === marked) return;
            for (const k of a.citations) if (!own.has(k)) away.add(k);
          });
          for (const k of away) expect(decided.rationale).toContain(k);
          for (const k of own) {
            if (!away.has(k)) {
              expect(decided.rationale).not.toMatch(new RegExp(`\\b${k}\\b`));
            }
          }
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });

  it("Property 24: option labels round-trip", () => {
    // Feature: literature-agent, Property 24: Option labels round-trip
    // Validates: Requirement 20.3
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 80 }), (count) => {
        const labels = optionLabels(count);
        expect(new Set(labels).size).toBe(count);
        for (let i = 0; i < count; i += 1) {
          expect(optionIndexOfLabel(optionLabel(i), count)).toBe(i);
        }
        expect(optionIndexOfLabel(optionLabel(count), count)).toBe(-1);
        expect(optionIndexOfLabel("a", count)).toBe(-1);
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
