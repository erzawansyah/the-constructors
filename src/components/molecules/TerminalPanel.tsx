import { ArrowRight, Ban, CircleX, Flag } from "lucide-react";
import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";

import { CommitteeParade } from "./CommitteeParade";

import type { TerminalDisplay } from "@/lib/run-screen/view";

export type TerminalPanelProps = {
  terminal: TerminalDisplay;
  cancelledLabel: string;
  /** Shown under the label for `kind: "cancelled"` only (visual-committee FR-VIS-50). */
  cancelledBody?: ReactNode;
  /** Lets the run screen move focus to the panel after a cancel result. */
  panelRef?: Ref<HTMLElement>;
};

/** Surface per outcome: the kept tint for a finished run, the dropped tint for a failure, neutral otherwise. */
const KIND_SURFACE: Record<TerminalDisplay["kind"], string> = {
  succeeded:
    "border-kept/40 bg-[color-mix(in_oklch,var(--kept)_9%,var(--card))] [--parade-ring:color-mix(in_oklch,var(--kept)_9%,var(--card))]",
  early_end: "bg-card",
  failed: "border-dropped/40 bg-[color-mix(in_oklch,var(--dropped)_7%,var(--card))]",
  cancelled: "bg-muted/60",
};

const ICON_CLASS = "mt-0.5 size-5 flex-none";

/**
 * Terminal outcome of a run (Requirement 9). Shows only the fields TerminalDisplay carries.
 * A finished run gets the whole committee in colour beside the report link; the other
 * outcomes get a decorative icon beside their text.
 */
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
      className={
        "panel-lg border p-5 shadow-card outline-none [overflow-wrap:anywhere] min-[760px]:p-7 " +
        KIND_SURFACE[terminal.kind]
      }
    >
      {terminal.kind === "cancelled" ? (
        <div className="flex min-w-0 items-start gap-3">
          <Ban aria-hidden="true" className={`${ICON_CLASS} text-muted-foreground`} />
          <div className="min-w-0 space-y-2">
            <p className="font-medium">{cancelledLabel}</p>
            {cancelledBody !== undefined ? <p>{cancelledBody}</p> : null}
          </div>
        </div>
      ) : terminal.kind === "succeeded" ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-5">
          <CommitteeParade size="md" className="justify-start" />
          <p className="min-w-0">
            <Link href={terminal.href} className={PILL_PRIMARY_CLASS}>
              {terminal.linkText}
              <ArrowRight aria-hidden="true" className="size-4 flex-none" />
            </Link>
          </p>
        </div>
      ) : terminal.kind === "early_end" ? (
        <div className="flex min-w-0 items-start gap-3">
          <Flag aria-hidden="true" className={`${ICON_CLASS} text-muted-foreground`} />
          <div className="min-w-0 space-y-2">
            <h2 className="font-display text-xl leading-tight font-[750]">{terminal.heading}</h2>
            <p>{terminal.body}</p>
            <p className="text-sm text-muted-foreground">{terminal.stageLine}</p>
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 items-start gap-3">
          <CircleX aria-hidden="true" className={`${ICON_CLASS} text-dropped`} />
          <div className="min-w-0 space-y-2">
            <p className="font-medium">{terminal.body}</p>
            {terminal.configFileLine !== null ? (
              <p className="text-sm text-muted-foreground">{terminal.configFileLine}</p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
