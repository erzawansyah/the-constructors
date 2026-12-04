import { createElement, useId } from "react";
import {
  Ban,
  Check,
  CircleX,
  FileText,
  FlaskConical,
  Gavel,
  MessageCircleQuestion,
  MessageSquare,
  PenLine,
  Search,
  Share2,
  Type,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";

import {
  AGENT_COLORS,
  PORTRAIT_CIRCLE,
  PORTRAIT_CLIP_TOP,
  PORTRAIT_VIEWBOX,
  paintFor,
  portraitParts,
  type PropIconName,
} from "@/lib/visual/portrait-geometry";
import type { SeatState } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";

export type MemberPortraitProps = {
  stage: StageName;
  state: SeatState;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Leaves out the prop chip (the home committee stack); shown by default. */
  hideProp?: boolean;
};

const SIZE_CLASSES = { sm: "size-9", md: "size-[58px]", lg: "size-[124px]" } as const;

const PROP_ICONS: Record<PropIconName, LucideIcon> = {
  MessageSquare,
  Search,
  PenLine,
  Type,
  Gavel,
  Share2,
  FlaskConical,
  FileText,
};

/** Portrait colour treatment per state. */
const GRAYSCALE: Record<SeatState, string> = {
  idle: "grayscale opacity-45",
  working: "",
  asking: "",
  done: "",
  answered: "",
  cancelled: "grayscale",
  failed: "grayscale",
};

/** Ring drawn inside the edge of the portrait (inset shadow, so it never widens the box). */
const RING_CLASSES: Partial<Record<SeatState, string>> = {
  working: "shadow-[inset_0_0_0_3px_var(--accent-mark)]",
  asking:
    "shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--foreground)]",
  failed: "shadow-[inset_0_0_0_3px_var(--dropped)]",
};

const BADGES: Partial<
  Record<SeatState, { icon: LucideIcon; className: string }>
> = {
  asking: { icon: MessageCircleQuestion, className: "bg-waiting text-ink-on-waiting" },
  done: { icon: Check, className: "bg-kept text-on-kept" },
  cancelled: { icon: Ban, className: "bg-muted text-muted-foreground" },
  failed: { icon: CircleX, className: "bg-card text-dropped" },
};

/**
 * A committee member's half-body portrait: flat faceted vector drawn from
 * PORTRAIT_GEOMETRY inside a circle in the member colour, a prop icon and a
 * state badge. Decorative (aria-hidden, no text): the status text next to it
 * carries the meaning.
 */
export function MemberPortrait({
  stage,
  state,
  size = "md",
  className,
  hideProp = false,
}: MemberPortraitProps) {
  const clipId = useId();
  const look = AGENT_COLORS[stage];
  const badge = BADGES[state];
  const ring = RING_CLASSES[state];
  const PropIcon = PROP_ICONS[look.prop];

  return (
    <span
      data-slot="member-portrait"
      data-stage={stage}
      data-state={state}
      aria-hidden="true"
      className={cn(
        "relative inline-block shrink-0 rounded-full",
        SIZE_CLASSES[size],
        className,
      )}
    >
      <svg
        viewBox={PORTRAIT_VIEWBOX}
        focusable="false"
        className={cn("size-full", GRAYSCALE[state])}
      >
        <defs>
          {createElement(
            "clipPath",
            { id: clipId },
            createElement("circle", PORTRAIT_CIRCLE),
            createElement("rect", PORTRAIT_CLIP_TOP),
          )}
        </defs>
        {createElement("circle", { ...PORTRAIT_CIRCLE, fill: look.color })}
        <g clipPath={`url(#${clipId})`}>
          {portraitParts(stage).map((part, index) =>
            createElement(part.tag, {
              key: index,
              ...part.attrs,
              fill: paintFor(stage, part.paint),
            }),
          )}
        </g>
      </svg>
      {ring ? (
        <span
          data-slot="portrait-ring"
          className={cn("pointer-events-none absolute inset-0 rounded-full", ring)}
        />
      ) : null}
      {state === "working" ? <span className="seat-ring" /> : null}
      {hideProp ? null : (
        <span
          data-slot="portrait-prop"
          className="absolute -bottom-0.5 -left-0.5 grid size-[32%] place-items-center rounded-full border border-card"
          style={{ backgroundColor: look.tint, color: look.shirt }}
        >
          <PropIcon className="size-[62%]" />
        </span>
      )}
      {badge ? (
        <span
          data-slot="seat-badge"
          className={cn(
            "absolute -right-0.5 -bottom-0.5 grid size-[34%] place-items-center rounded-full",
            badge.className,
          )}
        >
          <badge.icon className="size-[70%]" />
        </span>
      ) : null}
    </span>
  );
}
