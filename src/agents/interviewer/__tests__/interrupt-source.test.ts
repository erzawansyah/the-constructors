import { describe, expect, it } from "vitest";

import {
  SupabaseConversationSource,
  type InterruptsClient,
  type InterruptsQuery,
  type InterruptsQueryResult,
} from "../interrupt-source";

interface Calls {
  relation: string[];
  select: string[];
  ops: Array<[string, string, string?]>;
}

function fakeClient(result: InterruptsQueryResult): {
  client: InterruptsClient;
  calls: Calls;
} {
  const calls: Calls = { relation: [], select: [], ops: [] };
  const query: InterruptsQuery = {
    eq(column, value) {
      calls.ops.push(["eq", column, value]);
      return query;
    },
    order(column) {
      calls.ops.push(["order", column]);
      return query;
    },
    then(onfulfilled, onrejected) {
      return Promise.resolve(result).then(onfulfilled, onrejected);
    },
  };
  const client: InterruptsClient = {
    from(relation) {
      calls.relation.push(relation);
      return {
        select(columns) {
          calls.select.push(columns);
          return query;
        },
      };
    },
  };
  return { client, calls };
}

const row = {
  id: "i1",
  stage: "interviewer",
  question: "Q?",
  options: ["a", "b"],
  answer: "a",
  purpose: "interview_question:construct_definition",
  created_at: "2000-01-01T00:00:00Z",
  answered_at: "2000-01-01T00:01:00Z",
};

describe("SupabaseConversationSource", () => {
  it("filters only by run id and stage, ordered by created_at then id", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    await new SupabaseConversationSource(client).listInterviewerRows("run-1");
    expect(calls.relation).toEqual(["interrupts"]);
    expect(calls.ops).toEqual([
      ["eq", "run_id", "run-1"],
      ["eq", "stage", "interviewer"],
      ["order", "created_at"],
      ["order", "id"],
    ]);
  });

  it("maps columns to InterruptRow fields", async () => {
    const { client } = fakeClient({ data: [row], error: null });
    const rows = await new SupabaseConversationSource(
      client,
    ).listInterviewerRows("r");
    expect(rows).toEqual([
      {
        id: "i1",
        stage: "interviewer",
        question: "Q?",
        options: ["a", "b"],
        answer: "a",
        purpose: "interview_question:construct_definition",
        createdAt: "2000-01-01T00:00:00Z",
        answeredAt: "2000-01-01T00:01:00Z",
      },
    ]);
  });

  it("keeps a null answer as null and maps null data to no rows", async () => {
    const a = fakeClient({ data: [{ ...row, answer: null }], error: null });
    const rows = await new SupabaseConversationSource(
      a.client,
    ).listInterviewerRows("r");
    expect(rows[0]?.answer).toBeNull();
    const b = fakeClient({ data: null, error: null });
    expect(
      await new SupabaseConversationSource(b.client).listInterviewerRows("r"),
    ).toEqual([]);
  });

  it("throws naming the table on a query error", async () => {
    const { client } = fakeClient({ data: null, error: { message: "boom" } });
    await expect(
      new SupabaseConversationSource(client).listInterviewerRows("r"),
    ).rejects.toThrow(/interrupts.*boom/);
  });

  it("throws naming the table on a malformed row", async () => {
    const { client } = fakeClient({
      data: [{ ...row, question: 5 }],
      error: null,
    });
    await expect(
      new SupabaseConversationSource(client).listInterviewerRows("r"),
    ).rejects.toThrow(/Malformed row from table interrupts/);
  });
});
