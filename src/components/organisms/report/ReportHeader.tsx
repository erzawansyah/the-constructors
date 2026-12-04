import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { PILL_OUTLINE_CLASS, PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";
import { DisclaimerBox } from "@/components/molecules/DisclaimerBox";
import { LadderGauge } from "@/components/molecules/LadderGauge";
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

/**
 * Report header ("Committee in Color"): the back link, the report heading as an
 * eyebrow over the scale name, the pips and rung badge, the disclaimers, the
 * tier note and the actions. From 800 px the validity ladder sits in its own
 * card on the right; below that it stacks under the text.
 */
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
    <header data-slot="report-header" className="flex min-w-0 flex-col gap-6">
      <Link
        href={backToRun.href}
        data-print="hide"
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-[14.5px] font-[650] text-accent-mark underline-offset-[3px] hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {backToRun.label}
      </Link>
      <div className="grid min-w-0 items-start gap-8 min-[800px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <p data-slot="report-eyebrow" className="m-0 text-sm font-[650] text-muted-foreground">
            {heading}
          </p>
          <h1 className="m-0 font-heading text-[38px] leading-none font-bold break-words min-[600px]:text-[48px] min-[1000px]:text-[56px]">
            {scaleName}
          </h1>
          <span className="flex flex-wrap items-center gap-2.5">
            <LadderGauge tier={tier} />
            <ValidityBadge tier={tier} label={rungLabels[tier]} template={badgeTemplate} />
          </span>
          <DisclaimerBox
            texts={businessDisclaimer === null ? [screeningDisclaimer] : [screeningDisclaimer, businessDisclaimer]}
          />
          <p data-slot="tier-note" className="m-0 text-[13.5px] text-muted-foreground">
            {tierNote}
          </p>
          <nav data-print="hide" className="flex flex-wrap items-center gap-2.5">
            {reviewLink === null ? null : (
              <Link href={reviewLink.href} className={PILL_PRIMARY_CLASS}>
                {reviewLink.label}
              </Link>
            )}
            <PrintButton label={printLabel} className={PILL_OUTLINE_CLASS} />
            <a href={exportLink.href} download className={PILL_OUTLINE_CLASS}>
              {exportLink.label}
            </a>
          </nav>
        </div>
        <section
          aria-label={ladderHeading}
          data-slot="report-ladder-card"
          className="flex min-w-0 flex-col gap-3.5 rounded-[28px] bg-card p-5 shadow-card min-[760px]:p-6"
        >
          <p aria-hidden="true" className="m-0 font-heading text-[22px] font-bold">
            {ladderHeading}
          </p>
          <ValidityLadderFull
            tier={tier}
            rungLabels={{ 0: rungLabels[0], 1: rungLabels[1], 2: rungLabels[2], 3: rungLabels[3], 4: rungLabels[4], 5: rungLabels[5] }}
            humanGate={humanGate}
            disclaimer={screeningDisclaimer}
            maxRungNote={maxRungNote}
            heading={ladderHeading}
          />
        </section>
      </div>
    </header>
  );
}
