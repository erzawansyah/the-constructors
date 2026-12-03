import { createElement } from "react";
import { Ban, Check, CircleX, MessageCircleQuestion } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";

import {
  MONOGRAMS,
  SEAT_SHAPE_GEOMETRY,
  SEAT_SHAPES,
} from "@/lib/visual/seat-shapes";
import type { SeatState } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";

export type MemberSeatProps = {
  stage: StageName;
  state: SeatState;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const SIZE_CLASSES = { sm: "size-8", md: "size-11", lg: "size-16" } as const;

/** Shape fill, outline and monogram colour per state (design.md "MemberSeat"). */
const SHAPE_CLASSES: Record<SeatState, { shape: string; mono: string }> = {
  idle: { shape: "fill-none stroke-border", mono: "fill-muted-foreground" },
  working: { shape: "fill-accent-mark stroke-none", mono: "fill-on-accent" },
  asking: {
    shape: "fill-waiting stroke-waiting-ink",
    mono: "fill-ink-on-waiting",
  },
  done: { shape: "fill-seat-done stroke-none", mono: "fill-foreground" },
  answered: { shape: "fill-muted stroke-none", mono: "fill-muted-foreground" },
  cancelled: { shape: "fill-muted stroke-none", mono: "fill-muted-foreground" },
  failed: { shape: "fill-none stroke-dropped", mono: "fill-foreground" },
};

const BADGES: Partial<
  Record<SeatState, { icon: LucideIcon; className: string }>
> = {
  asking: { icon: MessageCircleQuestion, className: "bg-ink-on-waiting text-waiting" },
  done: { icon: Check, className: "bg-kept text-on-kept" },
  cancelled: { icon: Ban, className: "bg-muted text-muted-foreground" },
  failed: { icon: CircleX, className: "bg-card text-dropped" },
};

/**
 * A committee member's seat: a fixed shape, a monogram and a state badge.
 * Decorative (aria-hidden): the status text next to it carries the meaning.
 */
export function MemberSeat({ stage, state, size = "md", className }: MemberSeatProps) {
  const geometry = SEAT_SHAPE_GEOMETRY[SEAT_SHAPES[stage]];
  const classes = SHAPE_CLASSES[state];
  const badge = BADGES[state];
  const strokeProps =
    state === "idle"
      ? { strokeWidth: 2, strokeDasharray: "5 4" }
      : { strokeWidth: 2 };

  return (
    <span
      data-slot="member-seat"
      data-stage={stage}
      data-state={state}
      aria-hidden="true"
      className={cn(
        "relative inline-grid shrink-0 place-items-center",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {state === "working" ? <span className="seat-ring" /> : null}
      <svg viewBox="0 0 64 64" focusable="false" className="relative size-full">
        {createElement(geometry.tag, {
          ...geometry.attrs,
          ...strokeProps,
          className: classes.shape,
        })}
        <text
          x="32"
          y="32"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="22"
          fontWeight="700"
          className={cn("font-display", classes.mono)}
        >
          {MONOGRAMS[stage]}
        </text>
      </svg>
      {badge ? (
        <span
          data-slot="seat-badge"
          className={cn(
            "absolute -right-1 -bottom-1 grid size-[40%] place-items-center rounded-full",
            badge.className,
          )}
        >
          <badge.icon className="size-[70%]" />
        </span>
      ) : null}
    </span>
  );
}
