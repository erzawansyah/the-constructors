import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";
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

function isStageName(stage: string): stage is StageName {
  return Object.hasOwn(AGENT_COLORS, stage);
}

/** The stage that dropped an item: a chip with the decorative portrait and the member name. */
function StageChip({ stage, name }: { stage: StageName; name: string }) {
  return (
    <span
      data-slot="stage-chip"
      data-stage={stage}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card py-0.5 pr-2.5 pl-0.5"
    >
      <MemberPortrait stage={stage} state="answered" className="size-6" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </span>
  );
}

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
          rows={dropped.map((row) => [
            row.itemRef,
            row.itemText ?? labels.notComputed,
            memberNames?.[row.stage] && isStageName(row.stage) ? (
              <StageChip key="s" stage={row.stage} name={memberNames[row.stage] as string} />
            ) : (
              <code key="s">{row.stage}</code>
            ),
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
