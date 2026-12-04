import type { ReactNode } from "react";

export type ReportSectionProps = {
  /** Anchor id of the section. */
  id: string;
  /** Resolved heading text. */
  heading: string;
  children: ReactNode;
};

/** A report section: an anchored `section` named by its `h2`. */
export function ReportSection({ id, heading, children }: ReportSectionProps) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} data-slot="report-section" className="flex min-w-0 flex-col gap-[18px]">
      <h2
        id={headingId}
        className="font-heading text-[26px] leading-[1.05] font-bold break-words min-[760px]:text-[32px]"
      >
        {heading}
      </h2>
      {children}
    </section>
  );
}
