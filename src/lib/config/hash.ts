/**
 * Config version hashing (design "hash.ts", decision D3; Requirements 13.1, 13.2).
 *
 * Reports cite the config version as a SHA-256 over the file text, not the
 * parsed object, so comment edits also change the version. Line endings are
 * normalised to LF first, so CRLF and LF checkouts give the same hash.
 *
 * `normalizeLineEndings` and `hashConfigText` are pure. The file readers read
 * nothing at import time: `node:fs` is only called inside `getConfigHash`.
 *
 * `node:fs` is imported as the default export and called as
 * `fs.readFileSync(...)` at call time, matching `loader.ts`, so
 * `vi.spyOn(fs, "readFileSync")` and `vi.mock("node:fs")` intercept the read.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileMissingError } from "./errors";
import { CONFIG_FILES, type ConfigFileId } from "./files";
import { resolveConfigDir, type LoadOptions } from "./paths";

/** Replaces every "\r\n" with "\n". */
export function normalizeLineEndings(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

/** SHA-256 hex digest of the LF-normalised text encoded as UTF-8. */
export function hashConfigText(text: string): string {
  return createHash("sha256")
    .update(normalizeLineEndings(text), "utf8")
    .digest("hex");
}

/**
 * Hash of one config file in the resolved config directory.
 *
 * Reads the file text without validating it. Throws ConfigError
 * `file_missing` (key = absolute file path) when the file cannot be read.
 */
export function getConfigHash(
  file: ConfigFileId,
  options?: LoadOptions,
): string {
  const filePath = path.join(
    resolveConfigDir(options),
    CONFIG_FILES[file].fileName,
  );
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw fileMissingError(filePath, message, { cause: error });
  }
  return hashConfigText(text);
}

/** Hashes of all config files, keyed by file id. */
export function getConfigHashes(
  options?: LoadOptions,
): Record<ConfigFileId, string> {
  return {
    procedure: getConfigHash("procedure", options),
    model: getConfigHash("model", options),
    copy: getConfigHash("copy", options),
    runtime: getConfigHash("runtime", options),
  };
}
