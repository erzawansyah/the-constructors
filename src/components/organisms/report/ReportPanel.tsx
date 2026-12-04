import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportPanelProps = {
  panel: RunReport["panel"];
  decimals: number;
  labels: {
    section: string;
    /** `labels.llm_content_screening`. */
    screeningLabel: string;
    /** `statements.llm_judges`. */
    statement: string;
    notComputed: string;
    table: {
      judge: string;
      vendor: string;
      model: string;
      item: string;
      n: string;
      a: string;
      uncertain: string;
      i_cvi: string;
      kappa_star: string;
      verdict: string;
      method: string;
      threshold: string;
    };
  };
};

/** LLM content screening. The c and d indices are never computed and show as such. */
export function ReportPanel({ panel, decimals, labels }: ReportPanelProps) {
  const t = labels.table;
  const metric = (value: number | null) => (
    <MetricValue value={value} decimals={decimals} notComputed={labels.notComputed} />
  );
  return (
    <ReportSection id="panel" heading={labels.section}>
      <p className="text-sm font-medium">{labels.screeningLabel}</p>
      <p className="text-sm">{labels.statement}</p>
      {panel === null ? (
        <p>{labels.notComputed}</p>
      ) : (
        <>
          <ReportTable
            columns={[t.judge, t.vendor, t.model]}
            rows={panel.judges.map((j) => [j.judgeId, j.vendor, j.modelId])}
          />
          {/* gap: the revision-round count has no column key yet; it stays in the export (proposed in gate 6.1). */}
          <ReportTable
            columns={[t.method, "S-CVI/Ave", t.threshold]}
            rows={[
              [
                <code key="rule">{panel.uncertainRule}</code>,
                metric(panel.sCviAve),
                panel.sCviMeetsThreshold === null ? labels.notComputed : <code>{String(panel.sCviMeetsThreshold)}</code>,
              ],
            ]}
          />
          <ReportTable
            columns={[t.item, t.n, t.a, t.uncertain, t.i_cvi, t.kappa_star, "c", "d", t.verdict]}
            rows={panel.items.map((item) => [
              `${item.itemId}@v${item.version}`,
              <MonoNumber key="n" value={item.n} />,
              <MonoNumber key="a" value={item.a} />,
              <MonoNumber key="u" value={item.uncertain} />,
              metric(item.iCvi),
              metric(item.kappaStar),
              metric(item.c),
              metric(item.d),
              <code key="v">{item.verdict}</code>,
            ])}
          />
        </>
      )}
    </ReportSection>
  );
}
