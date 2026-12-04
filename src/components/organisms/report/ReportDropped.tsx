import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { StageCell, isCommitteeStage } from "@/components/molecules/MemberChip";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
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

/**
 * Every dropped item once: reference, text, stage, reason, metric values, threshold, config hash.
 * Above the table, a bar and a legend show how many items each stage dropped.
 */
export function ReportDropped({ dropped, decimals, memberNames, labels }: ReportDroppedProps) {
  const t = labels.table;
  // Dropped items per stage, in the order the stages first appear.
  const perStage = new Map<string, number>();
  for (const row of dropped) perStage.set(row.stage, (perStage.get(row.stage) ?? 0) + 1);
  return (
    <ReportSection id="dropped" heading={labels.section}>
      {dropped.length === 0 ? (
        <p>{labels.none}</p>
      ) : (
        <>
        <div
          data-slot="dropped-by-stage"
          className="flex min-w-0 flex-col gap-3.5 rounded-[20px] bg-card p-4 shadow-card min-[760px]:p-5"
        >
          {/* One segment per stage, as wide as its share of the dropped items; the member colour is a fill. */}
          <div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden rounded-full">
            {[...perStage].map(([stage, count]) => (
              <span
                key={stage}
                data-stage={stage}
                className="block h-full min-w-1.5 bg-muted-foreground"
                style={{
                  flexGrow: count,
                  flexBasis: 0,
                  ...(isCommitteeStage(stage) ? { backgroundColor: AGENT_COLORS[stage].color } : {}),
                }}
              />
            ))}
          </div>
          <ul className="m-0 flex min-w-0 list-none flex-wrap gap-x-5 gap-y-2 p-0">
            {[...perStage].map(([stage, count]) => (
              <li key={stage} className="flex min-w-0 items-center gap-2">
                <StageCell stage={stage} memberNames={memberNames} />
                <span className="font-mono text-sm font-medium">
                  <MonoNumber value={count} />
                </span>
              </li>
            ))}
          </ul>
        </div>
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
        </>
      )}
    </ReportSection>
  );
}
