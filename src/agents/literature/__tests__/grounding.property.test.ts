/**
 * Property test for the Grounding_Check (literature-agent design, Property 10,
 * task 7.3).
 *
 * fast-check names verified against the installed fast-check 4.11.0
 * node_modules/fast-check/lib/fast-check.d.ts: fc.assert, fc.property,
 * fc.record, fc.array, fc.constantFrom, fc.oneof (weighted arbitraries as
 * `{ weight, arbitrary }`), fc.integer, fc.boolean, fc.tuple, Arbitrary.chain,
 * Arbitrary.map.
 *
 * Fixtures are TEST ONLY: titles, authors and DOIs are fake (DOIs are built on
 * the fake registrant prefix "10." + "0"). Citation minimums are TEST ONLY.
 * Seed: fixed at 20260101 (TEST ONLY), the seed of the existing property tests.
 *
 * The oracle below is written from the requirements, not from grounding.ts.
 *
 * **Validates: Requirements 4.4, 4.5, 4.7, 4.8, 4.9, 4.11, 4.12**
 */
import fc from "fast-check";
import { describe, it } from "vitest";
import { checkGrounding, type GroundingIssue } from "../grounding";
import { formatToolCallId, formatWorkKey } from "../ids";
import type {
  DraftModelOutput,
  Statement,
  ToolCallRecord,
  Work,
} from "../schemas";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY

type Tool = ToolCallRecord["tool"];
const TOOLS: readonly Tool[] = [
  "openalex_search_works",
  "crossref_lookup_doi",
  "semantic_scholar_search_papers",
  "semantic_scholar_get_paper",
];
const ORACLE_SEARCH_TOOLS: readonly string[] = [
  "openalex_search_works",
  "semantic_scholar_search_papers",
];

// ---------------------------------------------------------------------------
// Record generation
// ---------------------------------------------------------------------------

interface CallSpec {
  tool: Tool;
  outcome: "ok" | "not_found" | "error";
  /** One entry per returned Work: a fake DOI index (small pool, so duplicates occur) or null. */
  workDois: (number | null)[];
}

const callSpecArb: fc.Arbitrary<CallSpec> = fc.record({
  tool: fc.constantFrom(...TOOLS),
  outcome: fc.constantFrom("ok", "ok", "ok", "not_found", "error"),
  workDois: fc.array(fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 3 })), {
    maxLength: 3,
  }),
});

interface View {
  works: Map<string, Work>;
  toolCalls: Map<string, ToolCallRecord>;
}

function buildView(specs: readonly CallSpec[]): View {
  const works = new Map<string, Work>();
  const toolCalls = new Map<string, ToolCallRecord>();
  let w = 0;
  specs.forEach((spec, i) => {
    const id = formatToolCallId(i + 1);
    // A failed or not-found call returns no Works.
    const dois = spec.outcome === "ok" ? spec.workDois : [];
    const keys: string[] = [];
    for (const d of dois) {
      w += 1;
      const key = formatWorkKey(w);
      keys.push(key);
      const doi = d === null ? null : "10." + "0" + `/test-only-${d}`;
      works.set(key, {
        workKey: key,
        toolCallId: id,
        sourceTool: spec.tool,
        sourceId: `TEST ONLY source ${w}`,
        title: `TEST ONLY work ${w}`,
        authors: [`TEST ONLY Author ${w}`],
        year: null,
        doi,
        rawDoi: doi,
        containerTitle: null,
        abstract: null,
      });
    }
    toolCalls.set(id, {
      id,
      tool: spec.tool,
      initiatedBy: "model",
      arguments: null,
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 0,
      outcome: spec.outcome,
      httpStatus: null,
      errorCode: spec.outcome === "error" ? "network" : null,
      workKeys: keys,
      droppedResults: 0,
    });
  });
  return { works, toolCalls };
}

// ---------------------------------------------------------------------------
// Draft generation
// ---------------------------------------------------------------------------

const ABSENT_KEYS = ["w-100", "w-101", "w-102"]; // never in a record (<= 9 Works)
const ABSENT_IDS = ["t-100", "t-101"]; // never in a record (<= 6 calls)

function pick(present: readonly string[], absent: readonly string[]) {
  return present.length === 0
    ? fc.constantFrom(...absent)
    : fc.oneof(
        { weight: 3, arbitrary: fc.constantFrom(...present) },
        { weight: 1, arbitrary: fc.constantFrom(...absent) },
      );
}

function statementArb(view: View): fc.Arbitrary<Statement> {
  const workKeys = [...view.works.keys()];
  const callIds = [...view.toolCalls.keys()];
  const emptySearchIds = callIds.filter((id) => {
    const c = view.toolCalls.get(id);
    return (
      c !== undefined &&
      ORACLE_SEARCH_TOOLS.includes(c.tool) &&
      c.outcome === "ok" &&
      c.workKeys.length === 0
    );
  });
  const text = fc.constant("TEST ONLY statement");
  // Mostly grounded-looking cited statements.
  const cited = fc.record({
    text,
    citations: fc.array(pick(workKeys, ABSENT_KEYS), { maxLength: 4 }),
    model_knowledge: fc.constant(false),
    empty_search_basis: fc.constant<string[]>([]),
  });
  // Model-knowledge statements with a basis drawn from empty searches when any.
  const knowledge = fc.record({
    text,
    citations: fc.constant<string[]>([]),
    model_knowledge: fc.constant(true),
    empty_search_basis: fc.array(
      emptySearchIds.length > 0
        ? fc.oneof(
            { weight: 4, arbitrary: fc.constantFrom(...emptySearchIds) },
            { weight: 1, arbitrary: pick(callIds, ABSENT_IDS) },
          )
        : pick(callIds, ABSENT_IDS),
      { maxLength: 3 },
    ),
  });
  // Arbitrary mixtures, including flag mismatches.
  const mixed = fc.record({
    text,
    citations: fc.array(pick(workKeys, ABSENT_KEYS), { maxLength: 3 }),
    model_knowledge: fc.boolean(),
    empty_search_basis: fc.array(pick(callIds, ABSENT_IDS), { maxLength: 2 }),
  });
  return fc.oneof(
    { weight: 5, arbitrary: cited },
    { weight: 3, arbitrary: knowledge },
    { weight: 2, arbitrary: mixed },
  );
}

function draftArb(view: View): fc.Arbitrary<DraftModelOutput> {
  const st = statementArb(view);
  const workKeys = [...view.works.keys()];
  const name = fc.constant("TEST ONLY name");
  return fc.record({
    framework: fc.record({
      definition: st,
      dimensions: fc.array(
        fc.record({
          name,
          definition: st,
          indicators: fc.array(fc.record({ description: st }), {
            minLength: 1,
            maxLength: 2,
          }),
        }),
        { minLength: 1, maxLength: 3 },
      ),
    }),
    existing_scales: fc.array(
      fc.record({
        name,
        construct_measured: name,
        work_key: pick(workKeys, ABSENT_KEYS),
      }),
      { maxLength: 2 },
    ),
    orbiting_constructs: fc.array(fc.record({ name, definition: st }), {
      maxLength: 2,
    }),
    theory_choices: fc.array(
      fc.record({
        point: name,
        brief_field: fc.constant(null),
        alternatives: fc.array(
          st.map((a) => ({ ...a, follows_brief: false })),
          { minLength: 2, maxLength: 3 },
        ),
      }),
      { maxLength: 2 },
    ),
  });
}

const scenarioArb = fc
  .tuple(
    fc.array(callSpecArb, { minLength: 1, maxLength: 6 }),
    fc.integer({ min: 1, max: 4 }), // TEST ONLY citation minimum
  )
  .chain(([specs, minimum]) => {
    const view = buildView(specs);
    return draftArb(view).map((draft) => ({ view, draft, minimum }));
  });

// ---------------------------------------------------------------------------
// Independent oracle: the set of failing statement / entry paths
// ---------------------------------------------------------------------------

function oracle(
  draft: DraftModelOutput,
  view: View,
  minimum: number,
): Set<string> {
  const bad = new Set<string>();

  const identity = (key: string): string | undefined => {
    const w = view.works.get(key);
    if (w === undefined) return undefined;
    return w.doi !== null ? `D:${w.doi}` : `K:${key}`;
  };
  const returnedAny = (id: string): boolean => {
    const c = view.toolCalls.get(id);
    if (c !== undefined && c.workKeys.length > 0) return true;
    return [...view.works.values()].some((w) => w.toolCallId === id);
  };
  const basisOk = (id: string): boolean => {
    const c = view.toolCalls.get(id);
    return (
      c !== undefined &&
      ORACLE_SEARCH_TOOLS.includes(c.tool) &&
      c.outcome === "ok" &&
      !returnedAny(id)
    );
  };

  const statement = (s: Statement, path: string, need: number): void => {
    if (s.model_knowledge) {
      const ok =
        s.citations.length === 0 &&
        s.empty_search_basis.length > 0 &&
        s.empty_search_basis.every(basisOk);
      if (!ok) bad.add(path);
      return;
    }
    if (s.empty_search_basis.length > 0) {
      bad.add(path);
      return;
    }
    const ids = s.citations.map(identity);
    if (ids.some((x) => x === undefined)) {
      bad.add(path);
      return;
    }
    if (new Set(ids).size < Math.max(need, 1)) bad.add(path);
  };

  statement(draft.framework.definition, "framework.definition", minimum);
  draft.framework.dimensions.forEach((d, i) => {
    statement(d.definition, `framework.dimensions[${i}].definition`, minimum);
    d.indicators.forEach((ind, j) =>
      statement(
        ind.description,
        `framework.dimensions[${i}].indicators[${j}].description`,
        1,
      ),
    );
  });
  draft.orbiting_constructs.forEach((c, i) =>
    statement(c.definition, `orbiting_constructs[${i}].definition`, 1),
  );
  draft.theory_choices.forEach((t, i) =>
    t.alternatives.forEach((a, j) =>
      statement(a, `theory_choices[${i}].alternatives[${j}]`, 1),
    ),
  );
  draft.existing_scales.forEach((e, i) => {
    if (!view.works.has(e.work_key)) bad.add(`existing_scales[${i}]`);
  });
  return bad;
}

function flaggedPaths(issues: readonly GroundingIssue[]): Set<string> {
  const out = new Set<string>();
  for (const issue of issues) {
    out.add(
      issue.kind === "scale_work_unknown"
        ? `existing_scales[${issue.entry}]`
        : issue.statement,
    );
  }
  return out;
}

describe("Grounding_Check", () => {
  // Feature: literature-agent, Property 10: The Grounding_Check accepts exactly the grounded drafts
  it("accepts exactly the grounded drafts and flags exactly the ungrounded statements", () => {
    fc.assert(
      fc.property(scenarioArb, ({ view, draft, minimum }) => {
        const issues = checkGrounding(draft, view, minimum);
        const expected = oracle(draft, view, minimum);
        const actual = flaggedPaths(issues);
        const sameSet =
          expected.size === actual.size &&
          [...expected].every((p) => actual.has(p));
        return (issues.length === 0) === (expected.size === 0) && sameSet;
      }),
      { seed: SEED, numRuns: NUM_RUNS, verbose: true },
    );
  });
});
