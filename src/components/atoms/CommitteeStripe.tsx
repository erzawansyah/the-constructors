import { cn } from "@/lib/utils";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";

/**
 * A thin decorative band of the eight member colours in committee order: the
 * top edge of the home form and of the centered cards. Fills only, no text.
 */
export function CommitteeStripe({ className }: { className?: string }) {
  return (
    <span
      data-slot="committee-stripe"
      aria-hidden="true"
      className={cn("flex h-1.5 w-full", className)}
    >
      {COMMITTEE_STAGES.map((stage) => (
        <i
          key={stage}
          data-stage={stage}
          className="block h-full flex-1"
          style={{ backgroundColor: AGENT_COLORS[stage].color }}
        />
      ))}
    </span>
  );
}
