import Link from "next/link";

import { DisclaimerText } from "@/components/atoms/DisclaimerText";
import { PrintButton } from "@/components/molecules/PrintButton";
import { ValidityBadge } from "@/components/molecules/ValidityBadge";
import { ValidityLadderFull } from "@/components/molecules/ValidityLadderFull";

export type ReportHeaderProps = {
  /** Page heading text and the scale name from the report. */
  heading: string;
  scaleName: string;
  tier: number;
  badgeTemplate: string;
  /** Rung labels 0 to 5. */
  rungLabels: readonly [string, string, string, string, string, string];
  humanGate: string;
  maxRungNote: string;
  ladderHeading: string;
  /** `screening_draft_disclaimer`, always shown. */
  screeningDisclaimer: string;
  /** `business_disclaimer`, or null for a Scientist. */
  businessDisclaimer: string | null;
  /** `review.tier_note`. */
  tierNote: string;
  backToRun: { href: string; label: string };
  /** Link to the review page of the scale, or null when it is gone. */
  reviewLink: { href: string; label: string } | null;
  exportLink: { href: string; label: string };
  printLabel: string;
};

/** Report header: disclaimers, tier badge and ladder, tier note, links. */
export function ReportHeader({
  heading,
  scaleName,
  tier,
  badgeTemplate,
  rungLabels,
  humanGate,
  maxRungNote,
  ladderHeading,
  screeningDisclaimer,
  businessDisclaimer,
  tierNote,
  backToRun,
  reviewLink,
  exportLink,
  printLabel,
}: ReportHeaderProps) {
  return (
    <header data-slot="report-header" className="flex min-w-0 flex-col gap-3">
      <h1 className="text-2xl font-semibold">{heading}</h1>
      <p className="break-words text-lg">{scaleName}</p>
      <ValidityBadge tier={tier} label={rungLabels[tier]} template={badgeTemplate} />
      <DisclaimerText text={screeningDisclaimer} />
      {businessDisclaimer === null ? null : <DisclaimerText text={businessDisclaimer} />}
      <p data-slot="tier-note" className="text-sm text-muted-foreground">
        {tierNote}
      </p>
      <ValidityLadderFull
        tier={tier}
        rungLabels={{ 0: rungLabels[0], 1: rungLabels[1], 2: rungLabels[2], 3: rungLabels[3], 4: rungLabels[4], 5: rungLabels[5] }}
        humanGate={humanGate}
        disclaimer={screeningDisclaimer}
        maxRungNote={maxRungNote}
        heading={ladderHeading}
      />
      <nav data-print="hide" className="flex flex-wrap items-center gap-4 text-sm">
        <Link href={backToRun.href} className="underline">
          {backToRun.label}
        </Link>
        {reviewLink === null ? null : (
          <Link href={reviewLink.href} className="underline">
            {reviewLink.label}
          </Link>
        )}
        <a href={exportLink.href} download className="underline">
          {exportLink.label}
        </a>
        <PrintButton label={printLabel} />
      </nav>
    </header>
  );
}
