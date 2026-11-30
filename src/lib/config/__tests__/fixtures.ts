/**
 * Temp-directory fixture helpers for loader, cache and file tests
 * (design "Testing Strategy"; Requirement 14.12).
 *
 * Every helper writes only into directories created under `os.tmpdir()`.
 * The committed `app-config/` directory is only ever read (by
 * `copyCommittedConfig`), never written.
 *
 * `node:fs` is the default import, as in `loader.ts`, so a test that spies on
 * `fs.readFileSync` sees the same object these helpers use.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach } from "vitest";
import YAML from "yaml";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { clearConfigCache } from "../loader";

/** Prefix of every temp directory these helpers create. */
export const TEMP_DIR_PREFIX = "constructors-config-";

/** Absolute path of the committed config directory (read only). */
export const COMMITTED_CONFIG_DIR: string = fileURLToPath(
  new URL("../../../../app-config/", import.meta.url),
);

const CONFIG_FILE_IDS = Object.keys(CONFIG_FILES) as ConfigFileId[];

/** Config contents per file. Values are `unknown` so tests can write invalid data. */
export type ConfigDataByFile = Partial<Record<ConfigFileId, unknown>>;

/** Raw text per file, for CRLF, invalid YAML or duplicate-key fixtures. */
export type ConfigTextByFile = Partial<Record<ConfigFileId, string>>;

/** Creates a new, empty temp directory and returns its absolute path. */
export function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), TEMP_DIR_PREFIX));
}

/** Absolute path of a config file inside `dir`. */
export function configFilePath(dir: string, fileId: ConfigFileId): string {
  return path.join(dir, CONFIG_FILES[fileId].fileName);
}

function assertNotCommittedDir(dir: string): void {
  const resolved = path.resolve(dir);
  const committed = path.resolve(COMMITTED_CONFIG_DIR);
  const relative = path.relative(committed, resolved);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    throw new Error(
      `Fixture helpers must not write into the committed config directory ${committed}.`,
    );
  }
}

/** Writes `text` unchanged (bytes as given, UTF-8) as the file for `fileId`. Returns the file path. */
export function writeConfigText(dir: string, fileId: ConfigFileId, text: string): string {
  assertNotCommittedDir(dir);
  const filePath = configFilePath(dir, fileId);
  fs.writeFileSync(filePath, text, "utf8");
  return filePath;
}

/** Serialises `data` with `YAML.stringify` and writes it as the file for `fileId`. Returns the file path. */
export function writeConfigFile(dir: string, fileId: ConfigFileId, data: unknown): string {
  return writeConfigText(dir, fileId, YAML.stringify(data));
}

/**
 * Creates a temp directory and writes each given file into it: objects in
 * `data` as YAML, strings in `text` unchanged. A file given in both is an
 * error. Files given in neither are not written. Returns the directory.
 */
export function writeConfigDir(data: ConfigDataByFile, text: ConfigTextByFile = {}): string {
  const dir = makeTempDir();
  for (const fileId of CONFIG_FILE_IDS) {
    const hasData = Object.hasOwn(data, fileId);
    const hasText = Object.hasOwn(text, fileId);
    if (hasData && hasText) {
      throw new Error(`writeConfigDir: '${fileId}' given both as data and as text.`);
    }
    if (hasData) writeConfigFile(dir, fileId, data[fileId]);
    const raw = text[fileId];
    if (raw !== undefined) writeConfigText(dir, fileId, raw);
  }
  return dir;
}

/** Reads the committed text of one config file (read only). */
export function readCommittedConfigText(fileId: ConfigFileId): string {
  return fs.readFileSync(configFilePath(COMMITTED_CONFIG_DIR, fileId), "utf8");
}

/**
 * Creates a temp directory holding byte-for-byte copies of the committed
 * config files (all three by default). Returns the directory.
 */
export function copyCommittedConfig(fileIds: readonly ConfigFileId[] = CONFIG_FILE_IDS): string {
  const dir = makeTempDir();
  for (const fileId of fileIds) {
    fs.copyFileSync(configFilePath(COMMITTED_CONFIG_DIR, fileId), configFilePath(dir, fileId));
  }
  return dir;
}

/** Removes a directory created by these helpers. Missing directories are ignored. */
export function removeDir(dir: string): void {
  assertNotCommittedDir(dir);
  fs.rmSync(dir, { recursive: true, force: true });
}

export interface TempDirs {
  makeTempDir(): string;
  writeConfigDir(data: ConfigDataByFile, text?: ConfigTextByFile): string;
  copyCommittedConfig(fileIds?: readonly ConfigFileId[]): string;
  /** Directories created since the last cleanup. */
  readonly dirs: readonly string[];
}

/**
 * Call once at the top level of a test file (or inside a `describe`). Returns
 * directory helpers that record every directory they create. After each test,
 * the recorded directories are removed and the loader cache is cleared.
 */
export function useTempDirs(): TempDirs {
  const dirs: string[] = [];
  const track = (dir: string): string => {
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    clearConfigCache();
    for (const dir of dirs.splice(0)) removeDir(dir);
  });

  return {
    makeTempDir: () => track(makeTempDir()),
    writeConfigDir: (data, text) => track(writeConfigDir(data, text)),
    copyCommittedConfig: (fileIds) => track(copyCommittedConfig(fileIds)),
    get dirs() {
      return dirs;
    },
  };
}
