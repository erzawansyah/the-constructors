import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";

export type CommitteeStackProps = { note: string };

/**
 * The committee note under the home form (app-shell-design R-STACK): eight
 * overlapping member portraits in committee order (decorative) and the note
 * text. When motion is allowed, the stack spreads a little on hover and each
 * portrait lifts.
 */
export function CommitteeStack({ note }: CommitteeStackProps) {
  return (
    <div
      data-slot="committee-note"
      className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 text-[13.5px] text-muted-foreground"
    >
      <span data-slot="committee-stack" aria-hidden="true" className="group/stack flex flex-none pl-2">
        {COMMITTEE_STAGES.map((stage) => (
          <MemberPortrait
            key={stage}
            stage={stage}
            state="answered"
            size="sm"
            hideProp
            className="-ml-2 shadow-[0_0_0_2px_var(--card)] motion-safe:transition-[translate,margin] motion-safe:duration-250 motion-safe:group-hover/stack:-ml-0.5 motion-safe:hover:-translate-y-1"
          />
        ))}
      </span>
      <span className="min-w-0">{note}</span>
    </div>
  );
}
