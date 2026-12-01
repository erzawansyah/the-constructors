import "server-only";
/**
 * Server-only copy helper (ui-shell design "The copy helper", Requirement 1).
 *
 * Reads a text from `app-config/copy-text.yaml` only through the config
 * loader's `get("copy", key)` and fills its `{placeholders}`. A null, absent
 * or empty value makes `get` throw `ConfigError` (reason `unset`) naming the
 * key; that error propagates unchanged and no fallback text is returned.
 */
import { get } from "@/lib/config";
import type { CopyConfig, KeyPath, PathValue } from "@/lib/config";
import { fillPlaceholders, type PlaceholderValues } from "./interpolate";

/**
 * Every leaf key of the copy schema whose value is a text. List-valued keys
 * (`*.placeholders`, `result_phrasing.allowed`) are excluded because `copy()`
 * returns one string; read those through `get("copy", ...)` directly.
 */
export type CopyKeyPath = {
  [P in KeyPath<CopyConfig>]: NonNullable<PathValue<CopyConfig, P>> extends string
    ? P
    : never;
}[KeyPath<CopyConfig>];

/** Returns the copy text at `key` with its placeholders filled from `values`. */
export function copy(key: CopyKeyPath, values?: PlaceholderValues): string {
  return fillPlaceholders(key, get("copy", key), values);
}
