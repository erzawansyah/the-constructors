import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { iconFor } from "@/components/molecules/stage-status-icons";
import { TemplateText } from "@/components/molecules/TemplateText";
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
  /** Raw `run_page.steps_not_started_template`, placeholder `{n}` unfilled. */
  moreStepsTemplate: string;
};

/** A step that has not started yet, unless it is the current one. */
function isCollapsed(item: CommitteeBenchItem, current: boolean): boolean {
  return item.status === "not_started" && !current;
}

/**
 * The eight committee members in stage order, as one list. Every step that has started (and the
 * current one) is a full-width row with portrait, name, role and status chip; the steps that have
 * not started collapse into one compact row of small greyscale portraits with a count. The list
 * keeps all eight members in stage order, and the text of a collapsed step stays in the tree for
 * assistive technology. Presentational: text arrives through props.
 */
export function CommitteeBench({
  heading,
  currentStepLabel,
  currentStage,
  items,
  moreStepsTemplate,
}: CommitteeBenchProps) {
  const finished = items.filter((i) => {
    const state = seatStateFor(i.status);
    return state === "done" || state === "answered";
  }).length;
  const share = items.length === 0 ? 0 : (finished / items.length) * 100;
  const collapsedKeys = items
    .filter((i) => isCollapsed(i, currentStage !== null && i.key === currentStage))
    .map((i) => i.key);
  const lastCollapsed = collapsedKeys[collapsedKeys.length - 1];

  return (
    <section data-slot="committee-bench" aria-label={heading} className="space-y-3">
      <h2 className="font-display text-base font-semibold">{heading}</h2>
      <div
        aria-hidden="true"
        className="h-0.5 w-full overflow-hidden rounded-full bg-border"
      >
        <div className="h-full rounded-full bg-accent-mark" style={{ width: `${share}%` }} />
      </div>
      <ol className="flex min-w-0 flex-wrap items-center gap-2">
        {items.map((item) => {
          const state = seatStateFor(item.status);
          const current = currentStage !== null && item.key === currentStage;
          if (isCollapsed(item, current)) {
            return (
              <li
                key={item.key}
                data-stage={item.key}
                data-state={state}
                data-collapsed="true"
                className="order-2 flex min-w-0 items-center gap-2"
              >
                <MemberPortrait stage={item.key} state={state} hideProp className="size-8" />
                <span data-slot="bench-text" className="sr-only">
                  <span>{item.memberName}</span> <span>{item.roleName}</span>{" "}
                  <span>{item.statusLabel}</span>
                </span>
                {item.key === lastCollapsed ? (
                  <span
                    data-slot="bench-more"
                    aria-hidden="true"
                    className="ml-1 text-sm text-muted-foreground"
                  >
                    <TemplateText
                      templateName="run_page.steps_not_started_template"
                      template={moreStepsTemplate}
                      values={{ n: <MonoNumber value={collapsedKeys.length} /> }}
                    />
                  </span>
                ) : null}
              </li>
            );
          }
          return (
            <li
              key={item.key}
              data-stage={item.key}
              data-state={state}
              aria-current={current ? "step" : undefined}
              className={
                "order-1 grid w-full min-w-0 basis-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 " +
                "rounded-[18px] border px-3 py-2.5 min-[560px]:grid-cols-[auto_minmax(0,1fr)_auto] " +
                (current
                  ? "border-accent-mark bg-[color-mix(in_oklch,var(--accent-mark)_8%,var(--card))] shadow-[inset_0_0_0_1px_var(--accent-mark)]"
                  : "bg-card")
              }
            >
              <MemberPortrait
                stage={item.key}
                state={state}
                className="row-span-2 size-10 min-[560px]:row-span-1"
              />
              <span data-slot="bench-text" className="flex min-w-0 flex-col gap-0.5">
                <span className="w-full min-w-0 font-display font-semibold [overflow-wrap:anywhere]">
                  {item.memberName}
                </span>
                <span className="w-full min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {item.roleName}
                </span>
                {current ? (
                  <span
                    data-slot="bench-now"
                    className="w-full min-w-0 text-sm font-medium text-accent-mark [overflow-wrap:anywhere]"
                  >
                    {currentStepLabel}
                  </span>
                ) : null}
              </span>
              {/* The chip may wrap inside its cell (the badge default is nowrap, fixed height). */}
              <span
                data-slot="bench-chip"
                className="col-start-2 flex min-w-0 max-w-full min-[560px]:col-start-3 min-[560px]:justify-end [&>[data-slot=run-state-chip]]:h-auto [&>[data-slot=run-state-chip]]:min-w-0 [&>[data-slot=run-state-chip]]:max-w-full [&>[data-slot=run-state-chip]]:whitespace-normal [&>[data-slot=run-state-chip]]:py-0.5 [&>[data-slot=run-state-chip]]:[overflow-wrap:anywhere]"
              >
                <RunStateChip
                  label={item.statusLabel}
                  tone={item.tone}
                  icon={iconFor(item.status)}
                />
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
