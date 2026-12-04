"use client";

import { CircleAlert } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { MonoNumber } from "@/components/atoms/MonoNumber";
import { dimensionColor } from "@/components/molecules/DimensionBars";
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

/**
 * The items of a draft, grouped by dimension, with a warning under the minimum.
 * With more than one dimension, a row of coloured tabs (name, item count, an
 * alert mark under the minimum) opens one dimension card at a time, so the
 * page stays short; the other cards are hidden on screen only. The first
 * dimension under the minimum opens first, else the first dimension.
 */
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
  const [chosen, setChosen] = useState<string | null>(null);
  const tabbed = dimensions.length > 1;
  const fallback = warnings[0]?.dimension ?? dimensions[0] ?? null;
  const open = chosen !== null && dimensions.includes(chosen) ? chosen : fallback;
  const largest = Math.max(1, ...dimensions.map((d) => items.filter((i) => i.dimension === d).length));
  return (
    <div data-slot="review-items" className="flex min-w-0 flex-col gap-5">
      {tabbed ? (
        <div
          data-slot="review-dimension-tabs"
          className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 py-1 min-[760px]:flex-wrap min-[760px]:overflow-visible"
        >
          {dimensions.map((dimension, index) => {
            const count = items.filter((item) => item.dimension === dimension).length;
            const look = dimensionColor(index);
            const current = dimension === open;
            const warned = warnings.some((w) => w.dimension === dimension);
            return (
              <button
                key={dimension}
                type="button"
                data-slot="review-dimension-tab"
                aria-pressed={current}
                onClick={() => setChosen(dimension)}
                style={{ "--member-color": look.color, "--member-tint": look.tint } as CSSProperties}
                className={
                  "member-tint relative flex min-w-[9.5rem] flex-none snap-start cursor-pointer flex-col gap-2 overflow-hidden rounded-[20px] border p-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-[translate,box-shadow] motion-safe:duration-200 min-[760px]:max-w-[16rem] min-[760px]:flex-1 " +
                  (current
                    ? "shadow-[0_0_0_2.5px_var(--foreground),var(--shadow-card)]"
                    : "hover:shadow-card motion-safe:hover:-translate-y-0.5")
                }
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xl leading-none font-medium">
                    <MonoNumber value={count} />
                  </span>
                  {warned ? <CircleAlert aria-hidden="true" className="size-5 flex-none text-dropped" /> : null}
                </span>
                <span className="min-w-0 text-[13.5px] leading-tight font-[650] [overflow-wrap:anywhere]">
                  {dimension}
                </span>
                <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-card/70">
                  <span
                    className="block h-full rounded-full bg-(--member-color)"
                    style={{ width: `${(count / largest) * 100}%` }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      {dimensions.map((dimension) => {
        const rows = items.filter((item) => item.dimension === dimension);
        return (
        <section
          key={dimension}
          data-slot="review-dimension"
          data-tab-hidden={tabbed && dimension !== open ? "true" : undefined}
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
