import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { NAV_LINK_CLASS } from "@/components/atoms/NavLink";

import type { TerminalDisplay } from "@/lib/run-screen/view";

export type TerminalPanelProps = {
  terminal: TerminalDisplay;
  cancelledLabel: string;
  /** Shown under the label for `kind: "cancelled"` only (visual-committee FR-VIS-50). */
  cancelledBody?: ReactNode;
  /** Lets the run screen move focus to the panel after a cancel result. */
  panelRef?: Ref<HTMLElement>;
};

/** Terminal outcome of a run (Requirement 9). Shows only the fields TerminalDisplay carries. */
export function TerminalPanel({
  terminal,
  cancelledLabel,
  cancelledBody,
  panelRef,
}: TerminalPanelProps) {
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      data-slot="terminal-panel"
      data-kind={terminal.kind}
      className="space-y-2 rounded-md border p-4 [overflow-wrap:anywhere]"
    >
      {terminal.kind === "cancelled" ? (
        <>
          <p>{cancelledLabel}</p>
          {cancelledBody !== undefined ? <p>{cancelledBody}</p> : null}
        </>
      ) : terminal.kind === "succeeded" ? (
        <p>
          <Link href={terminal.href} className={NAV_LINK_CLASS}>
            {terminal.linkText}
          </Link>
        </p>
      ) : terminal.kind === "early_end" ? (
        <>
          <h2 className="text-base font-semibold">{terminal.heading}</h2>
          <p>{terminal.body}</p>
          <p>{terminal.stageLine}</p>
        </>
      ) : (
        <>
          <p>{terminal.body}</p>
          {terminal.configFileLine !== null ? (
            <p>{terminal.configFileLine}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
