/**
 * Pure item helpers for the review page (report-and-review task 2.4).
 * No config, no Supabase. Every function returns a new array and leaves its
 * input untouched.
 */

export interface ScaleItem {
  id: string;
  text: string;
  dimension: string;
  reverse_keyed: boolean;
  [key: string]: unknown;
}

function indexOfItem(items: readonly ScaleItem[], id: string): number {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) {
    throw new RangeError(`No item with id ${JSON.stringify(id)}`);
  }
  return index;
}

/** Replaces only `text` of the item with this id. RangeError when the id is missing. */
export function replaceItemText(
  items: readonly ScaleItem[],
  id: string,
  text: string,
): ScaleItem[] {
  const index = indexOfItem(items, id);
  return items.map((item, i) => (i === index ? { ...item, text } : item));
}

/** Removes the item with this id. RangeError when the id is missing. */
export function removeItem(
  items: readonly ScaleItem[],
  id: string,
): ScaleItem[] {
  const index = indexOfItem(items, id);
  return items.filter((_, i) => i !== index);
}

/**
 * Adds the item after the last item of the same dimension, else at the end.
 * RangeError on a duplicate id.
 */
export function addItem(
  items: readonly ScaleItem[],
  item: ScaleItem,
): ScaleItem[] {
  if (items.some((existing) => existing.id === item.id)) {
    throw new RangeError(`Duplicate item id ${JSON.stringify(item.id)}`);
  }
  let last = -1;
  items.forEach((existing, i) => {
    if (existing.dimension === item.dimension) last = i;
  });
  const at = last === -1 ? items.length : last + 1;
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/**
 * Item count per listed dimension. Built with `Object.fromEntries`, so a
 * dimension named "__proto__" is an own key and not the prototype setter.
 */
export function dimensionCounts(
  items: readonly ScaleItem[],
  dimensions: readonly string[],
): Record<string, number> {
  const entries = dimensions.map((name): [string, number] => [
    name,
    items.filter((item) => item.dimension === name).length,
  ]);
  return Object.fromEntries(entries);
}

/** The dimensions whose count is below the minimum, in the order of `counts`. */
export function belowMinimum(
  counts: Readonly<Record<string, number>>,
  minimum: number,
): { dimension: string; count: number }[] {
  return Object.entries(counts)
    .filter(([, count]) => count < minimum)
    .map(([dimension, count]) => ({ dimension, count }));
}
