import { RunStateChip } from "@/components/atoms/RunStateChip";
import { iconFor } from "@/components/molecules/stage-status-icons";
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
                (current ? "border-l-accent-mark" : "border-l-transparent")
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
