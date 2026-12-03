/**
 * Property tests for DOI verification and the catalog write rules
 * (literature-agent task 7.5 adds Property 13; later tasks add more here).
 *
 * Arbitrary names verified against the installed fast-check 4.11.0
 * `lib/cjs/fast-check.d.ts`: fc.assert, fc.property, fc.record, fc.array,
 * fc.constantFrom, fc.integer, fc.boolean, fc.oneof, fc.string.
 *
 * Fixtures are TEST ONLY: titles, authors and names are obviously fake, and
 * every DOI is built on the fake registrant prefix "10." + "0" (never a real
 * DOI). Seed: fixed at 20260101 (TEST ONLY), the seed constant of the property
 * tests in src/agents/__tests__/.
 *
 * **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { doiStatusOf, plannedDoiLookups } from "../verification";
import { buildReport, type TheoryResolution } from "../report";
import { MemoryCatalogWriter, type CatalogEntryInput } from "../catalog-writer";
import {
  buildResearchRecord,
  type DraftReport,
  type LiteratureReport,
  type ResearchEntry,
  type ResearchRecord,
  type Statement,
  type ToolCallRecord,
  type Work,
} from "../schemas";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const SUFFIXES = 6; // TEST ONLY: DOI suffix numbers 1..6, small so entries collide

const coreOf = (n: number): string => "10." + "0" + "/test-only-" + String(n); // TEST ONLY registrant

type Kind = "none" | "doi" | "raw_only" | "junk";
type Lookup = "absent" | "ok" | "not_found" | "error";

const workSpecArb = fc.record({
  kind: fc.constantFrom<Kind>("none", "doi", "raw_only", "junk"),
  suffix: fc.integer({ min: 1, max: SUFFIXES }),
  upper: fc.boolean(),
});
type WorkSpec = { kind: Kind; suffix: number; upper: boolean };

const lookupArb = fc.record({
  outcome: fc.constantFrom<Lookup>("absent", "ok", "not_found", "error"),
  decoy: fc.boolean(), // a search tool also returned this DOI
  initiatedBy: fc.constantFrom<"model" | "code">("model", "code"),
});

/** Model-written text, sometimes shaped like a verdict or a DOI. */
const textArb = fc.oneof(
  fc.string(),
  fc.constantFrom("verified", "doi:" + coreOf(1), "crossref ok " + coreOf(2)),
);

const scenarioArb = fc.record({
  works: fc.array(workSpecArb, { minLength: 1, maxLength: 5 }),
  // index == works.length names a Work_Key that is not in the record
  entries: fc.array(fc.integer({ min: 0, max: 5 }), { maxLength: 6 }),
  lookups: fc.array(lookupArb, { minLength: SUFFIXES, maxLength: SUFFIXES }),
  textA: textArb,
  textB: textArb,
  planOutcomes: fc.array(
    fc.constantFrom<"ok" | "not_found">("ok", "not_found"),
    {
      minLength: SUFFIXES,
      maxLength: SUFFIXES,
    },
  ),
});

/** Effective Normalized_DOI the tool gave a Work spec, or null. */
function effectiveDoi(spec: WorkSpec): string | null {
  return spec.kind === "doi" || spec.kind === "raw_only"
    ? coreOf(spec.suffix)
    : null;
}

function makeWork(
  n: number,
  call: number,
  tool: Work["sourceTool"],
  doi: string | null,
  rawDoi: string | null,
): Work {
  return {
    workKey: `w-${n}`,
    toolCallId: `t-${call}`,
    sourceTool: tool,
    sourceId: `TEST ONLY source ${n}`,
    title: `TEST ONLY work ${n}`,
    authors: [`TEST ONLY Author ${n}`],
    year: null,
    doi,
    rawDoi,
    containerTitle: null,
    abstract: null,
  };
}

function poolWork(n: number, call: number, spec: WorkSpec): Work {
  const core = coreOf(spec.suffix);
  const shown = spec.upper ? core.toUpperCase() : core;
  switch (spec.kind) {
    case "none":
      return makeWork(n, call, "openalex_search_works", null, null);
    case "doi":
      return makeWork(
        n,
        call,
        "openalex_search_works",
        core,
        "https://doi.org/" + shown,
      );
    case "raw_only":
      return makeWork(n, call, "openalex_search_works", null, "doi:" + shown);
    case "junk":
      return makeWork(
        n,
        call,
        "openalex_search_works",
        null,
        `TEST ONLY not a doi ${spec.suffix}`,
      );
  }
}

function callRecord(
  call: number,
  tool: ToolCallRecord["tool"],
  outcome: ToolCallRecord["outcome"],
  args: Record<string, string> | null,
  initiatedBy: "model" | "code",
  works: Work[],
): ResearchEntry {
  return {
    kind: "tool_call",
    seq: call,
    call: {
      id: `t-${call}`,
      tool,
      initiatedBy,
      arguments: args,
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 0,
      outcome,
      httpStatus: outcome === "ok" ? 200 : outcome === "not_found" ? 404 : 500,
      errorCode: outcome === "error" ? "http_status" : null,
      workKeys: works.map((w) => w.workKey),
      droppedResults: 0,
    },
    works,
  };
}

const statement = (text: string): Statement => ({
  text,
  citations: [],
  model_knowledge: true,
  empty_search_basis: [],
});

/** A draft whose every model-written text derives from `text`. */
function makeDraft(
  text: string,
  entries: readonly number[],
  poolSize: number,
): DraftReport {
  const t = (label: string): string => `${label}: ${text}`;
  return {
    framework: {
      definition: statement(t("definition")),
      dimensions: [
        {
          id: "d1",
          name: t("dimension"),
          definition: statement(t("dimension definition")),
          indicators: [{ id: "d1.i1", description: statement(t("indicator")) }],
        },
      ],
    },
    existing_scales: entries.map((idx, i) => ({
      id: `es${i + 1}`,
      name: t(`scale ${i}`),
      construct_measured: t(`construct ${i}`),
      work_key: idx < poolSize ? `w-${idx + 1}` : "w-999",
    })),
    orbiting_constructs: [
      { name: t("orbit"), definition: statement(t("orbit definition")) },
    ],
    theory_choices: [
      {
        id: "tc1",
        point: t("point"),
        alternatives: [statement(t("alt a")), statement(t("alt b"))],
      },
    ],
  };
}

interface Built {
  entries: ResearchEntry[];
  nextCall: number;
  nextWork: number;
}

function buildEntries(s: {
  works: WorkSpec[];
  lookups: { outcome: Lookup; decoy: boolean; initiatedBy: "model" | "code" }[];
}): Built {
  const entries: ResearchEntry[] = [];
  let call = 1;
  let work = 1;
  const pool = s.works.map((spec, i) => poolWork(i + 1, call, spec));
  work += pool.length;
  entries.push(
    callRecord(
      call++,
      "openalex_search_works",
      "ok",
      { query: "TEST ONLY" },
      "model",
      pool,
    ),
  );
  s.lookups.forEach((l, i) => {
    const core = coreOf(i + 1);
    if (l.decoy) {
      const w = makeWork(
        work++,
        call,
        "semantic_scholar_search_papers",
        core,
        core,
      );
      entries.push(
        callRecord(
          call++,
          "semantic_scholar_search_papers",
          "ok",
          { query: "TEST ONLY" },
          "model",
          [w],
        ),
      );
    }
    if (l.outcome === "ok") {
      const w = makeWork(work++, call, "crossref_lookup_doi", core, core);
      entries.push(
        callRecord(
          call++,
          "crossref_lookup_doi",
          "ok",
          { doi: core },
          l.initiatedBy,
          [w],
        ),
      );
    } else if (l.outcome !== "absent") {
      entries.push(
        callRecord(
          call++,
          "crossref_lookup_doi",
          l.outcome,
          { doi: "doi:" + core.toUpperCase() },
          l.initiatedBy,
          [],
        ),
      );
    }
  });
  return { entries, nextCall: call, nextWork: work };
}

function withDraft(
  entries: readonly ResearchEntry[],
  draft: DraftReport,
): ResearchRecord {
  return buildResearchRecord([
    ...entries,
    { kind: "draft_report", seq: entries.length + 1, draft },
  ]);
}

describe("literature-agent Property 13", () => {
  // Feature: literature-agent, Property 13: DOI_Status comes from Crossref calls only
  it("DOI_Status comes from Crossref calls only", () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const built = buildEntries(s);
        const draftA = makeDraft(s.textA, s.entries, s.works.length);
        const draftB = makeDraft(s.textB, s.entries, s.works.length);
        const recordA = withDraft(built.entries, draftA);
        const recordB = withDraft(built.entries, draftB);

        const okSet = new Set<number>();
        const doneSet = new Set<number>();
        s.lookups.forEach((l, i) => {
          if (l.outcome === "ok") okSet.add(i + 1);
          if (l.outcome === "ok" || l.outcome === "not_found")
            doneSet.add(i + 1);
        });

        // Status per entry: verified exactly when a Crossref ok call holds the DOI.
        draftA.existing_scales.forEach((entry, i) => {
          const idx = s.entries[i] as number;
          const spec = s.works[idx]; // undefined: Work_Key not in the record
          const eff = spec === undefined ? null : effectiveDoi(spec);
          const result = doiStatusOf(entry, recordA);
          if (eff !== null && okSet.has(spec!.suffix)) {
            expect(result.status).toBe("verified");
            expect(result.doi).toBe(eff);
            expect(result.crossrefWork?.sourceTool).toBe("crossref_lookup_doi");
            expect(result.crossrefWork?.doi).toBe(eff);
          } else {
            expect(result.status).toBe("unverified");
            expect(result.crossrefWork).toBeNull();
            if (eff !== null) {
              expect(result.doi).toBe(eff); // the tool's DOI, unchanged
            } else if (spec === undefined || spec.kind === "none") {
              expect(result.doi).toBeNull(); // no DOI
            } else {
              expect(result.doi).toBe(`TEST ONLY not a doi ${spec.suffix}`); // raw kept
            }
          }
          // Replacing every model-written text changes nothing.
          expect(
            doiStatusOf(
              draftB.existing_scales[
                i
              ] as (typeof draftB.existing_scales)[number],
              recordB,
            ),
          ).toEqual(result);
        });

        // Planned lookups: distinct entry DOIs without a Crossref ok or not_found call.
        const expectedPlan: string[] = [];
        for (const idx of s.entries) {
          const spec = s.works[idx];
          const eff = spec === undefined ? null : effectiveDoi(spec);
          if (
            eff === null ||
            expectedPlan.includes(eff) ||
            doneSet.has(spec!.suffix)
          )
            continue;
          expectedPlan.push(eff);
        }
        const planned = plannedDoiLookups(draftA, recordA);
        expect(planned).toEqual(expectedPlan);
        expect(plannedDoiLookups(draftB, recordB)).toEqual(expectedPlan);

        // Run the planned lookups (ok or not_found); a second pass plans none.
        let call = built.nextCall;
        let work = built.nextWork;
        const more: ResearchEntry[] = [...built.entries];
        for (const doi of planned) {
          const suffix = Number(doi.slice(doi.lastIndexOf("-") + 1));
          if (s.planOutcomes[suffix - 1] === "ok") {
            const w = makeWork(work++, call, "crossref_lookup_doi", doi, doi);
            more.push(
              callRecord(call++, "crossref_lookup_doi", "ok", { doi }, "code", [
                w,
              ]),
            );
          } else {
            more.push(
              callRecord(
                call++,
                "crossref_lookup_doi",
                "not_found",
                { doi: "https://doi.org/" + doi.toUpperCase() },
                "code",
                [],
              ),
            );
          }
        }
        expect(plannedDoiLookups(draftA, withDraft(more, draftA))).toEqual([]);
        expect(plannedDoiLookups(draftB, withDraft(more, draftB))).toEqual([]);
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});

/**
 * Property 16 arbitraries, verified against fast-check 4.11.0 `fast-check.d.ts`:
 * fc.record, fc.array, fc.constantFrom, fc.integer, fc.string, fc.assert, fc.property.
 * Fixtures are TEST ONLY; every DOI is on the fake prefix of `coreOf`.
 */
type CatalogSpec = {
  status: "verified" | "unverified";
  suffix: number;
  name: string;
  constructName: string;
  citation: string;
  minute: number;
};

const catalogSpecArb = fc.record({
  status: fc.constantFrom<"verified" | "unverified">("verified", "unverified"),
  suffix: fc.integer({ min: 1, max: SUFFIXES }), // small range: DOIs repeat and are shared
  name: fc.string(),
  constructName: fc.string(),
  citation: fc.string(),
  minute: fc.integer({ min: 0, max: 59 }),
});

/** The catalog step: one upsert per verified entry, none for an unverified entry. */
async function runCatalogStep(
  writer: MemoryCatalogWriter,
  specs: readonly CatalogSpec[],
  runId: string,
): Promise<(string | null)[]> {
  const ids: (string | null)[] = [];
  for (const spec of specs) {
    if (spec.status !== "verified") {
      ids.push(null);
      continue;
    }
    const input: CatalogEntryInput = {
      runId,
      name: spec.name,
      constructName: spec.constructName,
      citation: spec.citation,
      normalizedDoi: coreOf(spec.suffix),
      verifiedAt: `2026-01-01T00:${String(spec.minute).padStart(2, "0")}:00.000Z`,
    };
    ids.push(await writer.upsertExternalScale(input));
  }
  return ids;
}

const withoutId = (
  rows: readonly { id: string }[],
): Record<string, unknown>[] => rows.map(({ id: _id, ...rest }) => rest);

describe("literature-agent Property 16", () => {
  // Feature: literature-agent, Property 16: The Catalog_Writer is idempotent
  it("The Catalog_Writer is idempotent", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(catalogSpecArb, { maxLength: 10 }),
        fc.array(catalogSpecArb, { maxLength: 10 }),
        async (specs, others) => {
          const once = new MemoryCatalogWriter();
          await runCatalogStep(once, specs, "TEST ONLY run");
          const twice = new MemoryCatalogWriter();
          const firstIds = await runCatalogStep(twice, specs, "TEST ONLY run");
          const afterFirst = structuredClone(twice.rows());
          const secondIds = await runCatalogStep(twice, specs, "TEST ONLY run");

          // Same set of external rows after one run or two (ids are random per writer).
          expect(withoutId(twice.rows())).toEqual(withoutId(once.rows()));
          // A second call returns the existing id and changes no column.
          expect(secondIds).toEqual(firstIds);
          expect(twice.rows()).toEqual(afterFirst);

          // Every row's DOI belongs to a verified entry; one row per DOI.
          const verifiedDois = new Set(
            specs
              .filter((s) => s.status === "verified")
              .map((s) => coreOf(s.suffix)),
          );
          expect(new Set(twice.rows().map((r) => r.doi))).toEqual(verifiedDois);
          expect(twice.rows().length).toBe(verifiedDois.size);

          // A later run with other texts for shared DOIs leaves existing rows unchanged.
          await runCatalogStep(twice, others, "TEST ONLY other run");
          const existing = new Map(afterFirst.map((r) => [r.doi, r]));
          for (const row of twice.rows()) {
            const before = existing.get(row.doi);
            if (before !== undefined) expect(row).toEqual(before);
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});

/**
 * Property 14 fixtures. Arbitraries verified against fast-check 4.11.0
 * `fast-check.d.ts`: fc.asyncProperty, fc.array, fc.record, fc.constantFrom,
 * fc.string (all already used above). Fixtures are TEST ONLY.
 */
const FAKE_BRIEF: LiteratureReport["brief"] = {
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
const FAKE_UUID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY

describe("literature-agent Property 14", () => {
  // Feature: literature-agent, Property 14: License status is always unknown and catalog ids follow verification
  it("License status is always unknown and catalog ids follow verification", async () => {
    await fc.assert(
      fc.asyncProperty(
        scenarioArb,
        fc.array(catalogSpecArb, { maxLength: 10 }), // arbitrary prior Catalog_Writer state
        fc.array(fc.string(), { maxLength: 3 }), // publication license values in tool bodies
        async (s, prior, licenseValues) => {
          const built = buildEntries(s);
          // Tool bodies carry publication license fields. The Work schema has no
          // such field, so they are added as extra properties; none may leave the client.
          const leaky = built.entries.map((e): ResearchEntry => {
            if (e.kind !== "tool_call") return e;
            return {
              ...e,
              works: e.works.map(
                (w) =>
                  ({
                    ...w,
                    license: licenseValues[0] ?? "open",
                    licenses: licenseValues,
                    licenseUrl: "https://example.test/TEST-ONLY-license",
                  }) as Work,
              ),
            };
          });
          const entryIdx = s.entries.map((i) => i % s.works.length);
          const draft = makeDraft(s.textA, entryIdx, s.works.length);
          const record = withDraft(leaky, draft);

          const writer = new MemoryCatalogWriter();
          await runCatalogStep(writer, prior, "TEST ONLY prior run");

          // The catalog step: one upsert per verified entry; a decoy id for the rest.
          const ids = new Map<string, string>();
          const statuses = new Map<string, "verified" | "unverified">();
          for (const entry of draft.existing_scales) {
            const result = doiStatusOf(entry, record);
            statuses.set(entry.id, result.status);
            if (result.status === "verified" && result.doi !== null) {
              ids.set(
                entry.id,
                await writer.upsertExternalScale({
                  runId: "TEST ONLY run",
                  name: entry.name,
                  constructName: entry.construct_measured,
                  citation: "TEST ONLY citation",
                  normalizedDoi: result.doi,
                  verifiedAt: "2026-01-01T00:00:00.000Z",
                }),
              );
            } else {
              ids.set(entry.id, FAKE_UUID); // must never reach the report
            }
          }

          const resolutions = new Map<string, TheoryResolution>(
            draft.theory_choices.map((t) => [
              t.id,
              { by: "creator", alternativeIndex: 0, interruptId: FAKE_UUID },
            ]),
          );
          const report = buildReport({
            brief: FAKE_BRIEF,
            record,
            draft,
            gate: { asked: false, choice: null, interruptId: null },
            catalogScaleIds: ids,
            resolutions,
          });

          // License_Status is `unknown` on every entry; no license field leaks.
          expect(report.existingScales.length).toBe(
            draft.existing_scales.length,
          );
          for (const e of report.existingScales) {
            expect(e.licenseStatus).toBe("unknown");
            const status = statuses.get(e.id);
            expect(e.doiStatus).toBe(status);
            // catalogScaleId is non-null exactly when the DOI_Status is verified.
            if (status === "verified") {
              expect(e.catalogScaleId).toBe(ids.get(e.id));
              expect(e.catalogScaleId).not.toBeNull();
              expect(e.catalogScaleId).not.toBe(FAKE_UUID);
            } else {
              expect(e.catalogScaleId).toBeNull();
            }
          }
          for (const w of report.works) {
            expect(Object.keys(w).sort()).toEqual(
              [
                "authors",
                "containerTitle",
                "doi",
                "sourceTool",
                "title",
                "workKey",
                "year",
              ].sort(),
            );
          }

          // Every row the writer holds: license unknown, no items.
          for (const row of writer.rows()) {
            expect(row.license_status).toBe("unknown");
            expect(row.items).toEqual([]);
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
