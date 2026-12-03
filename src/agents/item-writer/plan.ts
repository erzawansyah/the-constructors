/**
 * Pool_Plan: how many items to write per dimension and indicator (pure).
 * The literals 1 and the modulo are structure, not config.
 * The multiplier, target and rounding rule come from the caller (config loader).
 */

export type Rounding = "ceil" | "floor" | "round";

export interface PlanInput {
  dimensions: readonly { id: string; indicatorIds: readonly string[] }[];
  /** item_generation.target_items_per_dimension */
  targetPerDimension: number;
  /** item_generation.pool_multiplier */
  multiplier: number;
  /** item_generation.pool_rounding */
  rounding: Rounding;
}

export interface PoolPlan {
  dimensions: readonly {
    dimensionId: string;
    poolTarget: number;
    indicators: readonly { indicatorId: string; count: number }[];
  }[];
  total: number;
}

function assertPositiveFinite(name: string, value: number): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`planPool: ${name} must be a positive finite number, got ${String(value)}`);
  }
}

/** Splits `total` over `ids`: floor(total / n) each, the first total % n get one more. */
function split(
  ids: readonly string[],
  total: number,
): { indicatorId: string; count: number }[] {
  const n = ids.length;
  const base = Math.floor(total / n);
  const extra = total % n;
  return ids.map((indicatorId, i) => ({
    indicatorId,
    count: base + (i < extra ? 1 : 0),
  }));
}

export function planPool(input: PlanInput): PoolPlan {
  assertPositiveFinite("pool_multiplier", input.multiplier);
  assertPositiveFinite("target_items_per_dimension", input.targetPerDimension);
  if (input.rounding !== "ceil" && input.rounding !== "floor" && input.rounding !== "round") {
    throw new Error(`planPool: unknown rounding rule ${String(input.rounding)}`);
  }
  let total = 0;
  const dimensions = input.dimensions.map((dimension) => {
    if (dimension.indicatorIds.length === 0) {
      throw new Error(`planPool: dimension ${dimension.id} has no indicators`);
    }
    const scaled = Math[input.rounding](input.targetPerDimension * input.multiplier);
    const poolTarget = Math.max(dimension.indicatorIds.length, scaled);
    total += poolTarget;
    return {
      dimensionId: dimension.id,
      poolTarget,
      indicators: split(dimension.indicatorIds, poolTarget),
    };
  });
  return { dimensions, total };
}

/**
 * Counts for added items: poolTarget - activeCount, at least 1 in total, split by the same
 * rule over the dimension's indicators. Indicators whose share is 0 are left out.
 */
export function planAdded(
  plan: PoolPlan,
  dimensionId: string,
  activeCount: number,
): readonly { indicatorId: string; count: number }[] {
  const dimension = plan.dimensions.find((d) => d.dimensionId === dimensionId);
  if (dimension === undefined) {
    throw new Error(`planAdded: dimension ${dimensionId} is not in the Pool_Plan`);
  }
  if (!Number.isInteger(activeCount) || activeCount < 0) {
    throw new Error(`planAdded: activeCount must be a non-negative integer, got ${String(activeCount)}`);
  }
  const total = Math.max(1, dimension.poolTarget - activeCount);
  return split(
    dimension.indicators.map((i) => i.indicatorId),
    total,
  ).filter((entry) => entry.count > 0);
}
