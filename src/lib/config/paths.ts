/**
 * Resolution of the config directory (Requirement 12, design D3).
 *
 * Pure given its arguments: no file system access and nothing read at import.
 * `process.env` and `process.cwd()` are only evaluated as default arguments,
 * when the function is called.
 */

import path from "node:path";

export interface LoadOptions {
  /** Explicit config directory; takes precedence over `APP_CONFIG_DIR`. */
  configDir?: string;
}

/** Directory name used when neither an explicit directory nor `APP_CONFIG_DIR` is given. */
const DEFAULT_CONFIG_DIR_NAME = "app-config";

/**
 * Returns the absolute config directory.
 *
 * Precedence:
 * 1. `options.configDir`, when non-empty.
 * 2. `env.APP_CONFIG_DIR`, when non-empty.
 * 3. `<cwd>/app-config`.
 *
 * An empty string counts as "not given" for both `options.configDir` and
 * `APP_CONFIG_DIR`, so `""` falls through to the next source in the same way.
 * Relative values are resolved against `cwd`; absolute values are returned
 * normalised. No absolute path is hard-coded.
 */
export function resolveConfigDir(
  options?: LoadOptions,
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  const explicit = options?.configDir;
  if (explicit !== undefined && explicit !== "") {
    return path.resolve(cwd, explicit);
  }

  const fromEnv = env.APP_CONFIG_DIR;
  if (fromEnv !== undefined && fromEnv !== "") {
    return path.resolve(cwd, fromEnv);
  }

  return path.resolve(cwd, DEFAULT_CONFIG_DIR_NAME);
}
