/**
 * Answer schema for one Persona call (FR-SIM-16) and the label-to-value mapping (FR-SIM-18).
 * Pure: no config read, no IO. The schema offers no Uncertain option.
 */
import { z } from "zod";

/** Position keys shown to the model: ["q1", ..., "qn"]. */
export function positionKeys(n: number): string[] {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`positionKeys needs a non-negative integer, got ${n}`);
  }
  return Array.from({ length: n }, (_, i) => `q${i + 1}`);
}

/** Strict object `{ answers: { <key>: <label> } }`; every key required, every value one of the labels. */
export function buildAnswersSchema(keys: readonly string[], labels: readonly [string, ...string[]]) {
  const labelEnum = z.enum(labels as [string, ...string[]]);
  const shape: Record<string, typeof labelEnum> = {};
  for (const key of keys) shape[key] = labelEnum;
  return z.strictObject({ answers: z.strictObject(shape) });
}

/** Maps position keys to Item_Ids and labels to Response_Format values. Total over `keyToItemId`. */
export function mapAnswersToValues(args: {
  answers: Record<string, string>;
  keyToItemId: Record<string, string>;
  options: readonly { value: number; label: string }[];
}): Record<string, number> {
  const valueOfLabel = new Map<string, number>();
  for (const o of args.options) valueOfLabel.set(o.label, o.value);
  const out: Record<string, number> = {};
  for (const [key, itemId] of Object.entries(args.keyToItemId)) {
    const label = args.answers[key];
    if (label === undefined) {
      throw new Error(`No answer for position key "${key}" (item ${itemId})`);
    }
    const value = valueOfLabel.get(label);
    if (value === undefined) {
      throw new Error(`Answer for position key "${key}" is not a Response_Format label`);
    }
    out[itemId] = value;
  }
  return out;
}
