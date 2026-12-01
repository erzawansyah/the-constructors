/**
 * Pure helpers for the validity ladder molecules (ui-shell Requirements 3.2,
 * 3.8, 3.10). No copy, config or Supabase import: callers pass resolved text.
 */
import { fillPlaceholders } from "@/lib/copy/interpolate";

/** Copy key of the badge template; named in errors only. */
const BADGE_TEMPLATE_KEY = "badge.rung_template";

/** The rung placeholder the badge template must contain exactly once. */
const RUNG_TOKEN = "{rung}";

/** A validity tier: an integer from 0 (draft) to 5 (norms). */
export type ValidityTier = 0 | 1 | 2 | 3 | 4 | 5;

/** Returns true when `value` is an integer from 0 to 5. */
export function isValidityTier(value: unknown): value is ValidityTier {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 5
  );
}

/** Throws an `Error` naming the received value unless it is an integer 0–5 (Requirement 3.10). */
export function assertValidityTier(value: unknown): asserts value is ValidityTier {
  if (!isValidityTier(value)) {
    throw new Error(
      `Validity tier must be an integer from 0 to 5; received ${describe(value)}.`,
    );
  }
}

/**
 * Splits the raw badge template around `{rung}` and fills `{label}` in both
 * parts, so `before + String(tier) + after` equals the template filled with
 * `{ rung: tier, label }` (Requirements 3.2, 3.9) while the rung number can be
 * rendered through MonoNumber (Requirement 3.8).
 *
 * Throws when the template does not contain `{rung}` exactly once; any other
 * missing placeholder is reported by `fillPlaceholders`.
 */
export function splitBadgeTemplate(
  template: string,
  label: string,
): { before: string; after: string } {
  const parts = template.split(RUNG_TOKEN);
  if (parts.length !== 2) {
    throw new Error(
      `Copy key "${BADGE_TEMPLATE_KEY}" must contain ${RUNG_TOKEN} exactly once; found ${parts.length - 1}.`,
    );
  }
  const values = { label };
  return {
    before: fillPlaceholders(BADGE_TEMPLATE_KEY, parts[0], values),
    after: fillPlaceholders(BADGE_TEMPLATE_KEY, parts[1], values),
  };
}

function describe(value: unknown): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
