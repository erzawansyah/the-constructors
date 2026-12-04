import type { CSSProperties } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";

export type CommitteeRosterMember = {
  stage: StageName;
  /** Resolved `committee.members.<stage>.name`. */
  name: string;
  /** Resolved `stage_names.<stage>`: what the member does. */
  role: string;
};

export type CommitteeRosterProps = {
  /** Names the list for assistive technology (the home page passes `measure.committee_note`). */
  label: string;
  /** The members in committee order. */
  members: readonly CommitteeRosterMember[];
};

/**
 * The committee, one card per member in working order: the portrait with its
 * prop, the step number, the member name and the work the member does. Each
 * card sits on the member's tint; the member colour is a fill only (the soft
 * disc behind the number). Two columns on a phone, four from 760 px.
 */
export function CommitteeRoster({ label, members }: CommitteeRosterProps) {
  return (
    <section data-slot="committee-roster" aria-label={label} className="min-w-0">
      <ol className="grid min-w-0 grid-cols-2 gap-3 min-[760px]:grid-cols-4 min-[760px]:gap-4">
        {members.map((member, index) => {
          const look = AGENT_COLORS[member.stage];
          return (
            <li
              key={member.stage}
              data-stage={member.stage}
              style={{ "--member-color": look.color, "--member-tint": look.tint } as CSSProperties}
              className="member-tint group/member relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-[1.5rem] border p-4 hover:shadow-card motion-safe:transition-[translate,box-shadow] motion-safe:duration-250 motion-safe:hover:-translate-y-1 min-[760px]:rounded-[1.75rem] min-[760px]:p-5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full bg-(--member-color) opacity-20 motion-safe:transition-[scale] motion-safe:duration-300 motion-safe:group-hover/member:scale-125"
              />
              <span className="relative flex items-start justify-between gap-2">
                <MemberPortrait
                  stage={member.stage}
                  state="answered"
                  className="size-14 shadow-[0_0_0_3px_var(--card)] min-[760px]:size-[72px]"
                />
                <span
                  data-slot="roster-step"
                  className="font-mono text-sm font-medium text-foreground"
                >
                  <MonoNumber value={index + 1} />
                </span>
              </span>
              <span className="relative flex min-w-0 flex-col gap-0.5">
                <span className="min-w-0 font-display text-lg leading-tight font-[750] [overflow-wrap:anywhere] [font-variation-settings:'SOFT'_100,'WONK'_0] min-[760px]:text-xl">
                  {member.name}
                </span>
                <span className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {member.role}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
