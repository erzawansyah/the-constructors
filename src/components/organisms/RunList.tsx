import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { RunStateChip } from "@/components/atoms/RunStateChip";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import type { Tone } from "@/lib/run-screen/view";

export type RunListItem = {
  id: string;
  /** Null renders no text line; no placeholder copy is invented. */
  requestText: string | null;
  statusLabel: string;
  tone: Tone;
  /** Finished `dashboard.run_created_template` line. */
  createdLine: string;
};

export type RunListProps = {
  /** `dashboard.runs_heading`. */
  heading: string;
  /** `dashboard.runs_empty`. */
  emptyText: string;
  runs: RunListItem[];
};

/** The Creator's runs, already ordered (Requirements 11.1, 11.5 to 11.8). Server-rendered. */
export function RunList({ heading, emptyText, runs }: RunListProps) {
  return (
    <section data-slot="run-list" className="flex min-w-0 flex-col gap-3">
      <h2 className="font-display text-[clamp(1.5rem,3vw,1.9rem)] leading-[1.1] font-[750] tracking-[-0.015em]">
        {heading}
      </h2>
      {runs.length === 0 ? (
        <div
          data-slot="run-list-empty-box"
          className="flex min-w-0 flex-col items-center gap-4 rounded-3xl border-2 border-dashed p-7 text-center"
        >
          <CommitteeParade tone="idle" size="md" />
          <p data-slot="run-list-empty" className="text-muted-foreground">
            {emptyText}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y overflow-hidden rounded-[1.5rem] border bg-card shadow-card">
          {runs.map((run) => (
            <li key={run.id} className="min-w-0">
              <Link
                href={`/runs/${encodeURIComponent(run.id)}`}
                className="group/run flex min-w-0 items-center gap-4 px-5 py-4 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-mark"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-2">
                  {run.requestText === null ? null : (
                    <span className="line-clamp-3 min-w-0 font-medium whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {run.requestText}
                    </span>
                  )}
                  <span className="flex flex-wrap items-center gap-2">
                    <RunStateChip label={run.statusLabel} tone={run.tone} />
                    <span className="text-sm text-muted-foreground">{run.createdLine}</span>
                  </span>
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-5 flex-none text-muted-foreground motion-safe:transition-[translate,color] motion-safe:duration-200 group-hover/run:text-accent-mark motion-safe:group-hover/run:translate-x-1"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
