/**
 * Item id (`it-<n>`). `n` is a positive decimal integer without leading
 * zeros. The prefix is a fixed tag, not a config value.
 */

export type ItemId = string & { readonly __brand: "ItemId" };

export const ITEM_ID_PATTERN = /^it-[1-9][0-9]*$/;

const PREFIX = "it-";

/** Throws unless n is a positive safe integer. */
export function formatItemId(n: number): ItemId {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error(
      `Item id number must be a positive safe integer, got ${String(n)}`,
    );
  }
  return `${PREFIX}${n}` as ItemId;
}

/** Throws naming the text unless it matches the item id pattern. */
export function parseItemId(text: string): number {
  if (typeof text !== "string" || !ITEM_ID_PATTERN.test(text)) {
    throw new Error(
      `Not a valid item id: ${JSON.stringify(text)} (expected "${PREFIX}<n>", n a positive integer without leading zeros)`,
    );
  }
  const n = Number(text.slice(PREFIX.length));
  if (!Number.isSafeInteger(n)) {
    throw new Error(
      `Not a valid item id: ${JSON.stringify(text)} (number is not a safe integer)`,
    );
  }
  return n;
}

/**
 * One more than the largest number among the used item ids, or 1 when none
 * is used. Throws naming the text when a used id is not valid, and when the
 * next number would not be a safe integer.
 */
export function nextItemNumber(used: readonly string[]): number {
  let max = 0;
  for (const id of used) {
    const n = parseItemId(id);
    if (n > max) max = n;
  }
  const next = max + 1;
  if (!Number.isSafeInteger(next)) {
    throw new Error(
      `Cannot allocate the next item id number: largest number in use is ${String(max)}, and ${String(max)} + 1 is not a safe integer`,
    );
  }
  return next;
}
