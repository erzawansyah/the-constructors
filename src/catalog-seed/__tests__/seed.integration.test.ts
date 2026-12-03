/**
 * Seed against the local Supabase stack (catalog-respondent task 3.1).
 * The stack must run and be reset beforehand (checkpoint task or owner). Every
 * Seed_File is built at runtime from TEST ONLY text; rows are removed by id in afterAll.
 */
import { afterAll, describe, expect, it } from "vitest";
import { createLocalServiceClient } from "@/pipeline/__tests__/integration/local-stack";
import { runSeed } from "../run";
import { SupabaseSeedWriter } from "../writer";
import { input, validSeed } from "./fixtures";

const client = createLocalServiceClient();
const unique = Date.now().toString(36);
const doi = (n: number) => `10.0000/test-only-seed-${unique}-${n}`;
const word = `zebraquartz${unique.replace(/[^a-z]/g, "q")}`;
const createdDois: string[] = [];

async function seed(file: Record<string, unknown>) {
  createdDois.push(String(file.doi));
  return runSeed(
    { dir: "x", confirmWrite: true, host: "127.0.0.1" },
    { readFiles: () => [input("a.json", file)], writer: new SupabaseSeedWriter(client), log: () => undefined },
  );
}

async function rowByDoi(d: string) {
  const { data, error } = await client.from("scales").select("*").eq("doi", d).single();
  expect(error).toBeNull();
  return data as Record<string, unknown>;
}

afterAll(async () => {
  const { data } = await client.from("scales").select("id").in("doi", createdDois);
  const ids = (data ?? []).map((r: { id: string }) => r.id);
  if (ids.length === 0) return;
  await client.from("share_links").delete().in("scale_id", ids);
  await client.from("scales").delete().in("id", ids);
});

describe("catalog seed against the local stack", () => {
  it("inserts a published external scale and the database creates one catalog link", async () => {
    const r = await seed(validSeed({ doi: doi(1), name: `TEST ONLY ${word} scale` }));
    expect(r.exitCode).toBe(0);
    const row = await rowByDoi(doi(1));
    expect(row.status).toBe("published");
    const { data } = await client.from("share_links").select("token").eq("scale_id", row.id as string).eq("purpose", "catalog");
    expect(data).toHaveLength(1);
  });

  it("a second run updates and keeps one link", async () => {
    const r = await seed(validSeed({ doi: doi(1), name: `TEST ONLY ${word} scale` }));
    expect(r.printed.some((l) => l.startsWith("update "))).toBe(true);
    const row = await rowByDoi(doi(1));
    const { data } = await client.from("share_links").select("token").eq("scale_id", row.id as string).eq("purpose", "catalog");
    expect(data).toHaveLength(1);
  });

  it("updates a draft created by upsert_external_scale for the same DOI to published", async () => {
    const { error } = await client.from("scales").insert({
      source_type: "external",
      status: "draft",
      data_policy: "research",
      license_status: "unknown",
      name: "TEST ONLY draft",
      construct_name: "TEST ONLY draft construct",
      doi: doi(2),
      verification_note: "TEST ONLY crossref text",
    });
    expect(error).toBeNull();
    createdDois.push(doi(2));
    const r = await seed(validSeed({ doi: doi(2) }));
    expect(r.exitCode).toBe(0);
    expect((await rowByDoi(doi(2))).status).toBe("published");
  });

  it("catalog_list(null) returns the citation, doi and license_status columns", async () => {
    const { data, error } = await client.rpc("catalog_list", { search_term: null });
    expect(error).toBeNull();
    const row = (data as Record<string, unknown>[]).find((r) => r.doi === doi(1));
    expect(row?.citation).toBe("TEST ONLY citation");
    expect(row?.license_status).toBe("open");
  });

  it("catalog_list with a word of the name finds the scale", async () => {
    const { data, error } = await client.rpc("catalog_list", { search_term: word });
    expect(error).toBeNull();
    expect((data as Record<string, unknown>[]).some((r) => r.doi === doi(1))).toBe(true);
  });

  it("the row has no creator, role or validity_tier", async () => {
    const row = await rowByDoi(doi(1));
    expect(row.creator_id).toBeNull();
    expect(row.creator_role).toBeNull();
    expect(row.validity_tier).toBeNull();
  });

  it("corrects an item text on a published scale through the service role", async () => {
    const fixed = validSeed({ doi: doi(1), name: `TEST ONLY ${word} scale` });
    (fixed.items as { text: string }[])[0]!.text = "TEST ONLY item one corrected";
    const r = await seed(fixed);
    expect(r.exitCode).toBe(0);
    const items = (await rowByDoi(doi(1))).items as { text: string }[];
    expect(items[0]?.text).toBe("TEST ONLY item one corrected");
  });
});
