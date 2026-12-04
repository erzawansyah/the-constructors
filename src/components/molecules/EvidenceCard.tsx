import type { ReactNode } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import type { StageName } from "@/pipeline/registry";

export type EvidenceFact = {
  /** Resolved label (a copy text or a method name from the data). */
  label: string;
  /** The value; metric numbers arrive already wrapped in MonoNumber or MetricValue. */
  value: ReactNode;
};

export type EvidenceCardProps = {
  stage: StageName;
  /** The card title (a resolved copy text); omitted when the section heading already names it. */
  title?: string;
  /** The member's name under the title; omitted when unknown. */
  memberName?: string;
  /** The honesty statement, shown in a muted rounded box. */
  statement?: ReactNode;
  /** Key numbers as a small key-value grid; empty or absent shows no grid. */
  facts?: readonly EvidenceFact[];
  children?: ReactNode;
};

/**
 * Opens an evidence section of the report: the member's decorative portrait,
 * the title in Fraunces, the member name, the statement and the key numbers.
 * The section's detailed tables follow as children.
 */
export function EvidenceCard({ stage, title, memberName, statement, facts, children }: EvidenceCardProps) {
  return (
    <article
      data-slot="evidence-card"
      data-stage={stage}
      className="flex min-w-0 flex-col gap-3.5 rounded-[24px] bg-card p-[18px] shadow-card min-[760px]:p-[22px]"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <MemberPortrait stage={stage} state="answered" size="md" hideProp />
        <div className="min-w-0">
          {title === undefined ? null : (
            <h3 className="font-heading text-[19px] leading-tight font-bold break-words min-[760px]:text-[21px]">
              {title}
            </h3>
          )}
          {memberName === undefined ? null : (
            <span data-slot="evidence-member" className="text-[13.5px] text-muted-foreground">
              {memberName}
            </span>
          )}
        </div>
      </div>
      {statement === undefined ? null : (
        <div data-slot="evidence-statement" className="rounded-[18px] bg-muted px-[18px] py-3.5 text-[14.5px]">
          {statement}
        </div>
      )}
      {facts === undefined || facts.length === 0 ? null : (
        <dl
          data-slot="evidence-facts"
          className="m-0 grid grid-cols-2 gap-3 min-[600px]:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]"
        >
          {facts.map((fact, i) => (
            <div key={i} className="min-w-0 rounded-[18px] px-4 py-3.5 shadow-[inset_0_0_0_1.5px_var(--border)]">
              <dt className="text-[12.5px] break-words text-muted-foreground">{fact.label}</dt>
              <dd className="m-0 text-lg [overflow-wrap:anywhere]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </article>
  );
}
