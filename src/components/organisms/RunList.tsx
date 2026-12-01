import Link from "next/link";

import { RunStateChip } from "@/components/atoms/RunStateChip";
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
      <h2 className="text-lg font-semibold">{heading}</h2>
      {runs.length === 0 ? (
        <p data-slot="run-list-empty" className="text-sm text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {runs.map((run) => (
            <li key={run.id} className="min-w-0">
              <Link
                href={`/runs/${encodeURIComponent(run.id)}`}
                className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 hover:bg-muted/50"
              >
                {run.requestText === null ? null : (
                  <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {run.requestText}
                  </span>
                )}
                <span className="flex flex-wrap items-center gap-2">
                  <RunStateChip label={run.statusLabel} tone={run.tone} />
                  <span className="text-sm text-muted-foreground">{run.createdLine}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
