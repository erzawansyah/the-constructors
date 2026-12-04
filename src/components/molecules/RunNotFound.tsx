import Link from "next/link";

import { NAV_LINK_CLASS } from "@/components/atoms/NavLink";

import { CommitteeParade } from "./CommitteeParade";

export type RunNotFoundProps = {
  text: string;
  backLabel: string;
};

/** Shown when a run does not exist or is not visible to the user (Requirement 4.2). */
export function RunNotFound({ text, backLabel }: RunNotFoundProps) {
  return (
    <div
      data-slot="run-not-found"
      className="flex min-w-0 flex-col items-center gap-5 py-10 text-center min-[760px]:py-16"
    >
      <CommitteeParade tone="idle" />
      <p className="max-w-[28ch] font-display text-2xl leading-tight font-[750] text-balance">{text}</p>
      <Link href="/dashboard" className={NAV_LINK_CLASS}>
        {backLabel}
      </Link>
    </div>
  );
}
