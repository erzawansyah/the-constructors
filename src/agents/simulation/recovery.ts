/**
 * Recovery check for the technical rehearsal (FR-SIM-23). Pure: no tolerance,
 * no cut-off. A missing or null value stays null; it is never turned into 0.
 * It compares the estimate with the planted structure of simulated data only.
 */
import type { CfaSuccess } from "../../lib/r-service/schemas";
import { toRItemId } from "../../lib/r-service/ids";

export interface RecoveryCheck {
  items: { itemId: string; dimensionId: string; loading: number | null; positive: boolean | null }[];
  pairs: { a: string; b: string; planted: number; estimated: number | null; absDiff: number | null }[];
  loadingsPositive: number;
  itemCount: number;
}

function numberOrNull(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Loadings are read at `cfa.loadings[dimensionId]`, under the R item id
 * (`it_<n>`) or, when the response was already mapped back, under the Item_Id.
 */
export function recoveryCheck(args: {
  cfa: CfaSuccess;
  itemDimension: Record<string, string>;
  dimensionIds: readonly string[];
  plantedCorrelation: number;
}): RecoveryCheck {
  const items = Object.entries(args.itemDimension).map(([itemId, dimensionId]) => {
    const row = args.cfa.loadings[dimensionId];
    let loading: number | null = null;
    if (row !== undefined) {
      loading = numberOrNull(row[toRItemId(itemId)]) ?? numberOrNull(row[itemId]);
    }
    return { itemId, dimensionId, loading, positive: loading === null ? null : loading > 0 };
  });

  const pairs: RecoveryCheck["pairs"] = [];
  const ids = args.dimensionIds;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]!;
      const b = ids[j]!;
      const estimated =
        numberOrNull(args.cfa.factor_correlations[`${a}_${b}`]) ??
        numberOrNull(args.cfa.factor_correlations[`${b}_${a}`]);
      pairs.push({
        a,
        b,
        planted: args.plantedCorrelation,
        estimated,
        absDiff: estimated === null ? null : Math.abs(estimated - args.plantedCorrelation),
      });
    }
  }

  return {
    items,
    pairs,
    loadingsPositive: items.filter((x) => x.positive === true).length,
    itemCount: items.length,
  };
}
