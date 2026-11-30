/**
 * High-level config accessors (design "get.ts", decision D8;
 * Requirements 10.1 to 10.7).
 *
 * `get()` loads a config file through the cached loader, resolves a dotted
 * key path against the file's schema and returns the value. A Null_Value
 * (`null`, absent or `""`) throws ConfigError `unset`; a path the schema does
 * not define throws ConfigError `unknown_key`. There is no default-value
 * parameter and no optional getter (Requirement 10.5): a missing owner
 * decision must stop the caller.
 *
 * Array elements are not addressable; lists are returned whole (D8).
 *
 * Nothing is read at import time.
 */
import path from "node:path";
import { resolveKey, schemaHasPath, isNullValue } from "./access";
import { CONFIG_FILES, type ConfigData, type ConfigFileId } from "./files";
import { loadConfig } from "./loader";
import { resolveConfigDir, type LoadOptions } from "./paths";

/** Countdown used to cap type recursion depth (keeps `tsc` fast). */
type PrevDepth = [never, 0, 1, 2, 3, 4, 5, 6, 7];

/** Maximum section nesting depth that `KeyPath` explores. */
type MaxKeyPathDepth = 8;

/**
 * True when `V` (ignoring `null`/`undefined`) is a section: a plain object
 * that is not an array. Arrays and primitives are leaves (D8).
 */
type IsSection<V> = [NonNullable<V>] extends [never]
  ? false
  : NonNullable<V> extends readonly unknown[]
    ? false
    : NonNullable<V> extends object
      ? true
      : false;

/**
 * Every dotted leaf path of `T`. Optional keys are made required (`-?`) and
 * nullable sections are unwrapped with `NonNullable` before recursing.
 * Recursion stops at arrays, primitives and after `MaxKeyPathDepth` levels.
 */
export type KeyPath<T, D extends number = MaxKeyPathDepth> = [D] extends [never]
  ? never
  : T extends object
    ? {
        [K in keyof T & string]-?: IsSection<T[K]> extends true
          ? `${K}.${KeyPath<NonNullable<T[K]>, PrevDepth[D]>}`
          : K;
      }[keyof T & string]
    : never;

/** The (possibly nullable) value type at dotted path `P` in `T`. */
export type PathValue<T, P extends string> = P extends `${infer Head}.${infer Rest}`
  ? Head extends keyof T
    ? PathValue<NonNullable<T[Head]>, Rest>
    : never
  : P extends keyof T
    ? T[P]
    : never;

function sourcePathOf(file: ConfigFileId, options?: LoadOptions): string {
  return path.join(resolveConfigDir(options), CONFIG_FILES[file].fileName);
}

/**
 * Dynamic access: returns the value at `keyPath` as `unknown`.
 *
 * Throws ConfigError `unset` for a Null_Value, `unknown_key` for a path not
 * defined in the schema, and any file-level error from `loadConfig`.
 */
export function getByPath(
  file: ConfigFileId,
  keyPath: string,
  options?: LoadOptions,
): unknown {
  const data = loadConfig(file, options);
  return resolveKey(
    CONFIG_FILES[file].schema,
    data,
    keyPath,
    sourcePathOf(file, options),
  );
}

/**
 * Typed access: `keyPath` is checked at compile time against the schema and
 * the return type is the field's type without `null`/`undefined`.
 *
 * Throws ConfigError `unset` when the value is a Null_Value (the message names
 * the key and says "Owner decision required"), `unknown_key` for a path not in
 * the schema, and any file-level error from `loadConfig`.
 */
export function get<F extends ConfigFileId, P extends KeyPath<ConfigData<F>>>(
  file: F,
  keyPath: P,
  options?: LoadOptions,
): NonNullable<PathValue<ConfigData<F>, P>> {
  // resolveKey returns only values validated by the schema of `file` at the
  // leaf `keyPath`, and never a Null_Value.
  return getByPath(file, keyPath, options) as NonNullable<
    PathValue<ConfigData<F>, P>
  >;
}

/**
 * True when `keyPath` is a leaf of the file's schema and its value is not a
 * Null_Value. Returns `false` for an unset or unknown key and never throws
 * for either. File-level and schema errors (`file_missing`, `yaml_syntax`,
 * `invalid_type`, `invalid_value`, `unknown_key` inside the file) propagate,
 * because a broken file is not a decision the owner skipped.
 */
export function isSet(
  file: ConfigFileId,
  keyPath: string,
  options?: LoadOptions,
): boolean {
  const data = loadConfig(file, options);
  if (!schemaHasPath(CONFIG_FILES[file].schema, keyPath)) return false;
  let current: unknown = data;
  for (const segment of keyPath.split(".")) {
    if (
      typeof current !== "object" ||
      current === null ||
      Array.isArray(current) ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return false;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return !isNullValue(current);
}
