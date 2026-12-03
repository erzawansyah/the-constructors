/**
 * Normalized_DOI rule (literature-agent design LD3).
 *
 * Steps: trim Unicode whitespace; while the text starts with a resolver prefix
 * (ASCII case-insensitive), remove it and trim again; fold ASCII A-Z to lower
 * case only; return the text when it matches DOI_SHAPE, else null.
 */

/** DOI shape after normalization: directory "10.", registrant digits with optional dot groups, "/", a suffix without whitespace. */
export const DOI_SHAPE = /^10\.[0-9]+(?:\.[0-9]+)*\/\S+$/;

export const RESOLVER_PREFIXES = [
  "https://doi.org/",
  "http://doi.org/",
  "https://dx.doi.org/",
  "http://dx.doi.org/",
  "doi:",
] as const;

/** Folds ASCII A-Z to a-z; every other character is unchanged. */
function foldAscii(text: string): string {
  return text.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

/** Returns the Normalized_DOI, or null when the input is not a DOI after normalization. */
export function normalizeDoi(raw: string): string | null {
  let text = raw.trim();
  for (;;) {
    const head = foldAscii(text);
    const prefix = RESOLVER_PREFIXES.find((p) => head.startsWith(p));
    if (prefix === undefined) break;
    text = text.slice(prefix.length).trim();
  }
  text = foldAscii(text);
  return DOI_SHAPE.test(text) ? text : null;
}
