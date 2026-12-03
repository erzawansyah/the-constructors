import { describe, expect, it } from "vitest";
import { planSeed } from "../plan";
import { SupabaseSeedWriter } from "../writer";
import { input, validSeed } from "./fixtures";

type Call = { op: string; args: unknown[] };

function fakeClient(result: { data?: unknown; error?: { message: string } | null }) {
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update", "eq", "not"]) {
    chain[op] = (...args: unknown[]) => {
      calls.push({ op, args });
      return chain;
    };
  }
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve({ data: result.data ?? null, error: result.error ?? null });
  const client = { from: (t: string) => (calls.push({ op: "from", args: [t] }), chain) };
  return { client: client as never, calls };
}

function row() {
  const r = planSeed([input("a.json", validSeed())], new Set(), { local: true });
  if (!r.ok) throw new Error("fixture invalid");
  return r.actions[0]!.row;
}

describe("SupabaseSeedWriter", () => {
  it("existingDois selects external scales with a doi", async () => {
    const { client, calls } = fakeClient({ data: [{ doi: "10.0000/a" }] });
    const set = await new SupabaseSeedWriter(client).existingDois();
    expect([...set]).toEqual(["10.0000/a"]);
    expect(calls).toContainEqual({ op: "eq", args: ["source_type", "external"] });
    expect(calls).toContainEqual({ op: "not", args: ["doi", "is", null] });
  });

  it("insert sends the row unchanged", async () => {
    const { client, calls } = fakeClient({});
    const r = row();
    await new SupabaseSeedWriter(client).insert(r);
    expect(calls).toContainEqual({ op: "insert", args: [r] });
  });

  it("updateByDoi filters by source_type and doi", async () => {
    const { client, calls } = fakeClient({});
    const r = row();
    await new SupabaseSeedWriter(client).updateByDoi(r);
    expect(calls).toContainEqual({ op: "eq", args: ["source_type", "external"] });
    expect(calls).toContainEqual({ op: "eq", args: ["doi", r.doi] });
  });

  it("a database error names the DOI", async () => {
    const { client } = fakeClient({ error: { message: "boom" } });
    const r = row();
    await expect(new SupabaseSeedWriter(client).insert(r)).rejects.toThrow(r.doi);
    await expect(new SupabaseSeedWriter(client).insert(r)).rejects.toThrow("scales");
  });
});
