/**
 * Pure helper for molecules that show a copy template with metric numbers in
 * it (ui-shell Requirements 5.5, 8.3, 9.10, 9.11, 9.14, 9.15, 13.5).
 *
 * The caller passes the raw template string (resolved on the server through
 * `copy()` without values). This helper splits it around its `{name}` tokens,
 * so each number can be rendered through MonoNumber while the surrounding
 * text stays exactly the owner's template. No copy, config or Supabase import.
 */

/** One piece of a split template: literal text or a placeholder name. */
export type TemplateSegment =
  | { kind: "text"; text: string }
  | { kind: "placeholder"; name: string };

/** Same token shape as `fillPlaceholders`: `{lower_snake_case}`. */
const PLACEHOLDER_TOKEN = /\{([a-z_]+)\}/g;

/**
 * Splits `template` into text and placeholder segments, in order.
 *
 * Throws an `Error` naming `templateName` and the placeholder when a token in
 * the template is not listed in `allowed`; no token is ever left unfilled or
 * filled with a fallback. Joining the text segments with each placeholder
 * replaced by its value gives the same string as `fillPlaceholders`.
 */
export function splitTemplate(
  templateName: string,
  template: string,
  allowed: readonly string[],
): TemplateSegment[] {
  const segments: TemplateSegment[] = [];
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER_TOKEN)) {
    const name = match[1];
    if (!allowed.includes(name)) {
      throw new Error(
        `Template "${templateName}": no value supplied for placeholder {${name}}.`,
      );
    }
    const start = match.index;
    if (start > last) {
      segments.push({ kind: "text", text: template.slice(last, start) });
    }
    segments.push({ kind: "placeholder", name });
    last = start + match[0].length;
  }
  if (last < template.length) {
    segments.push({ kind: "text", text: template.slice(last) });
  }
  return segments;
}
