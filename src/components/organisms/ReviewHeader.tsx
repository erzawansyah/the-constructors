import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { DisclaimerBox } from "@/components/molecules/DisclaimerBox";
import { LadderGauge } from "@/components/molecules/LadderGauge";
import { ValidityBadge } from "@/components/molecules/ValidityBadge";

export type ReviewHeaderProps = {
  name: string;
  tier: number;
  /** Resolved rung label. */
  badgeLabel: string;
  /** Raw `badge.rung_template`. */
  badgeTemplate: string;
  /** `screening_draft_disclaimer`, then `business_disclaimer` for a Business scale. */
  disclaimers: readonly string[];
  /** `review.tier_note`: edited items were not screened again. */
  tierNote: string;
  /** Link to the report page, or null when the run has no report. */
  report: { href: string; label: string } | null;
  /** The rename form, passed in by the page. */
  renameSlot: ReactNode;
  /** Back link at the top (the dashboard); omitted when absent. */
  back?: { href: string; label: string };
  /** Status chip text (`dashboard.status_draft`); omitted when absent. */
  statusLabel?: string;
  /** Small muted line above the name (`review.heading`); omitted when absent. */
  eyebrow?: string;
};

/**
 * Header of the Review_Page ("Committee in Color"): back link, status chip and
 * eyebrow, the name as the large Fraunces h1, the pips and rung badge with the
 * report link inline, the disclaimers in one box, the tier note and the rename
 * form.
 */
export function ReviewHeader({
  name,
  tier,
  badgeLabel,
  badgeTemplate,
  disclaimers,
  tierNote,
  report,
  renameSlot,
  back,
  statusLabel,
  eyebrow,
}: ReviewHeaderProps) {
  return (
    <header data-slot="review-header" className="flex min-w-0 max-w-[820px] flex-col gap-3.5">
      {back === undefined ? null : (
        <Link
          href={back.href}
          data-slot="review-back"
          className="inline-flex min-h-11 items-center gap-1.5 self-start text-[14.5px] font-[650] text-accent-mark underline-offset-[3px] hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {back.label}
        </Link>
      )}
      {statusLabel === undefined && eyebrow === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2.5">
          {statusLabel === undefined ? null : (
            <span
              data-slot="review-status"
              className="inline-flex items-center rounded-full bg-muted px-3 py-1 text-[13px] font-[650]"
            >
              {statusLabel}
            </span>
          )}
          {eyebrow === undefined ? null : (
            <span data-slot="review-eyebrow" className="text-sm font-[650] text-muted-foreground">
              {eyebrow}
            </span>
          )}
        </div>
      )}
      <h1 className="m-0 font-heading text-[36px] leading-[1.02] font-bold break-words min-[600px]:text-[44px] min-[1000px]:text-[52px]">
        {name}
      </h1>
      <span className="flex flex-wrap items-center gap-2.5">
        <LadderGauge tier={tier} />
        <ValidityBadge tier={tier} label={badgeLabel} template={badgeTemplate} />
        {report === null ? null : (
          <Link
            href={report.href}
            className="text-[14.5px] font-[650] text-accent-mark underline underline-offset-[3px] hover:text-foreground"
          >
            {report.label}
          </Link>
        )}
      </span>
      <DisclaimerBox texts={disclaimers} />
      <p data-slot="tier-note" className="m-0 text-[13.5px] text-muted-foreground">
        {tierNote}
      </p>
      {renameSlot}
    </header>
  );
}
