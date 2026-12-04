import type { CSSProperties } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { cn } from "@/lib/utils";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";

export type CommitteeParadeProps = {
  /** "color": every member in colour. "idle": every member grey (empty and not-found states). */
  tone?: "color" | "idle";
  /** "lg" for page heroes, "md" inside cards and empty states. */
  size?: "md" | "lg";
  className?: string;
};

const SEAT_SIZE = {
  md: "size-10 min-[480px]:size-12",
  lg: "size-10 min-[480px]:size-14 min-[760px]:size-[72px]",
} as const;

/**
 * The eight committee members side by side in committee order, in a gentle
 * wave. Decorative (aria-hidden, no text). When motion is allowed each
 * portrait bobs slowly, offset by its place in the row. Eight seats fit a
 * 360 CSS px viewport (8 x 40 px minus the overlaps). The gap ring between
 * seats takes the page colour; on a card, set `--parade-ring` to the card colour.
 */
export function CommitteeParade({ tone = "color", size = "lg", className }: CommitteeParadeProps) {
  return (
    <span
      data-slot="committee-parade"
      data-tone={tone}
      aria-hidden="true"
      className={cn("flex min-w-0 items-start justify-center pb-2", className)}
    >
      {COMMITTEE_STAGES.map((stage, index) => (
        <span
          key={stage}
          data-slot="parade-seat"
          style={{ "--seat": index } as CSSProperties}
          className={cn(
            "parade-seat relative -ml-1.5 flex rounded-full bg-(--parade-ring,var(--background)) shadow-[0_0_0_3px_var(--parade-ring,var(--background))] first:ml-0",
            index % 2 === 1 ? "top-2" : "top-0",
          )}
        >
          <MemberPortrait
            stage={stage}
            state={tone === "idle" ? "idle" : "answered"}
            hideProp
            className={SEAT_SIZE[size]}
          />
        </span>
      ))}
    </span>
  );
}
