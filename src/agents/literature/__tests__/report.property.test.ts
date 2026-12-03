/**
 * Property tests for the Literature_Report (literature-agent tasks 7.7, 7.8).
 *
 * Arbitrary names verified against the installed fast-check 4.11.0
 * `lib/cjs/fast-check.d.ts`: fc.assert, fc.property, fc.record, fc.array,
 * fc.integer, fc.boolean, fc.string, fc.option, fc.constant, fc.constantFrom,
 * fc.uuid, fc.tuple.
 *
 * Fixtures are TEST ONLY: fake titles, authors and DOIs (fake registrant
 * prefix "10." + "0000"), the fake builders of ./fixtures. Seed: fixed at
 * 20260101 (TEST ONLY), the seed constant of the other property tests.
 *
 * **Validates: Requirements 4.3, 4.10, 5.1, 5.2, 5.8**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildReport, type TheoryResolution } from "../report";
import {
  buildResearchRecord,
  literatureReportSchema,
  type DraftReport,
  type LiteratureReport,
  type ReportStatement,
  type Statement,
  type Work,
} from "../schemas";
import { fakeCall, fakeWork } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const WORKS = 6; // TEST ONLY: Work_Keys w-1..w-6 in the record
const CALLS = 3; // TEST ONLY: Tool_Call ids t-1..t-3

const FAKE_UUID_A = "00000000-0000-4000-8000-00000000000a"; // TEST ONLY
const FAKE_UUID_B = "00000000-0000-4000-8000-00000000000b"; // TEST ONLY

const textArb = fc.string({ minLength: 1 });
const workKeyArb = fc.integer({ min: 1, max: WORKS }).map((n) => `w-${n}`);
const callIdArb = fc.integer({ min: 1, max: CALLS }).map((n) => `t-${n}`);

// ---------------------------------------------------------------- Property 11

const draftStatementArb: fc.Arbitrary<Statement> = fc.record({
  text: textArb,
  citations: fc.array(workKeyArb, { maxLength: 3 }),
  model_knowledge: fc.boolean(),
  empty_search_basis: fc.array(callIdArb, { maxLength: 2 }),
});

const workSpecArb = fc.record({
  title: textArb,
  authors: fc.array(textArb, { maxLength: 3 }),
  year: fc.option(fc.integer({ min: 1000, max: 2100 })),
  doiN: fc.option(fc.integer({ min: 1, max: 99 })),
  containerTitle: fc.option(textArb),
});

const brief: LiteratureReport["brief"] = {
  requestText: "Fake request text", // TEST ONLY
  creatorRole: "scientist",
  constructName: "Fake construct", // TEST ONLY
  checklist: {
    construct_definition: "Fake definition",
    target_population: "Fake population",
    intended_dimensions: "Fake dimensions",
    time_frame: "Fake time frame",
    context_of_use: "Fake context",
  },
  clinical: {
    classification: "non_clinical",
    gateChoice: null,
    constructSource: "request",
  },
  interviewTurns: 1,
};

const draftArb: fc.Arbitrary<DraftReport> = fc
  .record({
    definition: draftStatementArb,
    dimensions: fc.array(
      fc.record({
        name: textArb,
        definition: draftStatementArb,
        indicators: fc.array(draftStatementArb, { minLength: 1, maxLength: 3 }),
      }),
      { minLength: 1, maxLength: 3 },
    ),
    scales: fc.array(fc.record({ name: textArb, construct: textArb, key: workKeyArb }), {
      maxLength: 3,
    }),
    orbiting: fc.array(fc.record({ name: textArb, definition: draftStatementArb }), {
      maxLength: 3,
    }),
    choices: fc.array(
      fc.record({
        point: textArb,
        alternatives: fc.array(draftStatementArb, { minLength: 2, maxLength: 3 }),
      }),
      { maxLength: 2 },
    ),
  })
  .map((g) => ({
    framework: {
      definition: g.definition,
      dimensions: g.dimensions.map((d, i) => ({
        id: `d${i + 1}`,
        name: d.name,
        definition: d.definition,
        indicators: d.indicators.map((s, j) => ({
          id: `d${i + 1}.i${j + 1}`,
          description: s,
        })),
      })),
    },
    existing_scales: g.scales.map((s, i) => ({
      id: `es${i + 1}`,
      name: s.name,
      construct_measured: s.construct,
      work_key: s.key,
    })),
    orbiting_constructs: g.orbiting.map((o) => ({ name: o.name, definition: o.definition })),
    theory_choices: g.choices.map((c, i) => ({
      id: `tc${i + 1}`,
      point: c.point,
      alternatives: c.alternatives,
    })),
  }));

const scenarioArb = fc.record({
  draft: draftArb,
  workSpecs: fc.array(workSpecArb, { minLength: WORKS, maxLength: WORKS }),
});

function statementsOf(draft: DraftReport): Statement[] {
  const out: Statement[] = [draft.framework.definition];
  for (const d of draft.framework.dimensions) {
    out.push(d.definition, ...d.indicators.map((i) => i.description));
  }
  for (const o of draft.orbiting_constructs) out.push(o.definition);
  for (const t of draft.theory_choices) out.push(...t.alternatives);
  return out;
}

function reportStatementsOf(report: LiteratureReport): ReportStatement[] {
  const out: ReportStatement[] = [report.framework.definition];
  for (const d of report.framework.dimensions) {
    out.push(d.definition, ...d.indicators.map((i) => i.description));
  }
  for (const o of report.orbitingConstructs) out.push(o.definition);
  for (const t of report.theoryChoices) out.push(...t.alternatives);
  return out;
}

describe("Literature_Report", () => {
  it("Property 11: buildReport copies metadata and keeps statements", () => {
    // Feature: literature-agent, Property 11: The report copies metadata and keeps statements
    fc.assert(
      fc.property(scenarioArb, ({ draft, workSpecs }) => {
        const works: Work[] = workSpecs.map((s, i) =>
          fakeWork(i + 1, {
            title: s.title,
            authors: s.authors,
            year: s.year,
            doi: s.doiN === null ? null : `10.0000/test-only-${s.doiN}`,
            rawDoi: s.doiN === null ? null : `10.0000/TEST-ONLY-${s.doiN}`,
            containerTitle: s.containerTitle,
            abstract: "fake abstract that must not be copied", // TEST ONLY
          }),
        );
        const record = buildResearchRecord([
          {
            kind: "tool_call",
            seq: 1,
            call: fakeCall(1, { workKeys: works.map((w) => w.workKey) }),
            works,
          },
        ]);
        const resolutions = new Map<string, TheoryResolution>(
          draft.theory_choices.map((t) => [
            t.id,
            { by: "creator", alternativeIndex: 0, interruptId: FAKE_UUID_A },
          ]),
        );
        const report = buildReport({
          brief,
          record,
          draft,
          gate: { asked: false, choice: null, interruptId: null },
          catalogScaleIds: new Map(),
          resolutions,
        });

        // Works: exactly the cited or named Work_Keys, copied from the record.
        const named = new Set<string>();
        for (const s of statementsOf(draft)) for (const k of s.citations) named.add(k);
        for (const e of draft.existing_scales) named.add(e.work_key);
        expect(report.works.map((w) => w.workKey).sort()).toEqual([...named].sort());
        for (const w of report.works) {
          const src = record.works.get(w.workKey)!;
          expect(w).toEqual({
            workKey: src.workKey,
            title: src.title,
            authors: src.authors,
            year: src.year,
            doi: src.doi,
            containerTitle: src.containerTitle,
            sourceTool: src.sourceTool,
          });
        }

        // Statements: text, citations, modelKnowledge, emptySearchBasis unchanged, in order.
        const expected = statementsOf(draft).map((s) => ({
          text: s.text,
          citations: s.citations,
          modelKnowledge: s.model_knowledge,
          emptySearchBasis: s.empty_search_basis,
        }));
        expect(reportStatementsOf(report)).toEqual(expected);
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });

  // ---------------------------------------------------------------- Property 12

  const reportStatementArb: fc.Arbitrary<ReportStatement> = fc.record({
    text: textArb,
    citations: fc.array(workKeyArb, { maxLength: 3 }),
    modelKnowledge: fc.boolean(),
    emptySearchBasis: fc.array(callIdArb, { maxLength: 2 }),
  });

  const resolutionArb = fc.oneof(
    fc.record({
      by: fc.constant("creator" as const),
      alternativeIndex: fc.integer({ min: 0, max: 2 }),
      interruptId: fc.uuid(),
    }),
    fc.record({
      by: fc.constant("committee" as const),
      alternativeIndex: fc.integer({ min: 0, max: 2 }),
      decisionId: fc.uuid(),
    }),
  );

  const reportArb: fc.Arbitrary<LiteratureReport> = fc.record({
    brief: fc.record({
      requestText: textArb,
      creatorRole: fc.constantFrom("scientist" as const, "business" as const),
      constructName: textArb,
      checklist: fc.record({
        construct_definition: textArb,
        target_population: textArb,
        intended_dimensions: textArb,
        time_frame: textArb,
        context_of_use: textArb,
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
      interviewTurns: fc.integer({ min: 1, max: 50 }),
    }),
    framework: fc.record({
      definition: reportStatementArb,
      dimensions: fc.array(
        fc.record({
          id: textArb,
          name: textArb,
          definition: reportStatementArb,
          indicators: fc.array(fc.record({ id: textArb, description: reportStatementArb }), {
            minLength: 1,
            maxLength: 3,
          }),
        }),
        { minLength: 1, maxLength: 3 },
      ),
    }),
    existingScales: fc.array(
      fc.record({
        id: textArb,
        name: textArb,
        constructMeasured: textArb,
        workKey: workKeyArb,
        doi: fc.option(textArb),
        doiStatus: fc.constantFrom("verified" as const, "unverified" as const),
        crossrefTitle: fc.option(textArb),
        licenseStatus: fc.constant("unknown" as const),
        catalogScaleId: fc.option(fc.uuid()),
        match: fc.constantFrom("true" as const, "false" as const, "uncertain" as const),
      }),
      { maxLength: 3 },
    ),
    existingScaleGate: fc.record({
      asked: fc.boolean(),
      choice: fc.constantFrom("build_new" as const, null),
      interruptId: fc.option(fc.uuid()),
    }),
    orbitingConstructs: fc.array(
      fc.record({ id: textArb, name: textArb, definition: reportStatementArb }),
      { maxLength: 3 },
    ),
    theoryChoices: fc.array(
      fc.record({
        id: textArb,
        point: textArb,
        alternatives: fc.array(reportStatementArb, { minLength: 2, maxLength: 3 }),
        resolution: resolutionArb,
      }),
      { maxLength: 2 },
    ),
    works: fc.array(
      fc.record({
        workKey: workKeyArb,
        title: textArb,
        authors: fc.array(textArb, { maxLength: 3 }),
        year: fc.option(fc.integer({ min: 1000, max: 2100 })),
        doi: fc.option(fc.integer({ min: 1, max: 99 }).map((n) => `10.0000/test-only-${n}`)),
        containerTitle: fc.option(textArb),
        sourceTool: fc.constantFrom(
          "openalex_search_works" as const,
          "crossref_lookup_doi" as const,
          "semantic_scholar_search_papers" as const,
          "semantic_scholar_get_paper" as const,
        ),
      }),
      { maxLength: 4 },
    ),
  });

  /** Paths (key/index lists) of every plain object in the JSON value. */
  function objectPaths(value: unknown, path: (string | number)[] = []): (string | number)[][] {
    if (Array.isArray(value)) {
      return value.flatMap((v, i) => objectPaths(v, [...path, i]));
    }
    if (typeof value === "object" && value !== null) {
      return [
        path,
        ...Object.entries(value).flatMap(([k, v]) => objectPaths(v, [...path, k])),
      ];
    }
    return [];
  }

  it("Property 12: Literature_Report JSON round trip", () => {
    // Feature: literature-agent, Property 12: Literature_Report JSON round trip
    fc.assert(
      fc.property(reportArb, (report) => {
        const json = JSON.stringify(report);

        // Round trip: parse equals the original.
        const parsed = literatureReportSchema.parse(JSON.parse(json));
        expect(parsed).toEqual(report);

        // An unknown key at every object level fails parsing.
        const paths = objectPaths(report);
        expect(paths.length).toBeGreaterThan(0);
        for (const path of paths) {
          const copy = JSON.parse(json) as unknown;
          let target = copy as Record<string | number, unknown>;
          for (const step of path) target = target[step] as Record<string | number, unknown>;
          target["unknownKey"] = "fake extra"; // TEST ONLY
          const result = literatureReportSchema.safeParse(copy);
          expect(result.success, `unknown key accepted at ${JSON.stringify(path)}`).toBe(false);
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
