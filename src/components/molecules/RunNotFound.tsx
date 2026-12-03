import Link from "next/link";

import { NAV_LINK_CLASS } from "@/components/atoms/NavLink";

export type RunNotFoundProps = {
  text: string;
  backLabel: string;
};

/** Shown when a run does not exist or is not visible to the user (Requirement 4.2). */
export function RunNotFound({ text, backLabel }: RunNotFoundProps) {
  return (
    <div data-slot="run-not-found" className="space-y-3">
      <p>{text}</p>
      <Link href="/dashboard" className={NAV_LINK_CLASS}>
        {backLabel}
      </Link>
    </div>
  );
}
