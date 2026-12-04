import { useId, type CSSProperties, type ReactNode } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { SeatState } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";

export type FloorCardProps = {
  stage: StageName;
  memberName: string;
  roleName: string;
  eyebrow: string;
  state: Extract<SeatState, "working" | "asking">;
  statusLabel: string;
  /** Step progress (for example "Step 2 of 8", numbers through MonoNumber); built by the caller. */
  stepProgress?: ReactNode;
  children?: ReactNode;
};

const NAME_CLASSES = "font-heading text-title [overflow-wrap:anywhere]";

function memberVars(look: { color: string; tint: string }): CSSProperties {
  return { "--member-color": look.color, "--member-tint": look.tint } as CSSProperties;
}

/**
 * The member who has the floor: working (typing indicator) or asking (the
 * question panel as children). One heading per card: the member name is the
 * h2 only when there are no children, since QuestionPanel brings its own h2.
 */
export function FloorCard({
  stage,
  memberName,
  roleName,
  eyebrow,
  state,
  statusLabel,
  stepProgress,
  children,
}: FloorCardProps) {
  const id = useId();
  const look = AGENT_COLORS[stage];
  return (
    <section
      data-slot="floor-card"
      data-state={state}
      aria-labelledby={id}
      style={memberVars(look)}
      className="member-tint space-y-4 rounded-[1.5rem] border p-4 shadow-card min-[760px]:p-6"
    >
      <header className="flex min-w-0 items-center gap-4">
        <MemberPortrait
          stage={stage}
          state={state}
          className="size-[88px] min-[760px]:size-[124px]"
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
            <span>{eyebrow}</span>
            {stepProgress !== undefined ? (
              <span data-slot="floor-step-progress">{stepProgress}</span>
            ) : null}
          </span>
          {children === undefined ? (
            <h2 id={id} className={NAME_CLASSES}>
              {memberName}
            </h2>
          ) : (
            <p id={id} className={NAME_CLASSES}>
              {memberName}
            </p>
          )}
          <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {roleName}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <RunStateChip
              label={statusLabel}
              tone={state === "asking" ? "waiting" : "active"}
            />
            {state === "working" ? (
              <span className="typing-dots text-muted-foreground" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            ) : null}
          </span>
        </div>
      </header>
      {children}
    </section>
  );
}
