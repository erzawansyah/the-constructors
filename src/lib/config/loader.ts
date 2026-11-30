/**
 * File I/O layer: lazy, cached loading of the config files
 * (design "loader.ts", decisions D3 and D4; Requirements 8.6, 9.1 to 9.5).
 *
 * This is the only module of the loader that touches the file system. Nothing
 * is read at import time: `node:fs` (and, through `parse.ts`, `yaml`) are
 * imported statically but only called inside `loadConfig`.
 *
 * `node:fs` is imported as the default export (the CommonJS module object) and
 * called as `fs.readFileSync(...)` at call time. That object is mutable, so
 * both `vi.mock("node:fs")` (with a `default` in the factory) and
 * `vi.spyOn(fs, "readFileSync")` on `import fs from "node:fs"` intercept the
 * read. A named import or an ESM namespace import would bind to the frozen
 * module namespace, which `vi.spyOn` cannot redefine.
 */
import fs from "node:fs";
import path from "node:path";
import { fileMissingError } from "./errors";
import { CONFIG_FILES, type ConfigData, type ConfigFileId } from "./files";
import { parseConfigText } from "./parse";
import { resolveConfigDir, type LoadOptions } from "./paths";

/**
 * Validated data per `${resolvedDir}\u0000${file}`. Empty at import; only
 * successful loads are stored, so a fixed file is picked up on the next call.
 */
const cache = new Map<string, unknown>();

function cacheKey(dir: string, file: ConfigFileId): string {
  return `${dir}\u0000${file}`;
}

/**
 * Returns the validated data of one config file.
 *
 * The directory comes from `resolveConfigDir(options)`. The first call per
 * (directory, file) reads the file synchronously and validates it; later calls
 * return the cached value without reading again.
 *
 * Throws ConfigError:
 * - `file_missing` (key = absolute file path) when the file cannot be read;
 * - any error from `parseConfigText` (`yaml_syntax`, `invalid_type`,
 *   `unknown_key`, `invalid_value`) when the content is invalid.
 */
export function loadConfig<F extends ConfigFileId>(
  file: F,
  options?: LoadOptions,
): ConfigData<F> {
  const dir = resolveConfigDir(options);
  const key = cacheKey(dir, file);
  if (cache.has(key)) {
    // Only values produced by parseConfigText(file, ...) are stored under this key.
    return cache.get(key) as ConfigData<F>;
  }

  const filePath = path.join(dir, CONFIG_FILES[file].fileName);
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw fileMissingError(filePath, message, { cause: error });
  }

  const data = parseConfigText(file, text, filePath);
  cache.set(key, data);
  return data;
}

/** Empties the cache so the next `loadConfig` call reads from disk again. Intended for tests. */
export function clearConfigCache(): void {
  cache.clear();
}
