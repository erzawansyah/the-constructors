import { MonoNumber } from "@/components/atoms/MonoNumber";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportStructuralProps = {
  structural: RunReport["structural"];
  decimals: number;
  labels: {
    section: string;
    /** `labels.structural_screening`. */
    screeningLabel: string;
    /** `statements.structural_screening`. */
    statement: string;
    notComputed: string;
    table: {
      item: string;
      method: string;
      score: string;
      provider: string;
      model: string;
    };
  };
};

/** Structural semantic screening: embedding, removals with their scores, NMI before and after. */
export function ReportStructural({ structural, decimals, labels }: ReportStructuralProps) {
  const t = labels.table;
  return (
    <ReportSection id="structural" heading={labels.section}>
      <p className="text-sm font-medium">{labels.screeningLabel}</p>
      <p className="text-sm">{labels.statement}</p>
      {structural === null ? (
        <p>{labels.notComputed}</p>
      ) : (
        <>
          <ReportTable
            columns={[t.provider, t.model, "n"]}
            rows={[
              [
                structural.embedding.provider,
                structural.embedding.model,
                <MonoNumber key="d" value={structural.embedding.dimensions} />,
              ],
            ]}
          />
          <ReportTable
            columns={[t.item, t.method, t.score]}
            rows={[
              ...structural.removed.uva.map((r) => [
                r.itemId,
                <code key="m">uva</code>,
                r.metricValues === null ? labels.notComputed : <MonoNumber key="s" value={JSON.stringify(r.metricValues)} />,
              ]),
              ...structural.removed.bootega.map((r) => [
                r.itemId,
                <code key="m">bootega</code>,
                r.metricValues === null ? labels.notComputed : <MonoNumber key="s" value={JSON.stringify(r.metricValues)} />,
              ]),
            ]}
          />
          <ReportTable
            columns={["NMI", t.score]}
            rows={[
              ["initial", <MetricValue key="i" value={structural.nmi.initial} decimals={decimals} notComputed={labels.notComputed} />],
              ["final", <MetricValue key="f" value={structural.nmi.final} decimals={decimals} notComputed={labels.notComputed} />],
              ["nmiDrop", <code key="d">{String(structural.nmiDrop)}</code>],
            ]}
          />
        </>
      )}
    </ReportSection>
  );
}
