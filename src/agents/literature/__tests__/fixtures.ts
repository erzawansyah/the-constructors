/** TEST ONLY fake fixtures for the literature stage. No real DOIs, titles or authors. */
import type {
  DraftModelOutput,
  Statement,
  ToolCallRecord,
  Work,
} from "../schemas";

export function fakeWork(n: number, overrides: Partial<Work> = {}): Work {
  return {
    workKey: `w-${n}`,
    toolCallId: "t-1",
    sourceTool: "openalex_search_works",
    sourceId: `fake-source-${n}`,
    title: `Fake title ${n}`,
    authors: [`Fakeauthor${n}`],
    year: 2000 + n,
    doi: `10.0000/fake.${n}`,
    rawDoi: `10.0000/FAKE.${n}`,
    containerTitle: `Fake Journal ${n}`,
    abstract: null,
    ...overrides,
  };
}

export function fakeCall(
  n: number,
  overrides: Partial<ToolCallRecord> = {},
): ToolCallRecord {
  return {
    id: `t-${n}`,
    tool: "openalex_search_works",
    initiatedBy: "model",
    arguments: { query: "fake query" },
    startedAt: "2030-01-01T00:00:00.000Z",
    durationMs: 10,
    outcome: "ok",
    httpStatus: 200,
    errorCode: null,
    workKeys: [],
    droppedResults: 0,
    ...overrides,
  };
}

export function cited(...citations: string[]): Statement {
  return {
    text: "Fake statement.",
    citations,
    model_knowledge: false,
    empty_search_basis: [],
  };
}

export function modelKnowledge(...basis: string[]): Statement {
  return {
    text: "Fake model knowledge statement.",
    citations: [],
    model_knowledge: true,
    empty_search_basis: basis,
  };
}

export function fakeDraft(
  definition: Statement,
  rest: Partial<DraftModelOutput["framework"]["dimensions"][number]> = {},
): DraftModelOutput {
  return {
    framework: {
      definition,
      dimensions: [
        {
          name: "Fake dimension",
          definition: cited("w-1", "w-2"),
          indicators: [{ description: cited("w-1") }],
          ...rest,
        },
      ],
    },
    existing_scales: [],
    orbiting_constructs: [],
    theory_choices: [],
  };
}
