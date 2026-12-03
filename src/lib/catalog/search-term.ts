/**
 * Search term of the landing page (catalog-respondent FR-CAT-16). Pure; no config import.
 * First value when an array, trimmed, cut to `max` code points (a surrogate pair is never split).
 */
export function searchTerm(q: string | string[] | undefined, max: number): string {
  const first = Array.isArray(q) ? q[0] : q;
  if (first === undefined) return "";
  return Array.from(first.trim()).slice(0, max).join("").trim();
}
