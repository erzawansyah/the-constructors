import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { StageCell } from "@/components/molecules/MemberChip";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportDroppedProps = {
  dropped: RunReport["dropped"];
  decimals: number;
  /**
   * Committee member names by stage (`committee.members.<stage>.name`), resolved by the
   * caller. A stage without a name keeps its raw code in the table.
   */
  memberNames?: Readonly<Partial<Record<string, string>>>;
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
export function ReportDropped({ dropped, decimals, memberNames, labels }: ReportDroppedProps) {
  const t = labels.table;
  return (
    <ReportSection id="dropped" heading={labels.section}>
      {dropped.length === 0 ? (
        <p>{labels.none}</p>
      ) : (
        <ReportTable
          columns={[t.item, t.text, t.stage, t.reason, t.metrics, t.threshold, t.config_hash]}
          textColumns={[1]}
          rows={dropped.map((row) => [
            <code key="i">{row.itemRef}</code>,
            row.itemText ?? labels.notComputed,
            <StageCell key="s" stage={row.stage} memberNames={memberNames} />,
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
