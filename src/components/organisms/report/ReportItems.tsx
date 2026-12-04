import { DimensionBars } from "@/components/molecules/DimensionBars";
import { ItemLabelChip } from "@/components/molecules/ItemLabelChip";
import { ReportSection } from "@/components/molecules/ReportSection";
import { ReportTable } from "@/components/molecules/ReportTable";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportItemsProps = {
  items: RunReport["items"];
  reserve: RunReport["reserve"];
  /** Item ids edited or added after screening, from the live item_edits rows. */
  editedItemIds: readonly string[];
  addedItemIds: readonly string[];
  labels: {
    sectionItems: string;
    sectionReserve: string;
    aiWritten: string;
    /** `review.edited_label`. */
    edited: string;
    /** `review.added_label`. */
    added: string;
    table: {
      item: string;
      text: string;
      dimension: string;
      indicator: string;
      feature: string;
      context: string;
      origin: string;
      versions: string;
      label: string;
    };
  };
};

/** Final items with their labels, and the reserve items listed apart. */
export function ReportItems({ items, reserve, editedItemIds, addedItemIds, labels }: ReportItemsProps) {
  const edited = new Set(editedItemIds);
  const added = new Set(addedItemIds);
  const t = labels.table;
  // Items per dimension, in the order the dimensions first appear.
  const perDimension = new Map<string, number>();
  for (const item of items) {
    perDimension.set(item.dimensionName, (perDimension.get(item.dimensionName) ?? 0) + 1);
  }
  return (
    <>
      <ReportSection id="items" heading={labels.sectionItems}>
        {perDimension.size === 0 ? null : (
          <DimensionBars rows={[...perDimension].map(([name, count]) => ({ name, count }))} />
        )}
        <ReportTable
          columns={[t.item, t.text, t.dimension, t.indicator, t.feature, t.context, t.origin, t.versions, t.label]}
          textColumns={[1]}
          rows={items.map((item) => [
            <code key="i">{item.itemId}</code>,
            item.text,
            item.dimensionName,
            item.indicatorId,
            item.feature,
            item.context,
            <code key="o">{item.origin}</code>,
            <MonoNumber key="v" value={item.versionCount} />,
            <span key="l" className="flex flex-wrap gap-1">
              <ItemLabelChip text={labels.aiWritten} kind="ai" />
              {edited.has(item.itemId) ? <ItemLabelChip text={labels.edited} kind="edited" /> : null}
              {added.has(item.itemId) ? <ItemLabelChip text={labels.added} kind="added" /> : null}
            </span>,
          ])}
        />
      </ReportSection>
      {reserve.length === 0 ? null : (
        <ReportSection id="reserve" heading={labels.sectionReserve}>
          <ReportTable
            columns={[t.item, t.text, t.dimension, t.indicator]}
            textColumns={[1]}
            rows={reserve.map((item) => [<code key="i">{item.itemId}</code>, item.text, item.dimensionName, item.indicatorId])}
          />
        </ReportSection>
      )}
    </>
  );
}
