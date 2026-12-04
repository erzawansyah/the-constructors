import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportDroppedProps = {
  dropped: RunReport["dropped"];
  decimals: number;
  labels: {
    section: string;
    /** `report.no_dropped_items`. */
    none: string;
    notComputed: string;
    table: {
      item: string;
      text: string;
      stage: string;
      reason: string;
      metrics: string;
      threshold: string;
      config_hash: string;
    };
  };
};

/** Every dropped item once: reference, text, stage, reason, metric values, threshold, config hash. */
export function ReportDropped({ dropped, decimals, labels }: ReportDroppedProps) {
  const t = labels.table;
  return (
    <ReportSection id="dropped" heading={labels.section}>
      {dropped.length === 0 ? (
        <p>{labels.none}</p>
      ) : (
        <ReportTable
          columns={[t.item, t.text, t.stage, t.reason, t.metrics, t.threshold, t.config_hash]}
          rows={dropped.map((row) => [
            row.itemRef,
            row.itemText ?? labels.notComputed,
            <code key="s">{row.stage}</code>,
            <code key="r">{row.reason}</code>,
            row.metricValues === null ? (
              labels.notComputed
            ) : (
              <MonoNumber key="m" value={JSON.stringify(row.metricValues)} />
            ),
            <MetricValue key="t" value={row.thresholdValue} decimals={decimals} notComputed={labels.notComputed} />,
            row.configHash ?? labels.notComputed,
          ])}
        />
      )}
    </ReportSection>
  );
}
