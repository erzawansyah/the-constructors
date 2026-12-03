/**
 * Work_Key (`w-<n>`) and Tool_Call_Record id (`t-<n>`) identifiers.
 * `n` is a positive decimal integer without leading zeros. The prefixes are
 * fixed tags, not config values.
 */

export type WorkKey = string & { readonly __brand: "WorkKey" };
export type ToolCallId = string & { readonly __brand: "ToolCallId" };

export const WORK_KEY_PATTERN = /^w-[1-9][0-9]*$/;
export const TOOL_CALL_ID_PATTERN = /^t-[1-9][0-9]*$/;

function assertPositiveSafeInteger(n: number, what: string): void {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error(
      `${what} number must be a positive safe integer, got ${String(n)}`,
    );
  }
}

function parseNumber(
  text: string,
  pattern: RegExp,
  prefix: string,
  what: string,
): number {
  if (typeof text !== "string" || !pattern.test(text)) {
    throw new Error(
      `Not a valid ${what}: ${JSON.stringify(text)} (expected "${prefix}<n>", n a positive integer without leading zeros)`,
    );
  }
  const n = Number(text.slice(prefix.length));
  if (!Number.isSafeInteger(n)) {
    throw new Error(
      `Not a valid ${what}: ${JSON.stringify(text)} (number is not a safe integer)`,
    );
  }
  return n;
}

/** Throws unless n is a positive safe integer. */
export function formatWorkKey(n: number): WorkKey {
  assertPositiveSafeInteger(n, "Work_Key");
  return `w-${n}` as WorkKey;
}

/** Throws naming the text unless it matches the Work_Key pattern. */
export function parseWorkKey(text: string): number {
  return parseNumber(text, WORK_KEY_PATTERN, "w-", "Work_Key");
}

/** Throws unless n is a positive safe integer. */
export function formatToolCallId(n: number): ToolCallId {
  assertPositiveSafeInteger(n, "Tool_Call_Record id");
  return `t-${n}` as ToolCallId;
}

/** Throws naming the text unless it matches the Tool_Call_Record id pattern. */
export function parseToolCallId(text: string): number {
  return parseNumber(text, TOOL_CALL_ID_PATTERN, "t-", "Tool_Call_Record id");
}

/**
 * One more than the largest number in use, or the first number when none is.
 * Throws when that number would not be a safe integer.
 */
export function nextNumber(used: Iterable<number>): number {
  let max = 0;
  for (const n of used) {
    if (n > max) max = n;
  }
  const next = max + 1;
  if (!Number.isSafeInteger(next)) {
    throw new Error(
      `Cannot allocate the next identifier number: largest number in use is ${String(max)}, and ${String(max)} + 1 is not a safe integer`,
    );
  }
  return next;
}
