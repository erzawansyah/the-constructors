/**
 * Final item selection per dimension (design "Selection"). Pure: no config
 * read, no IO. The criterion order and the target come from the caller.
 *
 * Directions are fixed here (a documented choice, not an owner number):
 * higher iCvi, higher kappaStar, higher stability, fewer attribute flags.
 * A null value ranks after any number. Ties go to the smaller numeric id.
 */

export type SelectionCriterion =
  | "i_cvi"
  | "kappa_star"
  | "stability"
  | "attribute_flags";

export interface SelectionCandidate {
  /** "it-<n>" */
  itemId: string;
  /** Effective_Dimension */
  dimensionId: string;
  iCvi: number | null;
  kappaStar: number | null;
  stability: number | null;
  attributeFlagCount: number;
}

export interface SelectionResult {
  dimensions: {
    dimensionId: string;
    selected: string[];
    reserve: string[];
    ranking: SelectionCandidate[];
  }[];
}

function numericPart(itemId: string): number {
  return Number(itemId.slice(itemId.indexOf("-") + 1));
}

/** Higher is better; null last. Negative when `a` ranks first. */
function compareHigher(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function compareBy(
  criterion: SelectionCriterion,
  a: SelectionCandidate,
  b: SelectionCandidate,
): number {
  switch (criterion) {
    case "i_cvi":
      return compareHigher(a.iCvi, b.iCvi);
    case "kappa_star":
      return compareHigher(a.kappaStar, b.kappaStar);
    case "stability":
      return compareHigher(a.stability, b.stability);
    case "attribute_flags":
      return a.attributeFlagCount - b.attributeFlagCount;
  }
}

export function selectFinal(args: {
  candidates: readonly SelectionCandidate[];
  dimensionOrder: readonly string[];
  order: readonly SelectionCriterion[];
  target: number;
}): SelectionResult {
  const { candidates, dimensionOrder, order, target } = args;
  const dimensions: SelectionResult["dimensions"] = [];
  for (const dimensionId of dimensionOrder) {
    const inDimension = candidates.filter((c) => c.dimensionId === dimensionId);
    if (inDimension.length === 0) continue;
    const ranking = [...inDimension].sort((a, b) => {
      for (const criterion of order) {
        const diff = compareBy(criterion, a, b);
        if (diff !== 0) return diff;
      }
      return numericPart(a.itemId) - numericPart(b.itemId);
    });
    const ids = ranking.map((c) => c.itemId);
    dimensions.push({
      dimensionId,
      selected: ids.slice(0, target),
      reserve: ids.slice(target),
      ranking,
    });
  }
  return { dimensions };
}
