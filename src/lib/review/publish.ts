/**
 * Pure publish helpers (report-and-review task 2.5). `dataPolicyFor` mirrors
 * the database CHECK `scales_app_built_role_policy_match`; the database stays
 * the authority.
 */
import type { ScaleItem } from "./items";

export type CreatorRole = "scientist" | "business";

export function dataPolicyFor(role: CreatorRole): "research" | "private" {
  return role === "scientist" ? "research" : "private";
}

/** Business follows the form choice "hidden"; a Scientist is always false. */
export function hideResultsFor(
  role: CreatorRole,
  choice: FormDataEntryValue | null,
): boolean {
  return role === "business" && choice === "hidden";
}

/** A scale needs at least one item, and every listed dimension needs one. */
export function checkPublishable(s: {
  items: readonly ScaleItem[];
  dimensions: readonly string[];
}): "publish_empty" | "publish_dimension_empty" | null {
  if (s.items.length === 0) return "publish_empty";
  const used = new Set(s.items.map((item) => item.dimension));
  return s.dimensions.every((name) => used.has(name))
    ? null
    : "publish_dimension_empty";
}
