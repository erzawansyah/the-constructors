/**
 * Unit tests for the Catalog_Writer, Decision_Writer and the literature
 * interrupt source (literature-agent tasks 12.9). Fake in-memory Supabase
 * clients; every value below is TEST ONLY.
 */
import { describe, expect, it } from "vitest";

import {
  MemoryCatalogWriter,
  SupabaseCatalogWriter,
  type CatalogEntryInput,
  type CatalogWriterClient,
} from "../catalog-writer";
import {
  MemoryDecisionWriter,
  SupabaseDecisionWriter,
  type CommitteeDecisionRow,
  type DecisionWriterClient,
} from "../decision-writer";
import {
  MemoryLiteratureInterruptSource,
  SupabaseLiteratureInterruptSource,
} from "../interrupt-source";
import type { InterruptsClient } from "../../interviewer/interrupt-source";

const RUN_ID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY

// ---------------------------------------------------------------- catalog

const ENTRY: CatalogEntryInput = {
  runId: RUN_ID,
  name: "Fake Scale",
  constructName: "Fake construct",
  citation: "Fakeauthor1. (2001). Fake title 1",
  normalizedDoi: "10.0000/fake.1",
  verifiedAt: "2030-01-01T00:00:00.000Z",
};

function fakeRpcClient(result: {
  data: unknown;
  error: { message: string } | null;
}) {
  const calls: { name: string; params: unknown }[] = [];
  const client = {
    rpc: async (name: string, params: unknown) => {
      calls.push({ name, params });
      return result;
    },
  } as unknown as CatalogWriterClient;
  return { client, calls };
}

describe("SupabaseCatalogWriter", () => {
  it("calls upsert_external_scale with exactly the six parameters and returns the id", async () => {
    const { client, calls } = fakeRpcClient({
      data: "scale-id-1",
      error: null,
    });
    const id = await new SupabaseCatalogWriter(client).upsertExternalScale(
      ENTRY,
    );
    expect(id).toBe("scale-id-1");
    expect(calls).toEqual([
      {
        name: "upsert_external_scale",
        params: {
          p_run_id: RUN_ID,
          p_name: "Fake Scale",
          p_construct_name: "Fake construct",
          p_citation: "Fakeauthor1. (2001). Fake title 1",
          p_doi: "10.0000/fake.1",
          p_verified_at: "2030-01-01T00:00:00.000Z",
        },
      },
    ]);
  });

  it("names public.scales and the cause on an RPC error", async () => {
    const { client } = fakeRpcClient({
      data: null,
      error: { message: "boom" },
    });
    await expect(
      new SupabaseCatalogWriter(client).upsertExternalScale(ENTRY),
    ).rejects.toThrow(
      "Writing public.scales through rpc upsert_external_scale failed for DOI 10.0000/fake.1: boom",
    );
  });

  it.each([null, "", 7])(
    "names public.scales when the RPC returns %j",
    async (data) => {
      const { client } = fakeRpcClient({ data, error: null });
      await expect(
        new SupabaseCatalogWriter(client).upsertExternalScale(ENTRY),
      ).rejects.toThrow(
        /public\.scales returned no scale id|on public\.scales returned no scale id/,
      );
    },
  );
});

describe("MemoryCatalogWriter", () => {
  it("returns the same id for the same DOI and writes the RPC row shape", async () => {
    const w = new MemoryCatalogWriter();
    const a = await w.upsertExternalScale(ENTRY);
    const b = await w.upsertExternalScale({ ...ENTRY, name: "Other" });
    expect(b).toBe(a);
    expect(w.rows()).toHaveLength(1);
    const row = w.rows()[0];
    expect(row.source_type).toBe("external");
    expect(row.status).toBe("draft");
    expect(row.license_status).toBe("unknown");
    expect(JSON.parse(row.verification_note)).toEqual({
      kind: "doi_verification",
      source: "crossref",
      doi: "10.0000/fake.1",
      verified_at: "2030-01-01T00:00:00.000Z",
      run_id: RUN_ID,
    });
  });

  it("rejects a DOI that is not in Normalized_DOI form, naming public.scales", async () => {
    await expect(
      new MemoryCatalogWriter().upsertExternalScale({
        ...ENTRY,
        normalizedDoi: "10.0000/FAKE.1",
      }),
    ).rejects.toThrow(/public\.scales check scales_external_doi_normalized/);
  });
});

// --------------------------------------------------------------- decisions

const DECISION: CommitteeDecisionRow = {
  runId: RUN_ID,
  theoryChoiceId: "tc1",
  alternativeIndex: 1,
  decision: "Fake chosen statement.",
  rationale: "Fake rationale.",
  details: {
    theory_choice_id: "tc1",
    alternative_index: 1,
    model_id: "test-only-fake-model",
    vendor: "test-only-vendor",
    temperature: 0.5, // TEST ONLY
    generation_settings: { maxTokens: 100 }, // TEST ONLY
    prompt_stage: "literature",
    prompt_version: "test-only-v1",
    stage_result_id: null,
  },
};

interface DecisionFake {
  client: DecisionWriterClient;
  inserts: { table: string; row: unknown }[];
  selects: {
    table: string;
    columns: string;
    eq: [string, unknown][];
    order: string[];
  }[];
}

function fakeDecisionClient(opts: {
  insertResult?: { data: unknown; error: { message: string } | null };
  selectResult?: { data: unknown; error: { message: string } | null };
}): DecisionFake {
  const inserts: DecisionFake["inserts"] = [];
  const selects: DecisionFake["selects"] = [];
  const client = {
    from: (table: string) => ({
      insert: (row: unknown) => {
        inserts.push({ table, row });
        return {
          select: () => ({
            single: async () =>
              opts.insertResult ?? { data: { id: "d-1" }, error: null },
          }),
        };
      },
      select: (columns: string) => {
        const rec = {
          table,
          columns,
          eq: [] as [string, unknown][],
          order: [] as string[],
        };
        selects.push(rec);
        const q = {
          eq(c: string, v: unknown) {
            rec.eq.push([c, v]);
            return q;
          },
          order(c: string) {
            rec.order.push(c);
            return q;
          },
          then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
            return Promise.resolve(
              opts.selectResult ?? { data: [], error: null },
            ).then(res, rej);
          },
        };
        return q;
      },
    }),
  } as unknown as DecisionWriterClient;
  return { client, inserts, selects };
}

describe("SupabaseDecisionWriter", () => {
  it("inserts stage literature with decision, rationale and the details keys", async () => {
    const fake = fakeDecisionClient({});
    const id = await new SupabaseDecisionWriter(fake.client).write(DECISION);
    expect(id).toBe("d-1");
    expect(fake.inserts).toHaveLength(1);
    expect(fake.inserts[0].table).toBe("agent_decisions");
    const row = fake.inserts[0].row as Record<string, unknown>;
    expect(row).toEqual({
      run_id: RUN_ID,
      stage: "literature",
      decision: "Fake chosen statement.",
      rationale: "Fake rationale.",
      details: DECISION.details,
    });
    expect(Object.keys(row.details as object).sort()).toEqual([
      "alternative_index",
      "generation_settings",
      "model_id",
      "prompt_stage",
      "prompt_version",
      "stage_result_id",
      "temperature",
      "theory_choice_id",
      "vendor",
    ]);
  });

  it("names public.agent_decisions on an insert error", async () => {
    const fake = fakeDecisionClient({
      insertResult: { data: null, error: { message: "boom" } },
    });
    await expect(
      new SupabaseDecisionWriter(fake.client).write(DECISION),
    ).rejects.toThrow(
      "Writing public.agent_decisions row for tc1 failed: boom",
    );
  });

  it("names public.agent_decisions when no id comes back", async () => {
    const fake = fakeDecisionClient({
      insertResult: { data: {}, error: null },
    });
    await expect(
      new SupabaseDecisionWriter(fake.client).write(DECISION),
    ).rejects.toThrow(/public\.agent_decisions row for tc1 returned no id/);
  });

  it("finds decisions filtered by run id and stage literature, ordered by created_at then id", async () => {
    const fake = fakeDecisionClient({
      selectResult: {
        data: [{ id: "d-1", details: DECISION.details }],
        error: null,
      },
    });
    const found = await new SupabaseDecisionWriter(
      fake.client,
    ).findCommitteeDecisions(RUN_ID);
    expect(found).toEqual([
      { id: "d-1", theoryChoiceId: "tc1", alternativeIndex: 1 },
    ]);
    expect(fake.selects[0].table).toBe("agent_decisions");
    expect(fake.selects[0].eq).toEqual([
      ["run_id", RUN_ID],
      ["stage", "literature"],
    ]);
    expect(fake.selects[0].order).toEqual(["created_at", "id"]);
  });

  it("names public.agent_decisions on a query error and on malformed details", async () => {
    const bad = fakeDecisionClient({
      selectResult: { data: null, error: { message: "boom" } },
    });
    await expect(
      new SupabaseDecisionWriter(bad.client).findCommitteeDecisions(RUN_ID),
    ).rejects.toThrow("Reading public.agent_decisions failed: boom");

    const malformed = fakeDecisionClient({
      selectResult: {
        data: [{ id: "d-9", details: { theory_choice_id: "tc1" } }],
        error: null,
      },
    });
    await expect(
      new SupabaseDecisionWriter(malformed.client).findCommitteeDecisions(
        RUN_ID,
      ),
    ).rejects.toThrow(/Malformed details in public\.agent_decisions row d-9/);
  });
});

describe("MemoryDecisionWriter", () => {
  it("finds only the rows of the given run", async () => {
    const w = new MemoryDecisionWriter();
    const id = await w.write(DECISION);
    await w.write({ ...DECISION, runId: "other-run" });
    expect(await w.findCommitteeDecisions(RUN_ID)).toEqual([
      { id, theoryChoiceId: "tc1", alternativeIndex: 1 },
    ]);
  });
});

// -------------------------------------------------------------- interrupts

interface InterruptFake {
  client: InterruptsClient;
  calls: {
    table: string;
    columns: string;
    eq: [string, string][];
    order: string[];
  };
}

function fakeInterruptsClient(result: {
  data: unknown;
  error: { message: string } | null;
}): InterruptFake {
  const calls: InterruptFake["calls"] = {
    table: "",
    columns: "",
    eq: [],
    order: [],
  };
  const client: InterruptsClient = {
    from(table) {
      calls.table = table;
      return {
        select(columns) {
          calls.columns = columns;
          const q = {
            eq(c: string, v: string) {
              calls.eq.push([c, v]);
              return q;
            },
            order(c: string) {
              calls.order.push(c);
              return q;
            },
            then(res: (v: never) => unknown, rej?: (e: unknown) => unknown) {
              return Promise.resolve(result).then(res as never, rej);
            },
          };
          return q as never;
        },
      };
    },
  };
  return { client, calls };
}

const DB_ROW = {
  id: "i-1",
  stage: "literature",
  question: "Fake question?",
  options: ["a", "b"],
  answer: null,
  purpose: "existing_scale_gate",
  created_at: "2030-01-01T00:00:00.000Z",
  answered_at: null,
};

describe("SupabaseLiteratureInterruptSource", () => {
  it("filters by run id and stage literature only, ordered by created_at then id", async () => {
    const fake = fakeInterruptsClient({ data: [DB_ROW], error: null });
    const rows = await new SupabaseLiteratureInterruptSource(
      fake.client,
    ).listLiteratureRows(RUN_ID);
    expect(fake.calls.table).toBe("interrupts");
    expect(fake.calls.eq).toEqual([
      ["run_id", RUN_ID],
      ["stage", "literature"],
    ]);
    expect(fake.calls.order).toEqual(["created_at", "id"]);
    expect(rows).toEqual([
      {
        id: "i-1",
        stage: "literature",
        question: "Fake question?",
        options: ["a", "b"],
        answer: null,
        purpose: "existing_scale_gate",
        createdAt: "2030-01-01T00:00:00.000Z",
        answeredAt: null,
      },
    ]);
  });

  it("keeps a string answer and treats null data as no rows", async () => {
    const a = fakeInterruptsClient({
      data: [{ ...DB_ROW, answer: "a" }],
      error: null,
    });
    expect(
      (
        await new SupabaseLiteratureInterruptSource(
          a.client,
        ).listLiteratureRows(RUN_ID)
      )[0].answer,
    ).toBe("a");
    const b = fakeInterruptsClient({ data: null, error: null });
    expect(
      await new SupabaseLiteratureInterruptSource(b.client).listLiteratureRows(
        RUN_ID,
      ),
    ).toEqual([]);
  });

  it("names the table on a query error", async () => {
    const fake = fakeInterruptsClient({
      data: null,
      error: { message: "boom" },
    });
    await expect(
      new SupabaseLiteratureInterruptSource(fake.client).listLiteratureRows(
        RUN_ID,
      ),
    ).rejects.toThrow("Query on table interrupts failed: boom");
  });

  it("names the table on a malformed row", async () => {
    const fake = fakeInterruptsClient({
      data: [{ ...DB_ROW, options: "not-an-array" }],
      error: null,
    });
    await expect(
      new SupabaseLiteratureInterruptSource(fake.client).listLiteratureRows(
        RUN_ID,
      ),
    ).rejects.toThrow(/Malformed row from table interrupts/);
  });
});

describe("MemoryLiteratureInterruptSource", () => {
  it("lists only the run's rows ordered by created_at (insertion order on ties), and stores answers", async () => {
    const t = new Date("2030-01-01T00:00:00.000Z");
    const src = new MemoryLiteratureInterruptSource(() => t);
    const r1 = src.open(RUN_ID, "q1", ["a", "b"], "existing_scale_gate");
    src.open("other-run", "qx", null, null);
    const r2 = src.open(RUN_ID, "q2", ["a", "b"], "theory_choice:tc1");
    src.answer(r1.id, "a");
    const rows = await src.listLiteratureRows(RUN_ID);
    expect(rows.map((r) => r.id)).toEqual([r1.id, r2.id]);
    expect(r1.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(rows[0].answer).toBe("a");
    expect(rows[1].answer).toBeNull();
    expect(() => src.answer("missing", "a")).toThrow(/missing/);
  });
});
