/**
 * Pure placeholder filling for copy texts (ui-shell design "The copy helper",
 * Requirements 1.4, 1.5).
 *
 * No `server-only` guard and no config import, so the function is usable from
 * pure helpers and property tests. The token shape is the `{lower_snake_case}`
 * form the copy schema enforces for `placeholders` entries.
 */

/** Values for the placeholders of one text, keyed by placeholder name without braces. */
export type PlaceholderValues = Readonly<Record<string, string | number>>;

/** Matches one `{lower_snake_case}` token; group 1 is the name. */
const PLACEHOLDER_TOKEN = /\{([a-z_]+)\}/g;

/**
 * Returns `text` with every `{name}` token replaced by `values[name]`.
 *
 * - A text with no placeholder is returned unchanged, with or without `values`.
 * - Values with no matching token are ignored.
 * - Replacement is a single pass: a token inside a supplied value is not filled again.
 *
 * Throws an `Error` naming `key` and the first placeholder (in text order)
 * that has no value. No placeholder is ever filled with a fallback.
 */
export function fillPlaceholders(
  key: string,
  text: string,
  values?: PlaceholderValues,
): string {
  for (const match of text.matchAll(PLACEHOLDER_TOKEN)) {
    const name = match[1];
    if (values === undefined || !Object.hasOwn(values, name)) {
      throw new Error(
        `Copy key "${key}": no value supplied for placeholder {${name}}.`,
      );
    }
  }
  if (values === undefined) {
    return text;
  }
  return text.replace(PLACEHOLDER_TOKEN, (_token, name: string) =>
    String(values[name]),
  );
}
