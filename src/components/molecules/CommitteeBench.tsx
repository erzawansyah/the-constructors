import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { iconFor } from "@/components/molecules/stage-status-icons";
import type { StageDisplayStatus, Tone } from "@/lib/run-screen/view";
import { seatStateFor } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";

export type CommitteeBenchItem = {
  key: StageName;
  memberName: string;
  roleName: string;
  statusLabel: string;
  tone: Tone;
  status: StageDisplayStatus;
};

export type CommitteeBenchProps = {
  heading: string;
  currentStepLabel: string;
  currentStage: StageName | null;
  items: CommitteeBenchItem[];
  /** Below 760 px: portraits in one row, name, role and status visually hidden (`sr-only`) but still in the tree. */
  compact?: boolean;
};

/** The eight committee members in stage order. Presentational: text arrives through props. */
export function CommitteeBench({
  heading,
  currentStepLabel,
  currentStage,
  items,
  compact = false,
}: CommitteeBenchProps) {
  // Compact: below 760 px the portraits sit in one row and the text stays in the tree for screen readers.
  const hideText = compact ? "max-[759px]:sr-only " : "";
  const finished = items.filter((i) => {
    const state = seatStateFor(i.status);
    return state === "done" || state === "answered";
  }).length;
  const share = items.length === 0 ? 0 : (finished / items.length) * 100;

  return (
    <section data-slot="committee-bench" aria-label={heading} className="space-y-3">
      <h2 className="font-display text-base font-semibold">{heading}</h2>
      <div className="relative">
        <div
          aria-hidden="true"
          className="absolute inset-x-6 top-7 hidden h-0.5 rounded-full bg-border min-[760px]:block"
        >
          <div className="h-full rounded-full bg-accent-mark" style={{ width: `${share}%` }} />
        </div>
        <ol
          className={
            "relative grid gap-3 min-[760px]:grid-cols-8 " +
            (compact ? "grid-cols-8 gap-1" : "grid-cols-1")
          }
        >
          {items.map((item) => {
            const state = seatStateFor(item.status);
            const current = currentStage !== null && item.key === currentStage;
            return (
              <li
                key={item.key}
                data-stage={item.key}
                data-state={state}
                aria-current={current ? "step" : undefined}
                className={
                  "flex min-w-0 items-center gap-3 rounded-lg border border-l-4 bg-card px-3 py-2 " +
                  "min-[760px]:flex-col min-[760px]:px-1.5 min-[760px]:text-center " +
                  (compact ? "max-[759px]:flex-col max-[759px]:justify-center max-[759px]:gap-0 max-[759px]:border-0 max-[759px]:px-0 " : "") +
                  (compact && current ? "max-[759px]:shadow-[inset_0_-3px_0_var(--accent-mark)] " : "") +
                  (current ? "border-l-accent-mark" : "border-l-transparent")
                }
              >
                <MemberPortrait
                  stage={item.key}
                  state={state}
                  className="size-9 min-[760px]:size-[58px]"
                />
                <span
                  data-slot="bench-text"
                  className={hideText + "flex w-full min-w-0 flex-col gap-1 min-[760px]:items-center"}
                >
                  <span className="w-full min-w-0 font-display font-semibold [overflow-wrap:anywhere] min-[760px]:text-center">
                    {item.memberName}
                  </span>
                  <span className="w-full min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere] min-[760px]:text-center">
                    {item.roleName}
                  </span>
                  {current ? (
                    <span className="w-full min-w-0 text-sm text-accent-mark [overflow-wrap:anywhere] min-[760px]:text-center">
                      {currentStepLabel}
                    </span>
                  ) : null}
                  {/* The chip may wrap inside its column (the badge default is nowrap, fixed height). */}
                  <span
                    data-slot="bench-chip"
                    className="flex min-w-0 max-w-full min-[760px]:justify-center [&>[data-slot=run-state-chip]]:h-auto [&>[data-slot=run-state-chip]]:min-w-0 [&>[data-slot=run-state-chip]]:max-w-full [&>[data-slot=run-state-chip]]:whitespace-normal [&>[data-slot=run-state-chip]]:py-0.5 [&>[data-slot=run-state-chip]]:text-center [&>[data-slot=run-state-chip]]:[overflow-wrap:anywhere]"
                  >
                    <RunStateChip
                      label={item.statusLabel}
                      tone={item.tone}
                      icon={iconFor(item.status)}
                    />
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
