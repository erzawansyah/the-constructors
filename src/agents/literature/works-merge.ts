/**
 * One Work_Key per publication (literature-agent Requirement 18).
 *
 * Two Works that share a Normalized_DOI are one publication, whichever tool
 * returned them. Pure functions: they read Work records only, never message
 * text. The canonical key of a DOI is the first Work_Key seen in iteration
 * order (the order of the Research_Record entries).
 */
import { normalizeDoi } from "./doi";
import type { Work } from "./schemas";

/** The fields of a Work this module reads. */
export type DoiBearing = Pick<Work, "workKey" | "doi" | "rawDoi">;

/** Normalized_DOI of a Work: its stored `doi`, else the raw tool value normalized. */
export function workDoi(work: Pick<Work, "doi" | "rawDoi">): string | null {
  if (work.doi !== null) return normalizeDoi(work.doi) ?? work.doi;
  return work.rawDoi === null ? null : normalizeDoi(work.rawDoi);
}

/**
 * Maps every Work_Key to the canonical Work_Key of its publication. A Work
 * without a DOI is its own canonical key. Keys that are canonical map to
 * themselves.
 */
export function canonicalWorkKeys(
  works: Iterable<DoiBearing>,
): Map<string, string> {
  const byDoi = new Map<string, string>();
  const canonical = new Map<string, string>();
  for (const work of works) {
    const doi = workDoi(work);
    if (doi === null) {
      canonical.set(work.workKey, work.workKey);
      continue;
    }
    const first = byDoi.get(doi);
    if (first === undefined) {
      byDoi.set(doi, work.workKey);
      canonical.set(work.workKey, work.workKey);
    } else {
      canonical.set(work.workKey, first);
    }
  }
  return canonical;
}

/** Distinct publications among `keys`; a key unknown to the map counts as itself. */
export function distinctWorkCount(
  keys: readonly string[],
  canonical: ReadonlyMap<string, string>,
): number {
  return new Set(keys.map((k) => canonical.get(k) ?? k)).size;
}

interface CitingStatement {
  citations: string[];
}

/** The parts of a draft (model output or stored) that carry citations. */
export interface CitableDraft {
  framework: {
    definition: CitingStatement;
    dimensions: {
      definition: CitingStatement;
      indicators: { description: CitingStatement }[];
    }[];
  };
  existing_scales: { work_key: string }[];
  orbiting_constructs: { definition: CitingStatement }[];
  theory_choices: { alternatives: CitingStatement[] }[];
}

/**
 * Rewrites every citation and every existing-scale `work_key` to its
 * canonical key and drops a citation repeated by the rewrite. A key that the
 * map does not know stays as it is, so the Grounding_Check still names it.
 */
export function remapCitations<D extends CitableDraft>(
  draft: D,
  canonical: ReadonlyMap<string, string>,
): D {
  const key = (k: string): string => canonical.get(k) ?? k;
  const statement = <S extends CitingStatement>(s: S): S => ({
    ...s,
    citations: [...new Set(s.citations.map(key))],
  });
  return {
    ...draft,
    framework: {
      ...draft.framework,
      definition: statement(draft.framework.definition),
      dimensions: draft.framework.dimensions.map((d) => ({
        ...d,
        definition: statement(d.definition),
        indicators: d.indicators.map((i) => ({
          ...i,
          description: statement(i.description),
        })),
      })),
    },
    existing_scales: draft.existing_scales.map((e) => ({
      ...e,
      work_key: key(e.work_key),
    })),
    orbiting_constructs: draft.orbiting_constructs.map((o) => ({
      ...o,
      definition: statement(o.definition),
    })),
    theory_choices: draft.theory_choices.map((t) => ({
      ...t,
      alternatives: t.alternatives.map(statement),
    })),
  };
}
