"use client";

import { MonoNumber } from "@/components/atoms/MonoNumber";
import { DimensionWarning } from "@/components/molecules/DimensionWarning";
import {
  ItemEditRow,
  type ItemEditRowLabels,
  type ReviewAction,
} from "@/components/molecules/ItemEditRow";
import { belowMinimum, dimensionCounts, type ScaleItem } from "@/lib/review/items";
import type { ReviewErrorCode } from "@/lib/review/state";

export type ReviewItemsProps = {
  scaleId: string;
  /** The Concurrency_Token, exactly as read. */
  updatedAt: string;
  items: readonly ScaleItem[];
  /** Dimension names of the scale, in order. */
  dimensions: readonly string[];
  /** `content_panel.min_items_per_dimension`. */
  minimum: number;
  /** Raw `review.dimension_minimum_warning`. */
  warningTemplate: string;
  editedItemIds: readonly string[];
  addedItemIds: readonly string[];
  maxItemChars: number;
  labels: ItemEditRowLabels;
  errorTexts: Readonly<Record<ReviewErrorCode, string>>;
  editAction: ReviewAction;
  deleteAction: ReviewAction;
};

/** The items of a draft, grouped by dimension, with a warning under the minimum. */
export function ReviewItems({
  scaleId,
  updatedAt,
  items,
  dimensions,
  minimum,
  warningTemplate,
  editedItemIds,
  addedItemIds,
  maxItemChars,
  labels,
  errorTexts,
  editAction,
  deleteAction,
}: ReviewItemsProps) {
  const counts = dimensionCounts(items, dimensions);
  const warnings = belowMinimum(counts, minimum);
  const edited = new Set(editedItemIds);
  const added = new Set(addedItemIds);

  // Rows are numbered across the whole scale, in item order (two-digit mono numbers).
  const numberOf = new Map(items.map((item, index) => [item.id, index + 1]));
  return (
    <div data-slot="review-items" className="flex min-w-0 flex-col gap-6">
      {dimensions.map((dimension) => {
        const rows = items.filter((item) => item.dimension === dimension);
        return (
        <section
          key={dimension}
          data-slot="review-dimension"
          className="flex min-w-0 flex-col overflow-hidden rounded-[24px] bg-card py-2 shadow-card"
        >
          <h3 className="m-0 px-[18px] pt-[18px] pb-2.5 font-heading text-[22px] font-bold break-words min-[760px]:px-[22px] min-[760px]:text-2xl">
            {dimension}{" "}
            <span className="text-base font-normal text-muted-foreground">
              (<MonoNumber value={rows.length} />)
            </span>
          </h3>
          {warnings
            .filter((w) => w.dimension === dimension)
            .map((w) => (
              <div key={w.dimension} className="px-[18px] pb-3 min-[760px]:px-[22px]">
                <DimensionWarning
                  dimension={w.dimension}
                  count={w.count}
                  minimum={minimum}
                  template={warningTemplate}
                />
              </div>
            ))}
          <ul className="m-0 flex list-none flex-col p-0">
            {rows.map((item) => (
                <li key={item.id} className="border-t border-border">
                  <ItemEditRow
                    scaleId={scaleId}
                    updatedAt={updatedAt}
                    item={{ id: item.id, text: item.text }}
                    isEdited={edited.has(item.id)}
                    isAdded={added.has(item.id)}
                    number={numberOf.get(item.id)}
                    maxItemChars={maxItemChars}
                    labels={labels}
                    errorTexts={errorTexts}
                    editAction={editAction}
                    deleteAction={deleteAction}
                  />
                </li>
              ))}
          </ul>
        </section>
        );
      })}
    </div>
  );
}
