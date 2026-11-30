/**
 * Example and edge-case tests for the file I/O layer (`loader.ts`).
 *
 * Feature: config-structure. Validates: Requirements 8.6, 9.2, 9.3, 9.4, 12.1, 12.3.
 *
 * Every fixture lives in a temp directory created by `useTempDirs()`; the
 * committed `app-config/` directory is only read (copied). The spy targets
 * `fs.readFileSync` on the default import of `node:fs`, the same object
 * `loader.ts` calls at run time.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError } from "../errors";
import { clearConfigCache, loadConfig } from "../loader";
import { configFilePath, readCommittedConfigText, useTempDirs, writeConfigText } from "./fixtures";

const temp = useTempDirs();

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Calls `fn` and returns the ConfigError it throws; fails the test otherwise. */
function catchConfigError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("Expected a ConfigError, but nothing was thrown.");
}

/** Number of `readFileSync` calls on `filePath` recorded by `spy`. */
function readsOf(spy: { mock: { calls: unknown[][] } }, filePath: string): number {
  return spy.mock.calls.filter((call) => call[0] === filePath).length;
}

/**
 * The committed procedure text with `feedback_tiers.tier3_min` replaced by
 * `value`, so two temp dirs can be told apart. TEST ONLY: the values passed in
 * are markers for directory selection, not owner decisions.
 */
function procedureTextWithTier3(value: number): string {
  const text = readCommittedConfigText("procedure");
  const pattern = /^(\s*tier3_min:)[^\n#]*/m;
  expect(pattern.test(text)).toBe(true);
  return text.replace(pattern, `$1 ${value}`);
}

/** Creates a temp dir holding only a procedure file marked with `tier3`. */
function markedProcedureDir(tier3: number): string {
  const dir = temp.makeTempDir();
  writeConfigText(dir, "procedure", procedureTextWithTier3(tier3));
  return dir;
}

describe("loadConfig: file-level errors (Requirement 8.6)", () => {
  it("throws file_missing naming the absolute file path when the file does not exist", () => {
    const dir = temp.makeTempDir();
    const expectedPath = configFilePath(dir, "procedure");
    expect(path.isAbsolute(expectedPath)).toBe(true);

    const error = catchConfigError(() => loadConfig("procedure", { configDir: dir }));

    expect(error.reason).toBe("file_missing");
    expect(error.key).toBe(expectedPath);
    expect(error.file).toBe(expectedPath);
    expect(error.message.startsWith(`Configuration file ${expectedPath} could not be read: `)).toBe(
      true,
    );
  });

  it("throws yaml_syntax naming the file path for invalid YAML", () => {
    const dir = temp.makeTempDir();
    const filePath = writeConfigText(dir, "procedure", "item_generation: [unclosed\n");

    const error = catchConfigError(() => loadConfig("procedure", { configDir: dir }));

    expect(error.reason).toBe("yaml_syntax");
    expect(error.key).toBe(filePath);
    expect(error.file).toBe(filePath);
    expect(error.message.startsWith(`Configuration file ${filePath} contains invalid YAML: `)).toBe(
      true,
    );
  });

  it("rejects a duplicate key as yaml_syntax", () => {
    const dir = temp.makeTempDir();
    const filePath = writeConfigText(
      dir,
      "procedure",
      "feedback_tiers:\n  tier3_min: 1\n  tier3_min: 2\n", // TEST ONLY values
    );

    const error = catchConfigError(() => loadConfig("procedure", { configDir: dir }));

    expect(error.reason).toBe("yaml_syntax");
    expect(error.key).toBe(filePath);
  });

  it("rejects a multi-document file as yaml_syntax", () => {
    const dir = temp.makeTempDir();
    const committed = readCommittedConfigText("procedure");
    const filePath = writeConfigText(dir, "procedure", `${committed}\n---\n${committed}`);

    const error = catchConfigError(() => loadConfig("procedure", { configDir: dir }));

    expect(error.reason).toBe("yaml_syntax");
    expect(error.key).toBe(filePath);
  });
});

describe("loadConfig: cache (Requirements 9.2, 9.3, 9.4)", () => {
  it("reads the file on the first call and returns the cached result on the second", () => {
    const dir = temp.copyCommittedConfig(["procedure"]);
    const filePath = configFilePath(dir, "procedure");
    const spy = vi.spyOn(fs, "readFileSync");

    const first = loadConfig("procedure", { configDir: dir });
    expect(readsOf(spy, filePath)).toBe(1);

    const second = loadConfig("procedure", { configDir: dir });
    expect(readsOf(spy, filePath)).toBe(1);
    expect(second).toBe(first);
  });

  it("re-reads the file after clearConfigCache", () => {
    const dir = markedProcedureDir(111); // TEST ONLY marker
    const filePath = configFilePath(dir, "procedure");
    const spy = vi.spyOn(fs, "readFileSync");

    expect(loadConfig("procedure", { configDir: dir }).feedback_tiers.tier3_min).toBe(111);
    writeConfigText(dir, "procedure", procedureTextWithTier3(222)); // TEST ONLY marker

    // Still cached: the edit is not visible yet.
    expect(loadConfig("procedure", { configDir: dir }).feedback_tiers.tier3_min).toBe(111);
    expect(readsOf(spy, filePath)).toBe(1);

    clearConfigCache();
    expect(loadConfig("procedure", { configDir: dir }).feedback_tiers.tier3_min).toBe(222);
    expect(readsOf(spy, filePath)).toBe(2);
  });

  it("does not cache a failed load, so a fixed file loads on the next call", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "procedure", "item_generation: [unclosed\n");

    expect(catchConfigError(() => loadConfig("procedure", { configDir: dir })).reason).toBe(
      "yaml_syntax",
    );

    writeConfigText(dir, "procedure", procedureTextWithTier3(333)); // TEST ONLY marker
    expect(loadConfig("procedure", { configDir: dir }).feedback_tiers.tier3_min).toBe(333);
  });

  it("does not cache a missing file, so a file created later loads on the next call", () => {
    const dir = temp.makeTempDir();

    expect(catchConfigError(() => loadConfig("procedure", { configDir: dir })).reason).toBe(
      "file_missing",
    );

    writeConfigText(dir, "procedure", procedureTextWithTier3(444)); // TEST ONLY marker
    expect(loadConfig("procedure", { configDir: dir }).feedback_tiers.tier3_min).toBe(444);
  });
});

describe("loadConfig: directory selection (Requirements 12.1, 12.3)", () => {
  it("reads from APP_CONFIG_DIR when no explicit directory is given", () => {
    const envDir = markedProcedureDir(555); // TEST ONLY marker
    vi.stubEnv("APP_CONFIG_DIR", envDir);
    const spy = vi.spyOn(fs, "readFileSync");

    expect(loadConfig("procedure").feedback_tiers.tier3_min).toBe(555);
    expect(readsOf(spy, configFilePath(envDir, "procedure"))).toBe(1);
  });

  it("reads from the explicit directory, which wins over APP_CONFIG_DIR", () => {
    const envDir = markedProcedureDir(555); // TEST ONLY marker
    const explicitDir = markedProcedureDir(666); // TEST ONLY marker
    vi.stubEnv("APP_CONFIG_DIR", envDir);
    const spy = vi.spyOn(fs, "readFileSync");

    expect(loadConfig("procedure", { configDir: explicitDir }).feedback_tiers.tier3_min).toBe(666);
    expect(readsOf(spy, configFilePath(explicitDir, "procedure"))).toBe(1);
    expect(readsOf(spy, configFilePath(envDir, "procedure"))).toBe(0);
  });

  it("keeps separate cache entries for different directories", () => {
    const dirA = markedProcedureDir(777); // TEST ONLY marker
    const dirB = markedProcedureDir(888); // TEST ONLY marker
    const spy = vi.spyOn(fs, "readFileSync");

    vi.stubEnv("APP_CONFIG_DIR", dirA);
    expect(loadConfig("procedure").feedback_tiers.tier3_min).toBe(777);

    vi.stubEnv("APP_CONFIG_DIR", dirB);
    expect(loadConfig("procedure").feedback_tiers.tier3_min).toBe(888);

    // Both are now cached: switching back reads nothing new.
    vi.stubEnv("APP_CONFIG_DIR", dirA);
    expect(loadConfig("procedure").feedback_tiers.tier3_min).toBe(777);
    expect(loadConfig("procedure", { configDir: dirB }).feedback_tiers.tier3_min).toBe(888);

    expect(readsOf(spy, configFilePath(dirA, "procedure"))).toBe(1);
    expect(readsOf(spy, configFilePath(dirB, "procedure"))).toBe(1);
  });
});
