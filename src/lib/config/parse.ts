/**
 * Pure parsing and validation of config file text (design "parse.ts (pure)",
 * decisions D2, D3; Requirements 8.3, 8.4, 8.6).
 *
 * No file system access: the loader reads the text and passes it in, so the
 * property tests can run this function in memory.
 */
import { parseDocument } from "yaml";
import type { z } from "zod";

import {
  ConfigError,
  invalidTypeError,
  invalidValueError,
  unknownKeyError,
  yamlSyntaxError,
} from "./errors";
import { CONFIG_FILES, type ConfigData, type ConfigFileId } from "./files";

/** Key used in messages when an issue sits at the document root (for example an empty file). */
const ROOT_KEY = "(document root)";

type ZodIssue = z.core.$ZodIssue;

function joinPath(path: readonly PropertyKey[]): string {
  return path.map((segment) => String(segment)).join(".");
}

/** Strips a trailing period so the error helper's own period is not doubled. */
function ruleText(message: string): string {
  return message.trimEnd().replace(/\.+$/, "");
}

/** Maps the first zod issue to a ConfigError; the full issue list becomes `cause`. */
function issueToError(
  issue: ZodIssue,
  issues: readonly ZodIssue[],
  sourcePath: string,
): ConfigError {
  const options = { cause: issues };
  const key = issue.path.length === 0 ? ROOT_KEY : joinPath(issue.path);

  switch (issue.code) {
    case "invalid_type":
      return invalidTypeError(key, sourcePath, issue.expected, options);
    case "unrecognized_keys": {
      const first = issue.keys[0];
      const unknownKey =
        first === undefined ? key : joinPath([...issue.path, first]);
      return unknownKeyError(unknownKey, sourcePath, options);
    }
    default:
      // too_small, too_big, invalid_value, custom (integer rules), and others.
      return invalidValueError(
        key,
        sourcePath,
        ruleText(issue.message),
        options,
      );
  }
}

/**
 * Parses YAML text of one config file and validates it against that file's
 * schema. Throws ConfigError:
 * - `yaml_syntax` (key = sourcePath) for parse errors, duplicate keys and
 *   multi-document input;
 * - `invalid_type`, `unknown_key` or `invalid_value` (key = dotted path) for
 *   the first schema issue.
 *
 * An empty document parses to `null` and is passed to the schema, which
 * rejects it as `invalid_type` at the document root.
 */
export function parseConfigText<F extends ConfigFileId>(
  file: F,
  text: string,
  sourcePath: string,
): ConfigData<F> {
  const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: true });
  const yamlError = doc.errors[0];
  if (yamlError !== undefined) {
    throw yamlSyntaxError(sourcePath, ruleText(yamlError.message), {
      cause: doc.errors,
    });
  }

  let raw: unknown;
  try {
    raw = doc.toJS();
  } catch (error) {
    // For example an alias count above the parser limit.
    const message = error instanceof Error ? error.message : String(error);
    throw yamlSyntaxError(sourcePath, ruleText(message), { cause: error });
  }

  const schema: z.ZodType = CONFIG_FILES[file].schema;
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues;
    const first = issues[0];
    if (first === undefined) {
      throw invalidValueError(ROOT_KEY, sourcePath, "validation failed", {
        cause: issues,
      });
    }
    throw issueToError(first, issues, sourcePath);
  }
  return result.data as ConfigData<F>;
}
