/**
 * Errors raised by the config loader.
 *
 * Messages are built in code, not read from `copy-text.yaml`, so the loader can
 * still report errors when that file is broken or missing (design D7).
 */

export type ConfigErrorReason =
  | "unset" // Null_Value read through get()
  | "unknown_key" // key path not defined in the schema
  | "invalid_type" // schema type mismatch
  | "invalid_value" // number rule, enum or refinement failed
  | "file_missing" // file not found or unreadable
  | "yaml_syntax" // YAML parse error, duplicate key
  | "contract"; // /ega contract or FR-PANEL-3 rule

export interface ConfigErrorOptions {
  /** Underlying error or issue list, kept for debugging. */
  cause?: unknown;
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";

  constructor(
    /** Dotted key path; the file path for file-level errors. */
    readonly key: string,
    readonly reason: ConfigErrorReason,
    message: string,
    /** Absolute path of the config file, when known. */
    readonly file?: string,
    options?: ConfigErrorOptions,
  ) {
    super(message, options);
  }
}

/** Value read through get() is null, absent or "". */
export function unsetError(key: string, file: string): ConfigError {
  return new ConfigError(
    key,
    "unset",
    `Configuration value '${key}' in ${file} has not been set. Owner decision required.`,
    file,
  );
}

/** Key path is not defined in the file's schema. */
export function unknownKeyError(
  key: string,
  file: string,
  options?: ConfigErrorOptions,
): ConfigError {
  return new ConfigError(
    key,
    "unknown_key",
    `Configuration key '${key}' does not exist in ${file}.`,
    file,
    options,
  );
}

/** Value has the wrong type; `expected` names the expected type. */
export function invalidTypeError(
  key: string,
  file: string,
  expected: string,
  options?: ConfigErrorOptions,
): ConfigError {
  return new ConfigError(
    key,
    "invalid_type",
    `Configuration value '${key}' in ${file} is invalid: expected ${expected}.`,
    file,
    options,
  );
}

/** Value fails a number rule, enum or refinement; `ruleText` describes the rule. */
export function invalidValueError(
  key: string,
  file: string,
  ruleText: string,
  options?: ConfigErrorOptions,
): ConfigError {
  return new ConfigError(
    key,
    "invalid_value",
    `Configuration value '${key}' in ${file} is invalid: ${ruleText}.`,
    file,
    options,
  );
}

/** Config file not found or unreadable. The key is the file path. */
export function fileMissingError(
  path: string,
  systemMessage: string,
  options?: ConfigErrorOptions,
): ConfigError {
  return new ConfigError(
    path,
    "file_missing",
    `Configuration file ${path} could not be read: ${systemMessage}.`,
    path,
    options,
  );
}

/** Invalid YAML, duplicate key or several documents. The key is the file path. */
export function yamlSyntaxError(
  path: string,
  parserMessage: string,
  options?: ConfigErrorOptions,
): ConfigError {
  return new ConfigError(
    path,
    "yaml_syntax",
    `Configuration file ${path} contains invalid YAML: ${parserMessage}.`,
    path,
    options,
  );
}

/**
 * A contract rule failed (/ega request contract, FR-PANEL-3).
 * `ruleText` is the rule-specific text; the message always starts with the key.
 */
export function contractError(
  key: string,
  ruleText: string,
  file?: string,
): ConfigError {
  const location = file === undefined ? "" : ` in ${file}`;
  return new ConfigError(
    key,
    "contract",
    `Configuration value '${key}'${location} is invalid: ${ruleText}.`,
    file,
  );
}
