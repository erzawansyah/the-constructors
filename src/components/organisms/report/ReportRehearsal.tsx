import { MonoNumber } from "@/components/atoms/MonoNumber";
import { EvidenceCard } from "@/components/molecules/EvidenceCard";
import { MetricValue } from "@/components/molecules/MetricValue";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { rehearsalResultsSchema, type RunReport } from "@/agents/reporter/schemas";

export type ReportRehearsalProps = {
  rehearsal: RunReport["rehearsal"];
  decimals: number;
  /** `committee.members.simulation.name`, shown in the evidence card. */
  memberName?: string;
  labels: {
    section: string;
    /** `report.rehearsal_skipped`. */
    skipped: string;
    /** `labels.simulation`. */
    simulationLabel: string;
    /** `validity_ladder.technical_rehearsal`. */
    rungLabel: string;
    notComputed: string;
    table: {
      item: string;
      dimension: string;
      loading: string;
      planted: string;
      estimated: string;
      difference: string;
      score: string;
      type: string;
    };
  };
};

/**
 * Technical rehearsal. Every fit value sits here, beside the stored label text
 * and the rung label, and nowhere else on the page. A null stays "not computed".
 */
export function ReportRehearsal({ rehearsal, decimals, memberName, labels }: ReportRehearsalProps) {
  const t = labels.table;
  const metric = (value: number | null | undefined) => (
    <MetricValue value={value ?? null} decimals={decimals} notComputed={labels.notComputed} />
  );

  if (rehearsal.skipped) {
    return (
      <ReportSection id="rehearsal" heading={labels.section}>
        <p>{labels.skipped}</p>
      </ReportSection>
    );
  }

  const results = rehearsalResultsSchema.safeParse(rehearsal.results);
  const cfa = results.success ? results.data.cfa : null;
  const fit: [string, number | null][] =
    cfa === null
      ? []
      : cfa.status === "success"
        ? Object.entries(cfa.fit_indices)
        : cfa.status === "warning"
          ? Object.entries(cfa.partial_fit_indices)
          : [];
  const recovery = results.success ? results.data.recovery : null;

  return (
    <ReportSection id="rehearsal" heading={labels.section}>
      <EvidenceCard
        stage="simulation"
        title={labels.simulationLabel}
        {...(memberName === undefined ? {} : { memberName })}
        statement={
          <div className="flex flex-col gap-1">
            <p className="m-0 font-semibold">{labels.rungLabel}</p>
            {rehearsal.labelText === null ? null : <p className="m-0">{rehearsal.labelText}</p>}
          </div>
        }
      >
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm [&_code]:rounded-lg [&_code]:bg-muted [&_code]:px-2 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12.5px]">
          <code>{rehearsal.outcome}</code>
          {rehearsal.personaCount === null ? null : <MonoNumber value={rehearsal.personaCount} />}
          {rehearsal.converged === null ? null : <code>{String(rehearsal.converged)}</code>}
        </p>
      </EvidenceCard>
      {fit.length === 0 ? null : (
        <ReportTable columns={[t.type, t.score]} rows={fit.map(([name, value]) => [name, metric(value)])} />
      )}
      {recovery === null || recovery === undefined ? null : (
        <>
          <ReportTable
            columns={[t.item, t.dimension, t.loading]}
            rows={recovery.items.map((row) => [row.itemId, row.dimensionId, metric(row.loading)])}
          />
          <ReportTable
            columns={[t.item, t.planted, t.estimated, t.difference]}
            rows={recovery.pairs.map((pair) => [
              `${pair.a} / ${pair.b}`,
              metric(pair.planted),
              metric(pair.estimated),
              metric(pair.absDiff),
            ])}
          />
        </>
      )}
    </ReportSection>
  );
}
