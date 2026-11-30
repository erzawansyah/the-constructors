/**
 * Numeric literal scanner for prompt templates (design "Prompt_Registry",
 * Requirements 9.9, 9.10). A helper module, not a test file, so Property 14
 * can import it without registering the scan tests a second time.
 */
import { parseTemplate } from "../prompt-registry/template";

/** Literals the owner has approved in prompts. Empty; only the owner adds entries. */
export const NUMERIC_LITERAL_ALLOWLIST: readonly string[] = [];

const NUMERIC_LITERAL = /\d+(?:[.,]\d+)*/g;
const PLACEHOLDER = /\{\{[a-z][a-z0-9_]*\}\}/g;

/**
 * Returns every numeric literal of a template body, in order, after every
 * `{{name}}` placeholder is removed. Placeholders are replaced by a space so
 * digits on either side never join into one literal.
 */
export function findNumericLiterals(body: string): string[] {
  return [...body.replace(PLACEHOLDER, " ").matchAll(NUMERIC_LITERAL)].map(
    (m) => m[0],
  );
}

/**
 * Scans full template text (header included): strips the header, then reports
 * each literal not in the allowlist as `<path>: '<literal>'`.
 * Text with an invalid header throws, as `parseTemplate` does.
 */
export function scanTemplateText(
  filePath: string,
  text: string,
  allowlist: readonly string[] = NUMERIC_LITERAL_ALLOWLIST,
): string[] {
  const { body } = parseTemplate(text);
  return findNumericLiterals(body)
    .filter((literal) => !allowlist.includes(literal))
    .map((literal) => `${filePath}: '${literal}'`);
}
