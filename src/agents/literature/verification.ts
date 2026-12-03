/**
 * DOI verification helpers (literature-agent design LD5, LD12). Pure.
 *
 * DOI_Status is a function of the Research_Record only: `verified` exactly
 * when a Crossref lookup in the record has outcome `ok` with a Work whose
 * Normalized_DOI equals the entry's. No model-written text is read.
 */
import { z } from "zod";
import { normalizeDoi } from "./doi";
import type { DraftReport, ResearchRecord, Work } from "./schemas";

export type ExistingScaleEntry = DraftReport["existing_scales"][number];

export interface DoiStatusResult {
  readonly status: "verified" | "unverified";
  /** Normalized_DOI; the tool's raw DOI when unverified and not normalizable; null without a DOI. */
  readonly doi: string | null;
  /** The Crossref Work that verified the DOI, else null. */
  readonly crossrefWork: Work | null;
}

const CROSSREF_TOOL = "crossref_lookup_doi";

/** Normalized_DOI of an entry, from the Work its Work_Key names. */
function entryDoi(entry: { work_key: string }, record: ResearchRecord): string | null {
  const work = record.works.get(entry.work_key);
  if (work === undefined) return null;
  if (work.doi !== null) return work.doi;
  return work.rawDoi === null ? null : normalizeDoi(work.rawDoi);
}

export function doiStatusOf(
  entry: { work_key: string },
  record: ResearchRecord,
): DoiStatusResult {
  const work = record.works.get(entry.work_key);
  const normalized = entryDoi(entry, record);
  if (normalized !== null) {
    for (const e of record.entries) {
      if (e.kind !== "tool_call") continue;
      if (e.call.tool !== CROSSREF_TOOL || e.call.outcome !== "ok") continue;
      const hit = e.works.find((w) => w.doi === normalized);
      if (hit !== undefined) {
        return { status: "verified", doi: normalized, crossrefWork: hit };
      }
    }
    return { status: "unverified", doi: normalized, crossrefWork: null };
  }
  return {
    status: "unverified",
    doi: work?.rawDoi ?? null,
    crossrefWork: null,
  };
}

/**
 * Distinct entry Normalized_DOIs, in entry order, that have no Crossref
 * lookup with outcome `ok` or `not_found` in the record yet.
 */
export function plannedDoiLookups(
  draft: DraftReport,
  record: ResearchRecord,
): string[] {
  const done = new Set<string>();
  for (const e of record.entries) {
    if (e.kind !== "tool_call" || e.call.tool !== CROSSREF_TOOL) continue;
    if (e.call.outcome === "ok") {
      for (const w of e.works) if (w.doi !== null) done.add(w.doi);
    } else if (e.call.outcome === "not_found") {
      const arg = e.call.arguments?.doi;
      if (arg !== undefined) {
        const n = normalizeDoi(arg);
        if (n !== null) done.add(n);
      }
    }
  }
  const planned: string[] = [];
  const seen = new Set<string>();
  for (const entry of draft.existing_scales) {
    const doi = entryDoi(entry, record);
    if (doi === null || seen.has(doi)) continue;
    seen.add(doi);
    if (!done.has(doi)) planned.push(doi);
  }
  return planned;
}

/**
 * Present parts joined with ". ": authors joined with ", ", the year in
 * parentheses, the title, the container title. Adds punctuation only.
 */
export function formatCitationText(
  work: Pick<Work, "authors" | "year" | "title" | "containerTitle">,
): string {
  const parts: string[] = [];
  if (work.authors.length > 0) parts.push(work.authors.join(", "));
  if (work.year !== null) parts.push(`(${work.year})`);
  if (work.title.length > 0) parts.push(work.title);
  if (work.containerTitle !== null && work.containerTitle.length > 0) {
    parts.push(work.containerTitle);
  }
  return parts.join(". ");
}

/** Parsed `verification_note` text (LD5): exactly five keys, no prose. */
export const verificationNoteSchema = z.strictObject({
  kind: z.literal("doi_verification"),
  source: z.literal("crossref"),
  doi: z.string().min(1),
  verified_at: z.iso.datetime(),
  run_id: z.uuid(),
});
export type VerificationNote = z.infer<typeof verificationNoteSchema>;
