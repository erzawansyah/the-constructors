import type { LiteratureReport } from "../literature/schemas";

export interface ComparisonTarget {
  id: string;
  kind: "own" | "dimension" | "orbiting";
  name: string;
  definition: string;
}

/**
 * Comparison targets for one dimension: the own dimension first, the other
 * dimensions in report order, then the orbiting constructs in report order.
 * Orbiting ids are `oc<n>`, n being the 1-based position in the report.
 */
export function comparisonTargets(
  report: LiteratureReport,
  dimensionId: string,
): ComparisonTarget[] {
  const dimensions = report.framework.dimensions;
  const own = dimensions.find((d) => d.id === dimensionId);
  if (own === undefined) {
    throw new Error(`comparisonTargets: dimension "${dimensionId}" is not in the Literature_Report`);
  }
  const toTarget = (d: (typeof dimensions)[number], kind: "own" | "dimension"): ComparisonTarget => ({
    id: d.id,
    kind,
    name: d.name,
    definition: d.definition.text,
  });
  return [
    toTarget(own, "own"),
    ...dimensions.filter((d) => d.id !== dimensionId).map((d) => toTarget(d, "dimension")),
    ...report.orbitingConstructs.map(
      (oc, i): ComparisonTarget => ({
        id: `oc${i + 1}`,
        kind: "orbiting",
        name: oc.name,
        definition: oc.definition.text,
      }),
    ),
  ];
}
