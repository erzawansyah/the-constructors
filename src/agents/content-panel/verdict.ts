// Pure panel verdict. Reads no config; thresholds and directions are arguments (FR-PANEL-24, FR-PANEL-25).

export type Comparison = "gte" | "gt";

export interface PanelThresholds {
  iCvi: number;
  iCviCmp: Comparison;
  kappaStar: number;
  kappaStarCmp: Comparison;
}

export type FailedCriterion =
  | "no_valid_ratings"
  | "kappa_star_undefined"
  | "i_cvi_below_threshold"
  | "kappa_star_below_threshold";

function meets(value: number, threshold: number, cmp: Comparison): boolean {
  // Exact float comparison, no epsilon: the threshold is owner data.
  return cmp === "gte" ? value >= threshold : value > threshold;
}

export function panelVerdict(
  v: { iCvi: number | null; kappaStar: number | null; n: number; pc: number | null },
  t: PanelThresholds,
): { verdict: "pass" | "fail"; failed: FailedCriterion[] } {
  if (v.n === 0) {
    return { verdict: "fail", failed: ["no_valid_ratings"] };
  }
  const failed: FailedCriterion[] = [];
  if (v.pc === 1) {
    failed.push("kappa_star_undefined");
  }
  if (v.iCvi === null || !meets(v.iCvi, t.iCvi, t.iCviCmp)) {
    failed.push("i_cvi_below_threshold");
  }
  if (v.pc !== 1 && (v.kappaStar === null || !meets(v.kappaStar, t.kappaStar, t.kappaStarCmp))) {
    failed.push("kappa_star_below_threshold");
  }
  return { verdict: failed.length === 0 ? "pass" : "fail", failed };
}
