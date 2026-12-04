import type { CSSProperties } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";

/** True when `stage` is a committee stage (a key of the member colours). */
export function isCommitteeStage(stage: string): stage is StageName {
  return Object.hasOwn(AGENT_COLORS, stage);
}

export type MemberChipProps = {
  stage: StageName;
  /** Resolved member name (`committee.members.<stage>.name`). */
  name: string;
};

/**
 * A committee member named in a table: the member's tint behind the name (text
 * never sits on the full member colour), a small decorative portrait, and the
 * raw stage code in `data-stage` and the title.
 */
export function MemberChip({ stage, name }: MemberChipProps) {
  const look = AGENT_COLORS[stage];
  return (
    <span
      data-slot="stage-chip"
      data-stage={stage}
      title={stage}
      style={{ "--member-color": look.color, "--member-tint": look.tint } as CSSProperties}
      className="member-tint inline-flex max-w-full items-center gap-1.5 rounded-full border py-0.5 pr-3 pl-0.5 text-[13px] font-[650]"
    >
      <MemberPortrait stage={stage} state="answered" className="size-6" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </span>
  );
}

/** The chip when the stage is a committee member with a known name, else the raw code. */
export function StageCell({
  stage,
  memberNames,
}: {
  stage: string;
  memberNames?: Readonly<Partial<Record<string, string>>>;
}) {
  const name = memberNames?.[stage];
  return name !== undefined && isCommitteeStage(stage) ? (
    <MemberChip stage={stage} name={name} />
  ) : (
    <code>{stage}</code>
  );
}
