import { EvidenceCard } from "@/components/molecules/EvidenceCard";
import { ReportSection } from "@/components/molecules/ReportSection";
import type { RunReport } from "@/agents/reporter/schemas";

type Statement = RunReport["framework"]["definition"];

export type ReportFrameworkProps = {
  framework: RunReport["framework"];
  works: RunReport["works"];
  theoryChoices: RunReport["theoryChoices"];
  /** `committee.members.literature.name`, shown in the framework card. */
  memberName?: string;
  labels: {
    sectionFramework: string;
    sectionTheory: string;
    /** `report.followed_brief_label`. */
    followedBrief: string;
    /** `report.framework_revised_note`. */
    frameworkRevisedNote: string;
    /** `report.empty_search_note`. */
    emptySearchNote: string;
  };
};

function StatementView({
  statement,
  titles,
  emptySearchNote,
}: {
  statement: Statement;
  titles: Readonly<Record<string, string>>;
  emptySearchNote: string;
}) {
  return (
    <>
      <span>{statement.text}</span>
      {statement.citations.length > 0 ? (
        <span className="ml-2 text-xs text-muted-foreground">
          [
          {statement.citations
            .map((key) => (Object.hasOwn(titles, key) ? titles[key] : key))
            .join("; ")}
          ]
        </span>
      ) : null}
      {statement.emptySearchBasis.length > 0 ? (
        <span className="ml-2 text-xs text-muted-foreground">{emptySearchNote}</span>
      ) : null}
    </>
  );
}

/** Construct framework with its citations, and the theory choices. */
export function ReportFramework({ framework, works, theoryChoices, memberName, labels }: ReportFrameworkProps) {
  const titles = Object.fromEntries(works.map((w) => [w.workKey, w.title]));
  const view = (s: Statement) => (
    <StatementView statement={s} titles={titles} emptySearchNote={labels.emptySearchNote} />
  );
  return (
    <>
      <ReportSection id="framework" heading={labels.sectionFramework}>
        <EvidenceCard
          stage="literature"
          {...(memberName === undefined ? {} : { title: memberName })}
          statement={
            <>
              {framework.revisedAfterTheory === true ? (
                <p className="m-0 mb-1 text-sm italic">{labels.frameworkRevisedNote}</p>
              ) : null}
              <p className="m-0">{view(framework.definition)}</p>
            </>
          }
        >
          <ul className="flex flex-col gap-3">
            {framework.dimensions.map((dimension) => (
              <li key={dimension.id} className="min-w-0 border-t border-border pt-3 first:border-t-0 first:pt-0">
                <h4 className="font-heading text-[17px] font-bold">{dimension.name}</h4>
                <p className="text-[14.5px]">{view(dimension.definition)}</p>
                <ul className="mt-1 ml-4 list-disc text-sm text-muted-foreground">
                  {dimension.indicators.map((indicator) => (
                    <li key={indicator.id}>{view(indicator.description)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </EvidenceCard>
      </ReportSection>
      {theoryChoices.length === 0 ? null : (
        <ReportSection id="theory" heading={labels.sectionTheory}>
          <ul className="flex flex-col gap-4">
            {theoryChoices.map((choice) => (
              <li key={choice.id} className="min-w-0">
                <p className="font-medium">{choice.point}</p>
                <ol className="ml-4 list-decimal text-sm">
                  {choice.alternatives.map((alternative, i) => (
                    <li
                      key={i}
                      data-chosen={i === choice.resolution.alternativeIndex ? "true" : undefined}
                      className={i === choice.resolution.alternativeIndex ? "font-semibold" : undefined}
                    >
                      {view(alternative)}
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-muted-foreground" data-by={choice.resolution.by}>
                  {choice.resolution.by}
                </p>
                {choice.resolution.by === "committee" && choice.resolution.followedBrief === true ? (
                  <p className="text-sm">
                    <span data-slot="followed-brief">{labels.followedBrief}</span>
                    {choice.resolution.rationale === undefined ? null : (
                      <span className="ml-2">{choice.resolution.rationale}</span>
                    )}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </ReportSection>
      )}
    </>
  );
}
