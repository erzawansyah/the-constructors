"use client";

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

  return (
    <div data-slot="review-items" className="flex min-w-0 flex-col gap-6">
      {dimensions.map((dimension) => (
        <section key={dimension} className="flex min-w-0 flex-col gap-3">
          <h3 className="font-medium">{dimension}</h3>
          {warnings
            .filter((w) => w.dimension === dimension)
            .map((w) => (
              <DimensionWarning
                key={w.dimension}
                dimension={w.dimension}
                count={w.count}
                minimum={minimum}
                template={warningTemplate}
              />
            ))}
          <ul className="flex flex-col gap-4">
            {items
              .filter((item) => item.dimension === dimension)
              .map((item) => (
                <li key={item.id}>
                  <ItemEditRow
                    scaleId={scaleId}
                    updatedAt={updatedAt}
                    item={{ id: item.id, text: item.text }}
                    isEdited={edited.has(item.id)}
                    isAdded={added.has(item.id)}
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
      ))}
    </div>
  );
}
