/**
 * Property test for the Research_Store (literature-agent task 9.5).
 *
 * Feature: literature-agent, Property 19: Research_Record round trip
 * **Validates: Requirements 11.7**
 *
 * Arbitrary names verified against the installed fast-check 4.11.0
 * `lib/cjs/fast-check.d.ts`: fc.assert, fc.property, fc.asyncProperty,
 * fc.record, fc.array, fc.dictionary, fc.integer, fc.constantFrom,
 * fc.boolean, fc.string, fc.option, fc.constantFrom, fc.tuple.
 *
 * Fixtures are TEST ONLY: fake titles, authors and DOIs (fake registrant
 * prefix "10." + "0000"), the fake builders of ./fixtures. The fake Supabase
 * client below is TEST ONLY and records rows in memory. Seed: fixed at
 * 20260101 (TEST ONLY), the seed constant of the other property tests.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MemoryResearchStore,
  SupabaseResearchStore,
  type ResearchStore,
  type ResearchStoreClient,
} from "../research-store";
import {
  buildResearchRecord,
  parseEntry,
  serializeEntry,
  type DraftReport,
  type ResearchEntry,
  type Statement,
} from "../schemas";
import { fakeCall, fakeWork } from "./fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY
const RUN_ID = "run-fake-1"; // TEST ONLY

const textArb = fc.string({ minLength: 1 });
const answerArb = fc.constantFrom("true", "false", "uncertain" as const);
const workKeyArb = fc.integer({ min: 1, max: 20 }).map((n) => `w-${n}`);
const callIdArb = fc.integer({ min: 1, max: 20 }).map((n) => `t-${n}`);

const statementArb: fc.Arbitrary<Statement> = fc.record({
  text: textArb,
  citations: fc.array(workKeyArb, { maxLength: 3 }),
  model_knowledge: fc.boolean(),
  empty_search_basis: fc.array(callIdArb, { maxLength: 2 }),
});

const draftArb: fc.Arbitrary<DraftReport> = fc
  .record({
    definition: statementArb,
    dimensions: fc.array(
      fc.record({
        name: textArb,
        definition: statementArb,
        indicators: fc.array(statementArb, { minLength: 1, maxLength: 2 }),
      }),
      { minLength: 1, maxLength: 2 },
    ),
    scales: fc.array(
      fc.record({ name: textArb, construct: textArb, key: workKeyArb }),
      { maxLength: 2 },
    ),
    orbiting: fc.array(fc.record({ name: textArb, definition: statementArb }), {
      maxLength: 2,
    }),
    choices: fc.array(
      fc.record({
        point: textArb,
        alternatives: fc.array(statementArb, { minLength: 2, maxLength: 3 }),
      }),
      { maxLength: 2 },
    ),
  })
  .map((d) => ({
    framework: {
      definition: d.definition,
      dimensions: d.dimensions.map((dim, i) => ({
        id: `d${i + 1}`,
        name: dim.name,
        definition: dim.definition,
        indicators: dim.indicators.map((description, j) => ({
          id: `d${i + 1}.i${j + 1}`,
          description,
        })),
      })),
    },
    existing_scales: d.scales.map((s, i) => ({
      id: `es${i + 1}`,
      name: s.name,
      construct_measured: s.construct,
      work_key: s.key,
    })),
    orbiting_constructs: d.orbiting,
    theory_choices: d.choices.map((c, i) => ({
      id: `tc${i + 1}`,
      point: c.point,
      alternatives: c.alternatives,
    })),
  }));

const callSpecArb = fc.record({
  tool: fc.constantFrom(
    "openalex_search_works",
    "crossref_lookup_doi",
    "semantic_scholar_search_papers",
    "semantic_scholar_get_paper",
  ),
  initiatedBy: fc.constantFrom("model", "code"),
  arguments: fc.option(
    fc.dictionary(fc.constantFrom("query", "filter", "id"), fc.string()),
  ),
  startedMs: fc.integer({ min: 0, max: 4_000_000_000_000 }),
  durationMs: fc.integer({ min: 0, max: 100_000 }),
  outcome: fc.constantFrom("ok", "not_found", "error"),
  httpStatus: fc.option(fc.integer({ min: 100, max: 599 })),
  errorCode: fc.option(
    fc.constantFrom(
      "invalid_arguments",
      "base_url_unset",
      "timeout",
      "network",
      "http_status",
      "rate_limited",
      "invalid_body",
    ),
  ),
  droppedResults: fc.integer({ min: 0, max: 5 }),
  works: fc.array(
    fc.record({
      title: textArb,
      authors: fc.array(textArb, { maxLength: 3 }),
      year: fc.option(fc.integer({ min: 1000, max: 2100 })),
      hasDoi: fc.boolean(),
      abstract: fc.option(fc.string()),
      container: fc.option(fc.string()),
    }),
    { maxLength: 3 },
  ),
});

/** A list of entries valid for buildResearchRecord, ascending by seq, plus an insertion order. */
const entriesArb: fc.Arbitrary<{
  entries: ResearchEntry[];
  order: number[];
}> = fc
  .record({
    calls: fc.array(callSpecArb, { maxLength: 4 }),
    draft: fc.option(draftArb),
    scaleAnswers: fc.array(answerArb, { maxLength: 3 }),
    keyAnswers: fc.array(answerArb, { maxLength: 3 }),
    keys: fc.array(fc.integer(), { minLength: 12, maxLength: 12 }),
  })
  .map((p) => {
    const entries: ResearchEntry[] = [];
    let workN = 0;
    let seq = 0;
    p.calls.forEach((spec, i) => {
      const id = i + 1;
      const works = spec.works.map((w) => {
        workN += 1;
        return fakeWork(workN, {
          toolCallId: `t-${id}`,
          title: w.title,
          authors: w.authors,
          year: w.year,
          doi: w.hasDoi ? `10.0000/fake.${workN}` : null,
          rawDoi: w.hasDoi ? `10.0000/FAKE.${workN}` : null,
          abstract: w.abstract,
          containerTitle: w.container,
        });
      });
      entries.push({
        kind: "tool_call",
        seq: (seq += 1),
        call: fakeCall(id, {
          tool: spec.tool,
          initiatedBy: spec.initiatedBy,
          arguments: spec.arguments,
          startedAt: new Date(spec.startedMs).toISOString(),
          durationMs: spec.durationMs,
          outcome: spec.outcome,
          httpStatus: spec.httpStatus,
          errorCode: spec.errorCode,
          workKeys: works.map((w) => w.workKey),
          droppedResults: spec.droppedResults,
        }),
        works,
      });
    });
    if (p.draft !== null) {
      entries.push({ kind: "draft_report", seq: (seq += 1), draft: p.draft });
    }
    p.scaleAnswers.forEach((answer, i) => {
      entries.push({
        kind: "scale_match",
        seq: (seq += 1),
        entryId: `es${i + 1}`,
        answer,
      });
    });
    p.keyAnswers.forEach((answer, i) => {
      entries.push({
        kind: "key_decision_check",
        seq: (seq += 1),
        theoryChoiceId: `tc${i + 1}`,
        answer,
      });
    });
    const order = entries
      .map((_, i) => i)
      .sort((a, b) => p.keys[a % 12]! - p.keys[b % 12]! || a - b);
    return { entries, order };
  });

/** TEST ONLY in-memory stand-in for the slice of supabase-js the store uses. */
interface Row {
  run_id: string;
  stage_result_id: string | null;
  seq: number;
  kind: string;
  subject: string | null;
  payload: unknown;
}

function fakeClient(rows: Row[]): ResearchStoreClient {
  return {
    from: () => ({
      insert: async (row: Row) => {
        rows.push(structuredClone(row));
        return { error: null };
      },
      select: () => ({
        eq: (_column: string, value: string) => ({
          order: (column: string) => ({
            range: async (from: number, to: number) => ({
            data: rows
              .filter((r) => r.run_id === value)
              .sort(
                (a, b) =>
                  (a as unknown as Record<string, number>)[column]! -
                  (b as unknown as Record<string, number>)[column]!,
              )
              .map((r) => ({
                seq: r.seq,
                kind: r.kind,
                payload: structuredClone(r.payload),
              }))
              .slice(from, to + 1),
            error: null,
          }),
          }),
        }),
      }),
    }),
  } as unknown as ResearchStoreClient;
}

async function writeAll(
  store: ResearchStore,
  entries: ResearchEntry[],
  order: number[],
): Promise<void> {
  for (const index of order) {
    const e = entries[index]!;
    switch (e.kind) {
      case "tool_call":
        await store.appendToolCall(RUN_ID, null, e);
        break;
      case "draft_report":
        await store.saveDraft(RUN_ID, null, e.draft, e.seq);
        break;
      case "scale_match":
        await store.saveScaleMatch(RUN_ID, null, e, e.seq);
        break;
      case "key_decision_check":
        await store.saveKeyDecisionCheck(RUN_ID, null, e, e.seq);
        break;
    }
  }
}

describe("Property 19: Research_Record round trip", () => {
  it("serializeEntry then parseEntry returns a deep-equal entry", () => {
    fc.assert(
      fc.property(entriesArb, ({ entries }) => {
        for (const e of entries) {
          const back = parseEntry({
            seq: e.seq,
            kind: e.kind,
            payload: serializeEntry(e),
          });
          expect(back).toEqual(e);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  it("MemoryResearchStore returns the entries in seq order, deep-equal, with an equal record", async () => {
    await fc.assert(
      fc.asyncProperty(entriesArb, async ({ entries, order }) => {
        const store = new MemoryResearchStore();
        await writeAll(store, entries, order);
        const loaded = await store.load(RUN_ID);
        expect(loaded.entries).toEqual(entries);
        expect(buildResearchRecord(loaded.entries)).toEqual(
          buildResearchRecord(entries),
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });

  it("SupabaseResearchStore row mapping with a fake client returns the entries in seq order, deep-equal, with an equal record", async () => {
    await fc.assert(
      fc.asyncProperty(entriesArb, async ({ entries, order }) => {
        const rows: Row[] = [];
        const store = new SupabaseResearchStore(fakeClient(rows));
        await writeAll(store, entries, order);
        expect(rows).toHaveLength(entries.length);
        const loaded = await store.load(RUN_ID);
        expect(loaded.entries).toEqual(entries);
        expect(buildResearchRecord(loaded.entries)).toEqual(
          buildResearchRecord(entries),
        );
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
