import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportLogProps = {
  decisions: RunReport["decisions"];
  questions: RunReport["questions"];
  labels: {
    sectionDecisions: string;
    sectionQuestions: string;
    table: {
      stage: string;
      decision: string;
      rationale: string;
      time: string;
      question: string;
      answer: string;
      type: string;
    };
  };
};

const json = (value: unknown): string => (value === null ? "" : JSON.stringify(value));

/** Decisions the committee took and the questions it asked, with the answers. */
export function ReportLog({ decisions, questions, labels }: ReportLogProps) {
  const t = labels.table;
  return (
    <>
      <ReportSection id="decisions" heading={labels.sectionDecisions}>
        <ReportTable
          columns={[t.stage, t.decision, t.rationale, t.time]}
          rows={decisions.map((d) => [<code key="s">{d.stage}</code>, d.decision ?? "", d.rationale, d.createdAt])}
        />
      </ReportSection>
      <ReportSection id="questions" heading={labels.sectionQuestions}>
        <ReportTable
          columns={[t.stage, t.question, t.answer, t.type]}
          rows={questions.map((q) => [<code key="s">{q.stage}</code>, q.question, json(q.answer), q.purpose ?? ""])}
        />
      </ReportSection>
    </>
  );
}
