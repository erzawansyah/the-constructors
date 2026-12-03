// Seed_Plan: pure validation and planning (catalog-respondent design "Seed core").
import { normalizeDoi } from "@/agents/literature/doi";
import { seedFileSchema, type SeedFile } from "./schema";

export interface SeedInput {
  readonly file: string;
  readonly raw: unknown;
}

export type SeedFailure = { file: string; path: string; message: string };

export interface SeedRow {
  readonly source_type: "external";
  readonly status: "published";
  readonly data_policy: "research";
  readonly license_status: "open";
  readonly name: string;
  readonly construct_name: string;
  readonly citation: string;
  readonly doi: string; // Normalized_DOI
  readonly verification_note: string;
  readonly dimensions: { name: string; definition: string }[];
  readonly response_format: SeedFile["response_format"];
  readonly items: { id: string; text: string; dimension: string; reverse_keyed: boolean }[];
}

export type SeedAction = {
  action: "insert" | "update";
  file: string;
  doi: string;
  name: string;
  row: SeedRow;
};

export type PlanResult =
  | { ok: true; actions: SeedAction[] }
  | { ok: false; failures: SeedFailure[] };

const TEST_ONLY = "TEST ONLY";

function containsTestOnly(value: unknown): boolean {
  if (typeof value === "string") return value.includes(TEST_ONLY);
  if (Array.isArray(value)) return value.some(containsTestOnly);
  if (value !== null && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some(containsTestOnly);
  }
  return false;
}

function pathText(path: readonly PropertyKey[]): string {
  return path.map((p) => String(p)).join(".");
}

/** existingDois: normalized DOIs of external scales that already exist. Never throws on bad input. */
export function planSeed(
  inputs: readonly SeedInput[],
  existingDois: ReadonlySet<string>,
  opts: { local: boolean },
): PlanResult {
  const failures: SeedFailure[] = [];
  const parsed: { file: string; data: SeedFile; doi: string }[] = [];

  for (const input of inputs) {
    const result = seedFileSchema.safeParse(input.raw);
    if (!result.success) {
      for (const issue of result.error.issues) {
        failures.push({ file: input.file, path: pathText(issue.path), message: issue.message });
      }
      continue;
    }
    if (!opts.local && containsTestOnly(result.data)) {
      failures.push({
        file: input.file,
        path: "",
        message: "contains TEST ONLY text; refused on a host that is not local",
      });
      continue;
    }
    const doi = normalizeDoi(result.data.doi);
    if (doi === null) {
      failures.push({ file: input.file, path: "doi", message: "not a DOI" });
      continue;
    }
    parsed.push({ file: input.file, data: result.data, doi });
  }

  const byDoi = new Map<string, string>();
  for (const p of parsed) {
    const first = byDoi.get(p.doi);
    if (first !== undefined) {
      failures.push({
        file: p.file,
        path: "doi",
        message: `same DOI as ${first} (${p.doi}); files: ${first}, ${p.file}`,
      });
    } else {
      byDoi.set(p.doi, p.file);
    }
  }

  if (failures.length > 0) return { ok: false, failures };

  const actions: SeedAction[] = parsed.map(({ file, data, doi }) => ({
    action: existingDois.has(doi) ? "update" : "insert",
    file,
    doi,
    name: data.name,
    row: {
      source_type: "external",
      status: "published",
      data_policy: "research",
      license_status: "open",
      name: data.name,
      construct_name: data.construct_name,
      citation: data.citation,
      doi,
      verification_note: data.verification_note,
      dimensions: data.dimensions.map((d) => ({ name: d.name, definition: d.definition })),
      response_format: data.response_format,
      items: data.items.map((i) => ({
        id: i.id,
        text: i.text,
        dimension: i.dimension,
        reverse_keyed: i.reverse_keyed ?? false,
      })),
    },
  }));
  return { ok: true, actions };
}
