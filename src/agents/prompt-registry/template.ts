/**
 * Pure prompt template parsing and rendering (design "Prompt_Registry";
 * Requirements 9.4, 9.6, 9.7, 9.12).
 *
 * Template file format:
 *
 *   ---
 *   version: <version string>
 *   ---
 *   <template body>
 *
 * No file system access here. Functions throw `TemplateSyntaxError`; the
 * registry wraps it with the stage and the file path.
 */

/** A template, header or rendering problem. The registry adds stage and path. */
export class TemplateSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateSyntaxError";
  }
}

export interface ParsedTemplate {
  readonly version: string;
  readonly body: string;
  readonly placeholders: readonly string[];
}

const HEADER_FENCE = "---";
const VERSION_LINE = /^version: ([0-9A-Za-z.+-]+)$/;
const VERSION_VALUE = /^[0-9A-Za-z.+-]+$/;
const PLACEHOLDER = /\{\{([a-z][a-z0-9_]*)\}\}/g;

/**
 * Returns the distinct placeholder names of `body` in order of first
 * appearance. Any `{{` or `}}` that is not part of a valid placeholder
 * throws, so a valid body never holds stray placeholder syntax.
 */
export function listPlaceholders(body: string): readonly string[] {
  const names: string[] = [];
  for (const match of body.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (!names.includes(name)) names.push(name);
  }
  // A space replaces each valid placeholder so neighbouring characters never join.
  const remainder = body.replace(PLACEHOLDER, " ");
  if (remainder.includes("{{") || remainder.includes("}}")) {
    throw new TemplateSyntaxError(
      "The body contains '{{' or '}}' that is not a placeholder of the form {{name}} with name matching [a-z][a-z0-9_]*.",
    );
  }
  return names;
}

/**
 * Parses template text: CRLF is normalized to LF, the first three lines must
 * be exactly `---`, `version: <v>` and `---`, and the body is the rest.
 */
export function parseTemplate(text: string): ParsedTemplate {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length < 3 || lines[0] !== HEADER_FENCE || lines[2] !== HEADER_FENCE) {
    throw new TemplateSyntaxError(
      "The first three lines must be '---', 'version: <version>' and '---'.",
    );
  }
  const versionMatch = VERSION_LINE.exec(lines[1]);
  if (versionMatch === null) {
    throw new TemplateSyntaxError(
      "The header line 2 must be 'version: <version>' with a version matching [0-9A-Za-z.+-]+ and no other key or spaces.",
    );
  }
  const body = lines.slice(3).join("\n");
  return { version: versionMatch[1], body, placeholders: listPlaceholders(body) };
}

/** Builds template text from a version and a body; the inverse of `parseTemplate`. */
export function formatTemplate(version: string, body: string): string {
  if (!VERSION_VALUE.test(version)) {
    throw new TemplateSyntaxError(
      `The version '${version}' does not match [0-9A-Za-z.+-]+.`,
    );
  }
  listPlaceholders(body);
  return `${HEADER_FENCE}\nversion: ${version}\n${HEADER_FENCE}\n${body}`;
}

/**
 * Replaces every placeholder of `body` with its value in one pass.
 * Throws for a placeholder without a value, a value without a placeholder,
 * and a value that contains placeholder syntax (`{{` or `}}`).
 */
export function renderBody(
  body: string,
  values: Readonly<Record<string, string>>,
): string {
  const placeholders = listPlaceholders(body);
  for (const name of placeholders) {
    if (!Object.hasOwn(values, name) || typeof values[name] !== "string") {
      throw new TemplateSyntaxError(`Placeholder '${name}' has no value.`);
    }
  }
  for (const name of Object.keys(values)) {
    if (!placeholders.includes(name)) {
      throw new TemplateSyntaxError(
        `A value was supplied for '${name}', which is not a placeholder in the body.`,
      );
    }
    const value = values[name];
    if (typeof value !== "string") {
      throw new TemplateSyntaxError(`The value for placeholder '${name}' is not a string.`);
    }
    if (value.includes("{{") || value.includes("}}")) {
      throw new TemplateSyntaxError(
        `The value for placeholder '${name}' contains placeholder syntax.`,
      );
    }
  }
  return body.replace(PLACEHOLDER, (_whole, name: string) => values[name]);
}
