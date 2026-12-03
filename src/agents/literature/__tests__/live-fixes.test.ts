/**
 * Unit tests for the live-run fixes (literature-agent Requirements 17 to 21):
 * mark validation, question order, one Work_Key per DOI, option labels and the
 * report fields. Fakes only; every value is TEST ONLY.
 */
import { describe, expect, it } from "vitest";

import { briefFollowingDecision, type DraftChoice } from "../brief-settled";
import { checkGrounding } from "../grounding";
import { buildReport } from "../report";
import {
  briefMarkProblem,
  buildResearchRecord,
  committeeDecisionSchema,
  draftModelOutputSchema,
  literatureReportSchema,
  optionIndexOfLabel,
  optionLabel,
  type DraftModelOutput,
  type DraftReport,
} from "../schemas";
import { planTheory } from "../theory";
import { canonicalWorkKeys, remapCitations } from "../works-merge";
import { cited, fakeCall, fakeDraft, fakeWork } from "./fixtures";

const alt = (follows: boolean, ...keys: string[]) => ({
  ...cited(...keys),
  follows_brief: follows,
});

function outputWith(
  choice: DraftModelOutput["theory_choices"][number],
): DraftModelOutput {
  return { ...fakeDraft(cited("w-1")), theory_choices: [choice] };
}

describe("brief marks are validated by code (Requirement 17.4)", () => {
  it("accepts a marked choice with exactly one following alternative", () => {
    const result = draftModelOutputSchema.safeParse(
      outputWith({
        point: "TEST ONLY point",
        brief_field: "time_frame",
        alternatives: [alt(true, "w-1"), alt(false, "w-2")],
      }),
    );
    expect(result.success).toBe(true);
  });

  it("accepts an unmarked choice with no following alternative", () => {
    const result = draftModelOutputSchema.safeParse(
      outputWith({
        point: "TEST ONLY point",
        brief_field: null,
        alternatives: [alt(false, "w-1"), alt(false, "w-2")],
      }),
    );
    expect(result.success).toBe(true);
  });

  it.each([
    ["no following alternative", "time_frame", [false, false]],
    ["two following alternatives", "time_frame", [true, true]],
    ["a following alternative without a field", null, [true, false]],
  ] as const)("rejects %s", (_name, field, flags) => {
    const result = draftModelOutputSchema.safeParse(
      outputWith({
        point: "TEST ONLY point",
        brief_field: field,
        alternatives: flags.map((f) => alt(f, "w-1")),
      }),
    );
    expect(result.success).toBe(false);
    expect(briefMarkProblem({
      brief_field: field,
      alternatives: flags.map((f) => ({ follows_brief: f })),
    })).not.toBeNull();
  });

  it("rejects a field that is not a checklist key", () => {
    const result = draftModelOutputSchema.safeParse(
      outputWith({
        point: "TEST ONLY point",
        brief_field: "not_a_field" as never,
        alternatives: [alt(true, "w-1"), alt(false, "w-2")],
      }),
    );
    expect(result.success).toBe(false);
  });
});

describe("planTheory asks departing choices first (Requirement 17.6, 17.7)", () => {
  const base = {
    choiceIds: ["tc1", "tc2", "tc3", "tc4", "tc5"],
    answered: new Set<string>(),
    committee: new Set<string>(),
  };

  it("Business: tc5 departs, so a bound of two asks tc5 and then tc1", () => {
    // The live Business run asked tc1 and tc2 and left tc5 to the committee.
    const keyChecks = new Map(
      base.choiceIds.map((id) => [id, "true" as const]),
    );
    const priority = new Set(["tc5"]);
    const first = planTheory({
      ...base, role: "business", keyChecks, asked: 0, bound: 2, priority,
    });
    expect(first).toEqual({ kind: "ask", id: "tc5" });
    const second = planTheory({
      ...base,
      role: "business",
      keyChecks,
      answered: new Set(["tc5"]),
      asked: 1,
      bound: 2,
      priority,
    });
    expect(second).toEqual({ kind: "ask", id: "tc1" });
  });

  it("Business: a departing choice that is not a key decision is not asked", () => {
    const keyChecks = new Map([
      ["tc1", "true" as const],
      ["tc2", "false" as const],
      ["tc3", "false" as const],
      ["tc4", "false" as const],
      ["tc5", "false" as const],
    ]);
    const step = planTheory({
      ...base, role: "business", keyChecks, asked: 0, bound: 2, priority: new Set(["tc5"]),
    });
    expect(step).toEqual({ kind: "ask", id: "tc1" });
  });

  it("without a priority set the order is the draft order, as before", () => {
    const step = planTheory({
      ...base, role: "scientist", keyChecks: new Map(), asked: 0, bound: 2,
    });
    expect(step).toEqual({ kind: "ask", id: "tc1" });
  });
});

describe("one Work_Key per DOI (Requirement 18)", () => {
  it("merges Works whose DOIs differ only in case and resolver prefix", () => {
    // The live runs: w-1 and w-42 (one DOI), w-1 and w-13 (one DOI from two tools).
    const works = [
      fakeWork(1, { doi: "10.0000/test-only-a", rawDoi: "10.0000/test-only-a" }),
      fakeWork(2, { doi: null, rawDoi: "https://doi.org/10.0000/TEST-ONLY-A" }),
      fakeWork(3, { doi: null, rawDoi: null }),
    ];
    const canonical = canonicalWorkKeys(works);
    expect(canonical.get("w-2")).toBe("w-1");
    expect(canonical.get("w-3")).toBe("w-3");
  });

  it("rewrites citations and the scale work key and drops the repeat", () => {
    const works = [fakeWork(1, { doi: "10.0000/test-only-a" }), fakeWork(2, { doi: "10.0000/test-only-a" })];
    const draft: DraftModelOutput = {
      ...fakeDraft(cited("w-2", "w-1")),
      existing_scales: [
        { name: "TEST ONLY scale", construct_measured: "TEST ONLY construct", work_key: "w-2" },
      ],
    };
    const out = remapCitations(draft, canonicalWorkKeys(works));
    expect(out.framework.definition.citations).toEqual(["w-1"]);
    expect(out.existing_scales[0].work_key).toBe("w-1");
  });

  it("a DOI that only the raw value carries still counts once toward the minimum", () => {
    const works = [
      fakeWork(1, { doi: "10.0000/test-only-a", rawDoi: "10.0000/TEST-ONLY-A" }),
      fakeWork(2, { doi: null, rawDoi: "https://doi.org/10.0000/test-only-a" }),
      fakeWork(3),
    ];
    const view = {
      works: new Map(works.map((w) => [w.workKey, w])),
      toolCalls: new Map([["t-1", fakeCall(1)]]),
    };
    const issues = checkGrounding(fakeDraft(cited("w-1", "w-2")), view, 2).filter(
      (i) => "statement" in i && i.statement === "framework.definition",
    );
    expect(issues).toEqual([
      { kind: "too_few_citations", statement: "framework.definition", distinct: 1 },
    ]);
    expect(
      checkGrounding(fakeDraft(cited("w-1", "w-3")), view, 2).filter(
        (i) => "statement" in i && i.statement === "framework.definition",
      ),
    ).toEqual([]);
  });

  it("a Crossref lookup may reuse a Work_Key; a search may not", () => {
    const search = {
      kind: "tool_call" as const,
      seq: 1,
      call: fakeCall(1, { workKeys: ["w-1"] }),
      works: [fakeWork(1, { doi: "10.0000/test-only-a" })],
    };
    const crossref = {
      kind: "tool_call" as const,
      seq: 2,
      call: fakeCall(2, { tool: "crossref_lookup_doi", workKeys: ["w-1"] }),
      works: [fakeWork(1, { toolCallId: "t-2", sourceTool: "crossref_lookup_doi", doi: "10.0000/test-only-a" })],
    };
    const record = buildResearchRecord([search, crossref]);
    expect(record.works.size).toBe(1);
    expect(record.works.get("w-1")?.toolCallId).toBe("t-1");

    const second = { ...crossref, call: fakeCall(2, { workKeys: ["w-1"] }) };
    expect(() => buildResearchRecord([search, second])).toThrow(/Duplicate Work_Key w-1/);
    const other = {
      ...crossref,
      works: [fakeWork(1, { toolCallId: "t-2", sourceTool: "crossref_lookup_doi", doi: "10.0000/test-only-b" })],
    };
    expect(() => buildResearchRecord([search, other])).toThrow(/Duplicate Work_Key w-1/);
  });
});

describe("option labels (Requirement 20.3)", () => {
  it("labels run A, B, ... Z, AA", () => {
    expect([0, 1, 25, 26, 27].map(optionLabel)).toEqual(["A", "B", "Z", "AA", "AB"]);
    expect(optionIndexOfLabel("B", 3)).toBe(1);
    expect(optionIndexOfLabel("D", 3)).toBe(-1);
  });

  it("the committee schema accepts a label of the choice and rejects any other text", () => {
    const schema = committeeDecisionSchema(3);
    expect(schema.safeParse({ option: "C", rationale: "TEST ONLY" }).success).toBe(true);
    expect(schema.safeParse({ option: "D", rationale: "TEST ONLY" }).success).toBe(false);
    expect(schema.safeParse({ option: 1, rationale: "TEST ONLY" }).success).toBe(false);
    expect(schema.safeParse({ alternative_index: 1, rationale: "TEST ONLY" }).success).toBe(false);
  });
});

describe("code decision for a brief-settled choice (Requirement 19)", () => {
  const choice: DraftChoice = {
    id: "tc5",
    point: "TEST ONLY time frame",
    brief_field: "time_frame",
    alternatives: [
      { ...cited("w-1"), follows_brief: true },
      { ...cited("w-2", "w-3"), follows_brief: false },
    ],
  };

  it("follows the brief and names the works that point away", () => {
    const decided = briefFollowingDecision(choice, new Map());
    expect(decided.alternativeIndex).toBe(0);
    expect(decided.rationale).toContain("interview brief");
    expect(decided.rationale).toContain("time_frame");
    expect(decided.rationale).toContain("w-2, w-3");
  });

  it("says so when no work points away", () => {
    const quiet: DraftChoice = {
      ...choice,
      alternatives: [
        { ...cited("w-1"), follows_brief: true },
        { ...cited("w-1"), follows_brief: false },
      ],
    };
    expect(briefFollowingDecision(quiet, new Map()).rationale).toContain(
      "No cited work points to another alternative",
    );
  });

  it("refuses a choice that is not brief-settled", () => {
    expect(() =>
      briefFollowingDecision({ ...choice, brief_field: null }, new Map()),
    ).toThrow(/not brief-settled/);
  });
});

describe("report fields stay optional (design: Live-run fixes)", () => {
  const draft: DraftReport = {
    framework: fakeDraft(cited("w-1")).framework as never,
    existing_scales: [],
    orbiting_constructs: [],
    theory_choices: [],
  };

  it("a report without the new fields still parses", () => {
    const record = buildResearchRecord([
      { kind: "tool_call", seq: 1, call: fakeCall(1, { workKeys: ["w-1"] }), works: [fakeWork(1)] },
    ]);
    const legacyDraft: DraftReport = {
      ...draft,
      framework: {
        definition: cited("w-1"),
        dimensions: [
          {
            id: "d1",
            name: "TEST ONLY",
            definition: cited("w-1"),
            indicators: [{ id: "d1.i1", description: cited("w-1") }],
          },
        ],
      },
      theory_choices: [
        { id: "tc1", point: "TEST ONLY", alternatives: [cited("w-1"), cited("w-1")] },
      ],
    };
    const report = buildReport({
      brief: {
        requestText: "TEST ONLY", creatorRole: "scientist", constructName: "TEST ONLY",
        checklist: {
          construct_definition: "x", target_population: "x", intended_dimensions: "x",
          time_frame: "x", context_of_use: "x",
        },
        clinical: { classification: "non_clinical", gateChoice: null, constructSource: "request" },
        interviewTurns: 1,
      },
      record,
      draft: legacyDraft,
      gate: { asked: false, choice: null, interruptId: null },
      catalogScaleIds: new Map(),
      resolutions: new Map([
        ["tc1", { by: "committee", alternativeIndex: 0, decisionId: "00000000-0000-4000-8000-000000000001" }],
      ]),
    });
    expect(report.theoryChoices[0]).not.toHaveProperty("briefField");
    expect(report.theoryChoices[0].resolution).toEqual({
      by: "committee",
      alternativeIndex: 0,
      decisionId: "00000000-0000-4000-8000-000000000001",
    });
    expect(literatureReportSchema.safeParse(report).success).toBe(true);
  });
});
