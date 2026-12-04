import type { CSSProperties } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { RunStateChip } from "@/components/atoms/RunStateChip";
import { iconFor } from "@/components/molecules/stage-status-icons";
import type { StageDisplayStatus, Tone } from "@/lib/run-screen/view";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import { seatStateFor } from "@/lib/visual/seat-state";
import type { StageName } from "@/pipeline/registry";

export type MinutesItem = {
  key: StageName;
  memberName: string;
  roleName: string;
  statusLabel: string;
  tone: Tone;
  status: StageDisplayStatus;
  summary?: string | null;
};

export type MinutesListProps = {
  heading: string;
  items: MinutesItem[];
};

/** Members that have started, in the given (stage) order. Text arrives through props. */
export function MinutesList({ heading, items }: MinutesListProps) {
  const started = items.filter((i) => i.status !== "not_started");
  return (
    <section data-slot="minutes-list" aria-label={heading} className="space-y-3">
      <h2 className="font-display text-base font-semibold">{heading}</h2>
      <ol className="space-y-3">
        {started.map((item) => (
          <li
            key={item.key}
            data-stage={item.key}
            style={
              {
                "--member-color": AGENT_COLORS[item.key].color,
                "--member-tint": AGENT_COLORS[item.key].tint,
              } as CSSProperties
            }
            className="member-tint flex min-w-0 items-start gap-3 rounded-2xl border px-3 py-2 shadow-[inset_4px_0_0_var(--member-color)]"
          >
            <MemberPortrait stage={item.key} state={seatStateFor(item.status)} className="size-9 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-display font-semibold [overflow-wrap:anywhere]">
                {item.memberName}
              </span>
              <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                {item.roleName}
              </span>
              <span className="flex min-w-0">
                <RunStateChip label={item.statusLabel} tone={item.tone} icon={iconFor(item.status)} />
              </span>
              {item.summary ? (
                <p className="text-sm [overflow-wrap:anywhere]">{item.summary}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
