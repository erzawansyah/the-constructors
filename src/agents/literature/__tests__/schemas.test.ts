/** Validates: Requirements 4.4, 4.5, 9.6 */
import { describe, expect, it } from "vitest";
import {
  buildResearchRecord,
  draftModelOutputSchema,
  draftReportSchema,
  literatureReportSchema,
  parseEntry,
  type ResearchEntry,
} from "../schemas";
import { cited, fakeCall, fakeDraft, fakeWork } from "./fixtures";

const toolEntry = (
  seq: number,
  callNumber: number,
  workNumbers: number[],
): ResearchEntry => ({
  kind: "tool_call",
  seq,
  call: fakeCall(callNumber, {
    workKeys: workNumbers.map((n) => `w-${n}`),
  }),
  works: workNumbers.map((n) => fakeWork(n, { toolCallId: `t-${callNumber}` })),
});

const draftEntry = (seq: number): ResearchEntry => ({
  kind: "draft_report",
  seq,
  draft: draftReportSchema.parse({
    framework: {
      definition: cited("w-1"),
      dimensions: [
        {
          id: "d1",
          name: "Fake dimension",
          definition: cited("w-1"),
          indicators: [{ id: "d1.i1", description: cited("w-1") }],
        },
      ],
    },
    existing_scales: [],
    orbiting_constructs: [],
    theory_choices: [],
  }),
});

describe("buildResearchRecord", () => {
  it("indexes works, calls and the draft", () => {
    const record = buildResearchRecord([
      toolEntry(1, 1, [1, 2]),
      draftEntry(2),
    ]);
    expect([...record.works.keys()]).toEqual(["w-1", "w-2"]);
    expect([...record.toolCalls.keys()]).toEqual(["t-1"]);
    expect(record.draft).not.toBeNull();
  });

  it("rejects a duplicate Work_Key, naming the entry", () => {
    expect(() =>
      buildResearchRecord([toolEntry(1, 1, [1]), toolEntry(2, 2, [1])]),
    ).toThrow("Duplicate Work_Key w-1 in tool_call entry seq 2 (t-2)");
  });

  it("rejects a duplicate Tool_Call_Record id, naming the entry", () => {
    expect(() =>
      buildResearchRecord([toolEntry(1, 1, [1]), toolEntry(2, 1, [2])]),
    ).toThrow("Duplicate Tool_Call_Record id t-1 in tool_call entry seq 2 (t-1)");
  });

  it("rejects a second draft, naming the entry", () => {
    expect(() =>
      buildResearchRecord([draftEntry(1), draftEntry(2)]),
    ).toThrow("Second draft_report in draft_report entry seq 2");
  });
});

describe("parseEntry", () => {
  it("parses a well-formed row", () => {
    const entry = toolEntry(3, 1, [1]);
    expect(parseEntry({ seq: 3, kind: "tool_call", payload: entry })).toEqual(
      entry,
    );
  });

  it("names a malformed row", () => {
    expect(() =>
      parseEntry({ seq: 4, kind: "tool_call", payload: { kind: "tool_call", seq: 4 } }),
    ).toThrow("Malformed literature_research_entries row (seq 4, kind tool_call)");
  });

  it("names a row whose columns disagree with the payload", () => {
    expect(() =>
      parseEntry({ seq: 9, kind: "tool_call", payload: toolEntry(3, 1, [1]) }),
    ).toThrow("Malformed literature_research_entries row (seq 9, kind tool_call)");
  });

  it("rejects a non-object row", () => {
    expect(() => parseEntry(null)).toThrow("not an object");
  });
});

describe("existing_scales", () => {
  it("accepts an empty list in the model output and the stored draft", () => {
    const output = fakeDraft(cited("w-1", "w-2"));
    expect(output.existing_scales).toEqual([]);
    expect(draftModelOutputSchema.safeParse(output).success).toBe(true);
    expect(draftEntry(1).kind).toBe("draft_report");
  });
});

describe("literatureReportSchema licenseStatus", () => {
  const statement = {
    text: "Fake statement.",
    citations: ["w-1"],
    modelKnowledge: false,
    emptySearchBasis: [],
  };
  const report = (licenseStatus: string) => ({
    brief: {
      requestText: "Fake request",
      creatorRole: "scientist",
      constructName: "Fake construct",
      checklist: {
        construct_definition: "a",
        target_population: "b",
        intended_dimensions: "c",
        time_frame: "d",
        context_of_use: "e",
      },
      clinical: {
        classification: "non_clinical",
        gateChoice: null,
        constructSource: "request",
      },
      interviewTurns: 1,
    },
    framework: {
      definition: statement,
      dimensions: [
        {
          id: "d1",
          name: "Fake dimension",
          definition: statement,
          indicators: [{ id: "d1.i1", description: statement }],
        },
      ],
    },
    existingScales: [
      {
        id: "es1",
        name: "Fake scale",
        constructMeasured: "Fake construct",
        workKey: "w-1",
        doi: null,
        doiStatus: "unverified",
        crossrefTitle: null,
        licenseStatus,
        catalogScaleId: null,
        match: "uncertain",
      },
    ],
    existingScaleGate: { asked: false, choice: null, interruptId: null },
    orbitingConstructs: [],
    theoryChoices: [],
    works: [],
  });

  it("accepts licenseStatus unknown", () => {
    expect(literatureReportSchema.safeParse(report("unknown")).success).toBe(true);
  });

  it.each(["open", "restricted", ""])("rejects licenseStatus %j", (value) => {
    expect(literatureReportSchema.safeParse(report(value)).success).toBe(false);
  });
});
