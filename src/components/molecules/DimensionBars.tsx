import { MonoNumber } from "@/components/atoms/MonoNumber";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";

export type DimensionBarsProps = {
  /** One row per dimension, in scale order: the dimension name and its item count. */
  rows: readonly { name: string; count: number }[];
};

/** The fill colour of the bar at `index`: the member colours in committee order, repeated. */
export function dimensionColor(index: number): { color: string; tint: string } {
  const look = AGENT_COLORS[COMMITTEE_STAGES[index % COMMITTEE_STAGES.length]];
  return { color: look.color, tint: look.tint };
}

/**
 * Items per dimension as coloured bars: the dimension name, the count in
 * MonoNumber and a bar whose length is the count against the largest
 * dimension. The colours are fills only and carry no meaning of their own.
 */
export function DimensionBars({ rows }: DimensionBarsProps) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul
      data-slot="dimension-bars"
      className="m-0 grid min-w-0 list-none gap-x-8 gap-y-3 rounded-[20px] bg-card p-4 shadow-card min-[760px]:grid-cols-2 min-[760px]:p-5"
    >
      {rows.map((row, index) => (
        <li key={row.name} className="flex min-w-0 flex-col gap-1.5">
          <span className="flex min-w-0 items-baseline justify-between gap-3">
            <span className="min-w-0 text-sm font-[650] [overflow-wrap:anywhere]">{row.name}</span>
            <span className="flex-none font-mono text-sm">
              <MonoNumber value={row.count} />
            </span>
          </span>
          <span aria-hidden="true" className="block h-2.5 overflow-hidden rounded-full bg-muted">
            <span
              data-slot="dimension-bar-fill"
              className="block h-full rounded-full"
              style={{ width: `${(row.count / max) * 100}%`, backgroundColor: dimensionColor(index).color }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
