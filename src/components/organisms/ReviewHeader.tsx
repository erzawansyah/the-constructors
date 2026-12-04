import Link from "next/link";
import type { ReactNode } from "react";

import { DisclaimerText } from "@/components/atoms/DisclaimerText";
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
};

/** Header of the Review_Page: name, tier badge, disclaimers, tier note, report link. */
export function ReviewHeader({
  name,
  tier,
  badgeLabel,
  badgeTemplate,
  disclaimers,
  tierNote,
  report,
  renameSlot,
}: ReviewHeaderProps) {
  return (
    <header data-slot="review-header" className="flex min-w-0 flex-col gap-3">
      <h1 className="break-words text-2xl font-semibold">{name}</h1>
      <ValidityBadge tier={tier} label={badgeLabel} template={badgeTemplate} />
      {disclaimers.map((text, index) => (
        <DisclaimerText key={index} text={text} />
      ))}
      <p data-slot="tier-note" className="text-sm text-muted-foreground">
        {tierNote}
      </p>
      {report === null ? null : (
        <Link href={report.href} className="text-sm underline">
          {report.label}
        </Link>
      )}
      {renameSlot}
    </header>
  );
}
