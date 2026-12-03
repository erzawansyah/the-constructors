/** Validates: Requirements 4.4, 4.5, 4.8 */
import { describe, expect, it } from "vitest";
import {
  checkGrounding,
  reportIssues,
  type ResearchRecordView,
} from "../grounding";
import { cited, fakeCall, fakeDraft, fakeWork, modelKnowledge } from "./fixtures";

const works = [
  fakeWork(1, { toolCallId: "t-1" }),
  fakeWork(2, { toolCallId: "t-1" }),
  // Same Normalized_DOI as w-1, returned by another tool.
  fakeWork(3, {
    toolCallId: "t-5",
    sourceTool: "semantic_scholar_search_papers",
    doi: "10.0000/fake.1",
  }),
];

const calls = [
  fakeCall(1, { workKeys: ["w-1", "w-2"] }), // search, ok, returned Works
  fakeCall(2), // search, ok, no Works
  fakeCall(3, { tool: "crossref_lookup_doi" }), // not a search
  fakeCall(4, { outcome: "error", errorCode: "timeout", httpStatus: null }),
  fakeCall(5, { tool: "semantic_scholar_search_papers", workKeys: ["w-3"] }),
];

const record: ResearchRecordView = {
  works: new Map(works.map((w) => [w.workKey, w])),
  toolCalls: new Map(calls.map((c) => [c.id, c])),
};

function run(definition: ReturnType<typeof cited>) {
  const issues = checkGrounding(fakeDraft(definition), record, 2);
  const out: { path: (string | number)[]; message: string }[] = [];
  reportIssues(issues, {
    addIssue: (i) => out.push({ path: i.path, message: i.message }),
  });
  return out;
}

describe("checkGrounding", () => {
  it("accepts a grounded draft", () => {
    expect(run(cited("w-1", "w-2"))).toEqual([]);
  });

  it("accepts a model_knowledge statement whose basis is an ok search with no Works", () => {
    expect(run(modelKnowledge("t-2"))).toEqual([]);
  });

  it("reports an unknown Work_Key", () => {
    expect(run(cited("w-1", "w-99"))).toEqual([
      {
        path: ["framework", "definition"],
        message:
          "Statement framework.definition cites w-99, which is not a Work_Key of this run's research record. Cite only Work_Keys returned by the tools.",
      },
    ]);
  });

  it("reports a missing basis", () => {
    expect(run(modelKnowledge())).toEqual([
      {
        path: ["framework", "definition"],
        message:
          "Statement framework.definition is marked model_knowledge but names no search in empty_search_basis. Name the search calls that returned no Works, or cite a Work_Key.",
      },
    ]);
  });

  it.each([
    ["t-3", "is not a search call"],
    ["t-4", "did not end with outcome ok"],
    ["t-1", "returned one or more Works"],
    ["t-77", "is not a Tool_Call_Record of this run"],
  ])("reports basis %s: %s", (id, why) => {
    expect(run(modelKnowledge(id))).toEqual([
      {
        path: ["framework", "definition"],
        message: `Statement framework.definition names ${id} in empty_search_basis, which ${why}.`,
      },
    ]);
  });

  it("counts two Works with the same Normalized_DOI as one citation", () => {
    expect(run(cited("w-1", "w-3"))).toEqual([
      {
        path: ["framework", "definition"],
        message:
          "Statement framework.definition has 1 distinct cited publications, fewer than the required minimum. Cite more distinct Works or mark it model_knowledge with the searches that returned no Works.",
      },
    ]);
  });

  it("names the nested path of a failing dimension definition", () => {
    const draft = fakeDraft(cited("w-1", "w-2"), { definition: cited("w-1") });
    const issues = checkGrounding(draft, record, 2);
    expect(issues).toEqual([
      {
        kind: "too_few_citations",
        statement: "framework.dimensions[0].definition",
        distinct: 1,
      },
    ]);
  });
});
