import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import type { ItemEditRow } from "@/lib/review/edited";

export type ReportEditHistoryProps = {
  edits: readonly ItemEditRow[];
  labels: {
    section: string;
    /** `report.no_edits`. */
    none: string;
    table: {
      item: string;
      type: string;
      previous: string;
      new: string;
      time: string;
    };
  };
};

/** The live item edits of the scale, shown beside the frozen report. */
export function ReportEditHistory({ edits, labels }: ReportEditHistoryProps) {
  const t = labels.table;
  return (
    <ReportSection id="edits" heading={labels.section}>
      {edits.length === 0 ? (
        <p>{labels.none}</p>
      ) : (
        <ReportTable
          columns={[t.item, t.type, t.previous, t.new, t.time]}
          textColumns={[2, 3]}
          rows={edits.map((e) => [<code key="i">{e.item_id}</code>, <code key="t">{e.edit_type}</code>, e.previous_text ?? "", e.new_text ?? "", e.created_at])}
        />
      )}
    </ReportSection>
  );
}
