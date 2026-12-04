/**
 * buildDraftScale (report-and-review task 2.3, FR-REP-11 to FR-REP-16).
 * Pure: no IO. Throws `ReporterFailure` (code `report_dimension_name_clash`) for a
 * dimension name clash; the stage adapter maps it to NonRetryableStageFailure.
 */
import { ReporterFailure } from "./errors";
import { draftScaleSchema, type DraftScale, type RunReport } from "./schemas";
import type { ReportSource } from "./source";

function itemNumber(itemId: string): number {
  return Number(itemId.slice("it-".length));
}

export function buildDraftScale(
  report: RunReport,
  source: ReportSource,
): DraftScale {
  const droppedDimensions = new Set<string>();
  const mergedAway = new Set<string>();
  for (const e of source.pool.entries) {
    if (e.kind !== "coverage_decision") continue;
    if (e.payload.choice === "drop") droppedDimensions.add(e.payload.dimensionId);
    if (e.payload.choice === "merge") mergedAway.add(e.payload.dimensionId);
  }

  const frameworkDimensions = report.framework.dimensions;
  const order = Object.fromEntries(
    frameworkDimensions.map((d, i) => [d.id, i]),
  );
  const orderOf = (dimensionId: string): number =>
    Object.hasOwn(order, dimensionId)
      ? order[dimensionId]
      : frameworkDimensions.length;

  const sortedItems = [...report.items].sort(
    (a, b) =>
      orderOf(a.dimensionId) - orderOf(b.dimensionId) ||
      itemNumber(a.itemId) - itemNumber(b.itemId),
  );
  const usedDimensionIds = new Set(sortedItems.map((i) => i.dimensionId));

  // A merged-away dimension stays only while an item still points at it, so
  // no listed dimension has zero items.
  const kept = frameworkDimensions.filter(
    (d) =>
      !droppedDimensions.has(d.id) &&
      (!mergedAway.has(d.id) || usedDimensionIds.has(d.id)),
  );

  const names = kept.map((d) => d.name);
  const clash = names.find((name, i) => names.indexOf(name) !== i);
  if (clash !== undefined) {
    throw new ReporterFailure({
      code: "report_dimension_name_clash",
      copyKey: "pipeline_run.failed_generic",
      details: { stage: "reporter", dimension: clash },
    });
  }

  const draft = {
    name: report.brief.constructName,
    construct_name: report.brief.constructName,
    items: sortedItems.map((item) => ({
      id: item.itemId,
      text: item.text,
      dimension: item.dimensionName,
      reverse_keyed: false as const,
      origin: item.origin,
      indicator_id: item.indicatorId,
    })),
    dimensions: kept.map((d) => ({
      name: d.name,
      definition: d.definition.text,
      indicators: d.indicators.map((i) => i.description.text),
    })),
    response_format: source.input.responseFormat,
    construct_framework: JSON.parse(
      JSON.stringify({ framework: report.framework, works: report.works }),
    ) as unknown,
  };
  return draftScaleSchema.parse(draft);
}
