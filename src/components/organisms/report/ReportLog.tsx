import { StageCell } from "@/components/molecules/MemberChip";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportLogProps = {
  decisions: RunReport["decisions"];
  questions: RunReport["questions"];
  /** Committee member names by stage; a stage without a name keeps its raw code. */
  memberNames?: Readonly<Partial<Record<string, string>>>;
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
export function ReportLog({ decisions, questions, memberNames, labels }: ReportLogProps) {
  const t = labels.table;
  return (
    <>
      <ReportSection id="decisions" heading={labels.sectionDecisions}>
        <ReportTable
          columns={[t.stage, t.decision, t.rationale, t.time]}
          textColumns={[1, 2]}
          rows={decisions.map((d) => [<StageCell key="s" stage={d.stage} memberNames={memberNames} />, d.decision ?? "", d.rationale, d.createdAt])}
        />
      </ReportSection>
      <ReportSection id="questions" heading={labels.sectionQuestions}>
        <ReportTable
          columns={[t.stage, t.question, t.answer, t.type]}
          textColumns={[1, 2]}
          rows={questions.map((q) => [<StageCell key="s" stage={q.stage} memberNames={memberNames} />, q.question, json(q.answer), q.purpose ?? ""])}
        />
      </ReportSection>
    </>
  );
}
