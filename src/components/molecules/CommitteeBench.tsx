import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { iconFor } from "@/components/molecules/stage-status-icons";
import { TemplateText } from "@/components/molecules/TemplateText";
import type { StageDisplayStatus, Tone } from "@/lib/run-screen/view";
import { seatStateFor, type SeatState } from "@/lib/visual/seat-state";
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
  currentStage: StageName | null;
  items: CommitteeBenchItem[];
  /** Raw `run_page.step_progress_template`, placeholders `{n}` and `{total}` unfilled. */
  stepProgressTemplate: string;
};

function isFinished(state: SeatState): boolean {
  return state === "done" || state === "answered";
}

/** Ring around the current seat, by its state (the card-colour gap, then the state colour). */
const CURRENT_RING: Partial<Record<SeatState, string>> = {
  working: "shadow-[0_0_0_3px_var(--card),0_0_0_5.5px_var(--accent-mark)]",
  asking: "shadow-[0_0_0_3px_var(--card),0_0_0_6px_var(--waiting)]",
};

/**
 * The eight committee members in stage order, as one row of overlapping portraits (one ordered
 * list). Finished members are in colour with a check, members not started are grey, and the
 * current member (aria-current="step") steps forward: larger, raised, with its state ring.
 * Beside the row: the step progress, the featured member's name, role and status chip; under it
 * the progress line. The featured member is the current one, otherwise the last member that has
 * started (the Reporter once the run has finished), otherwise the first. Every member's name, role
 * and status stay in the list as visually hidden text. Presentational: text arrives through props.
 */
export function CommitteeBench({
  heading,
  currentStage,
  items,
  stepProgressTemplate,
}: CommitteeBenchProps) {
  const finished = items.filter((i) => isFinished(seatStateFor(i.status))).length;
  const share = items.length === 0 ? 0 : (finished / items.length) * 100;
  const currentIndex =
    currentStage === null ? -1 : items.findIndex((i) => i.key === currentStage);
  const lastStarted = items.findLastIndex((i) => i.status !== "not_started");
  const featuredIndex =
    currentIndex >= 0 ? currentIndex : lastStarted >= 0 ? lastStarted : 0;
  const featured = items[featuredIndex];
  const half = items.length / 2;

  return (
    <section data-slot="committee-bench" aria-label={heading} className="space-y-3">
      <h2 className="font-display text-base font-semibold">{heading}</h2>
      <div
        data-slot="bench-card"
        className="relative flex min-w-0 flex-wrap items-center gap-x-[22px] gap-y-3.5 rounded-[24px] border bg-card px-4 py-4 shadow-card min-[480px]:px-[22px] min-[480px]:py-[18px]"
      >
        <ol data-slot="bench-row" className="flex shrink-0 flex-nowrap items-center pl-2.5">
          {items.map((item, index) => {
            const state = seatStateFor(item.status);
            const current = index === currentIndex;
            const ring = current ? CURRENT_RING[state] : undefined;
            return (
              <li
                key={item.key}
                data-stage={item.key}
                data-state={state}
                aria-current={current ? "step" : undefined}
                className={
                  "group relative flex shrink-0 rounded-full motion-safe:transition-transform motion-safe:hover:-translate-y-[3px] hover:z-20 " +
                  (current
                    ? "z-10 mr-1.5 -ml-1 " +
                    (ring ?? "shadow-[0_0_0_3px_var(--card)]") +
                    (ring ? " [&_[data-slot=portrait-ring]]:hidden" : "")
                    : // The state badge sits above the next, overlapping seat.
                    "-ml-2.5 shadow-[0_0_0_2.5px_var(--card)] [&_[data-slot=seat-badge]]:z-5")
                }
              >
                <MemberPortrait
                  stage={item.key}
                  // Answered counts as finished here: colour and the kept check badge.
                  state={state === "answered" ? "done" : state}
                  hideProp
                  className={current ? "size-14" : "size-10"}
                />
                <span
                  data-slot="bench-tip"
                  aria-hidden="true"
                  className={
                    "pointer-events-none absolute bottom-[calc(100%+8px)] z-30 hidden flex-col rounded-lg bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background shadow-md group-focus-within:flex group-hover:flex " +
                    (index < half ? "left-0" : "right-0")
                  }
                >
                  <span className="font-semibold">{item.memberName}</span>
                  <span>{item.statusLabel}</span>
                </span>
                <span data-slot="bench-text" className="sr-only">
                  <span>{item.memberName}</span> <span>{item.roleName}</span>{" "}
                  <span>{item.statusLabel}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {featured !== undefined ? (
          <div
            data-slot="bench-detail"
            data-stage={featured.key}
            className="flex min-w-0 flex-[1_1_200px] flex-col gap-1"
          >
            <span
              data-slot="bench-step"
              className="w-full min-w-0 font-mono text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]"
            >
              <TemplateText
                templateName="run_page.step_progress_template"
                template={stepProgressTemplate}
                values={{
                  n: <MonoNumber value={featuredIndex + 1} />,
                  total: <MonoNumber value={items.length} />,
                }}
              />
            </span>
            <span className="w-full min-w-0 font-display text-xl leading-tight font-bold [overflow-wrap:anywhere]">
              {featured.memberName}
            </span>
            <span className="w-full min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {featured.roleName}
            </span>
            {/* The chip may wrap inside its cell (the badge default is nowrap, fixed height). */}
            <span
              data-slot="bench-chip"
              className="mt-0.5 flex min-w-0 max-w-full [&>[data-slot=run-state-chip]]:h-auto [&>[data-slot=run-state-chip]]:min-w-0 [&>[data-slot=run-state-chip]]:max-w-full [&>[data-slot=run-state-chip]]:whitespace-normal [&>[data-slot=run-state-chip]]:py-0.5 [&>[data-slot=run-state-chip]]:[overflow-wrap:anywhere]"
            >
              <RunStateChip
                label={featured.statusLabel}
                tone={featured.tone}
                icon={iconFor(featured.status)}
              />
            </span>
          </div>
        ) : null}
        <div
          aria-hidden="true"
          data-slot="bench-progress"
          className="h-1.5 w-full basis-full overflow-hidden rounded-full bg-border"
        >
          <div className="h-full rounded-full bg-accent-mark" style={{ width: `${share}%` }} />
        </div>
      </div>
    </section>
  );
}
