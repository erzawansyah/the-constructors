import type { ReactNode } from "react";

export type ReportTableProps = {
  /** Resolved column headings. */
  columns: readonly string[];
  /** One array of cells per row; each row has one cell per column. */
  rows: readonly (readonly ReactNode[])[];
  /**
   * Column indexes that hold running text (item text, decisions, rationales). They keep a
   * minimum width so a wide neighbour column cannot squeeze them into one word per line.
   */
  textColumns?: readonly number[];
};

/** A plain data table. Cell content is React text or nodes, never HTML strings. */
export function ReportTable({ columns, rows, textColumns = [] }: ReportTableProps) {
  return (
    // Wide tables scroll inside this box, never the page; the right-edge fade is the scroll hint.
    // Long tables also scroll inside it (the heading row stays in view); print shows every row.
    <div
      data-slot="report-table-scroll"
      tabIndex={0}
      className="report-scroll max-h-[min(72vh,46rem)] min-w-0 overflow-x-auto overflow-y-auto rounded-[20px] bg-card shadow-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50 print:max-h-none print:overflow-visible"
    >
      {/* Codes (item ids, reason and stage codes) render as small mono chips. */}
      <table
        data-slot="report-table"
        className="w-full border-collapse text-left text-sm [&_td_code]:rounded-lg [&_td_code]:bg-muted [&_td_code]:px-2 [&_td_code]:py-0.5 [&_td_code]:font-mono [&_td_code]:text-[12.5px] [&_td_code]:whitespace-nowrap"
      >
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th
                key={i}
                scope="col"
                className="sticky top-0 z-10 bg-card px-[18px] py-2.5 text-[12.5px] font-[650] whitespace-nowrap text-muted-foreground shadow-[inset_0_-1.5px_0_var(--border)] print:static"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="align-top">
              {row.map((cell, c) => (
                <td
                  key={c}
                  data-text-column={textColumns.includes(c) ? "true" : undefined}
                  className={
                    "border-t border-border px-[18px] py-3 break-words [&_[data-slot=mono-number]]:inline-block [&_[data-slot=mono-number]]:max-w-[22rem] [&_[data-slot=mono-number]]:[overflow-wrap:anywhere]" +
                    (textColumns.includes(c) ? " min-w-[16rem]" : "")
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
