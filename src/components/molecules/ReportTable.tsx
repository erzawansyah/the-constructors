import type { ReactNode } from "react";

export type ReportTableProps = {
  /** Resolved column headings. */
  columns: readonly string[];
  /** One array of cells per row; each row has one cell per column. */
  rows: readonly (readonly ReactNode[])[];
};

/** A plain data table. Cell content is React text or nodes, never HTML strings. */
export function ReportTable({ columns, rows }: ReportTableProps) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table data-slot="report-table" className="w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th key={i} scope="col" className="border-b px-2 py-1 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="align-top">
              {row.map((cell, c) => (
                <td key={c} className="border-b px-2 py-1 break-words">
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
