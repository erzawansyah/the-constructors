import {
  Ban,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleX,
  Flag,
  Loader,
  MessageCircleQuestion,
  MessageCircleReply,
  Undo2,
  type LucideIcon,
} from "lucide-react";

import { RunStateChip } from "@/components/atoms/RunStateChip";
import type { StageDisplayStatus, Tone } from "@/lib/run-screen/view";

export type StageListItem = {
  key: string;
  name: string;
  statusLabel: string;
  tone: Tone;
  icon: StageDisplayStatus;
};

export type StageListProps = {
  heading: string;
  currentStepLabel: string;
  currentStage: string | null;
  items: StageListItem[];
};

const STATUS_ICONS = new Map<StageDisplayStatus, LucideIcon>([
  ["not_started", CircleDashed],
  ["running", Loader],
  ["succeeded", CircleCheck],
  ["failed", CircleX],
  ["asked", MessageCircleQuestion],
  ["answered", MessageCircleReply],
  ["ended_early", Flag],
  ["looped_back", Undo2],
  ["abandoned", CirclePause],
  ["cancelled", Ban],
]);

function iconFor(status: StageDisplayStatus): LucideIcon {
  const icon = STATUS_ICONS.get(status);
  if (icon === undefined) {
    throw new Error(`No stage icon for attempt status "${String(status)}".`);
  }
  return icon;
}

/** Ordered stage list (Requirements 5.2 to 5.4, 5.8). Presentational: no lookup. */
export function StageList({
  heading,
  currentStepLabel,
  currentStage,
  items,
}: StageListProps) {
  return (
    <section data-slot="stage-list" aria-label={heading} className="space-y-2">
      <h2 className="text-base font-semibold">{heading}</h2>
      <ol className="space-y-2">
        {items.map((item) => {
          const current = currentStage !== null && item.key === currentStage;
          return (
            <li
              key={item.key}
              aria-current={current ? "step" : undefined}
              className={
                "flex flex-wrap items-center justify-between gap-2 rounded-md border border-l-4 px-3 py-2 " +
                (current ? "border-l-accent" : "border-l-transparent")
              }
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.name}
                {current ? (
                  <span className="ml-2 text-sm text-muted-foreground">
                    {currentStepLabel}
                  </span>
                ) : null}
              </span>
              <RunStateChip
                label={item.statusLabel}
                tone={item.tone}
                icon={iconFor(item.icon)}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
