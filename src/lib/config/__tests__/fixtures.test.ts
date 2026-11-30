/**
 * Smoke test for the temp-directory fixture helpers (Requirement 14.12).
 *
 * No config value is typed here: data comes from the committed files, which
 * are only read. The one hand-written YAML string below is TEST ONLY and
 * holds no config value.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { loadConfig } from "../loader";
import {
  COMMITTED_CONFIG_DIR,
  TEMP_DIR_PREFIX,
  configFilePath,
  readCommittedConfigText,
  removeDir,
  useTempDirs,
  writeConfigFile,
} from "./fixtures";

const FILE_IDS = Object.keys(CONFIG_FILES) as ConfigFileId[];

describe("fixture helpers", () => {
  const temp = useTempDirs();

  it("creates temp dirs under os.tmpdir() with the fixture prefix", () => {
    const dir = temp.makeTempDir();
    expect(path.dirname(dir)).toBe(path.resolve(os.tmpdir()));
    expect(path.basename(dir).startsWith(TEMP_DIR_PREFIX)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("writes config objects as YAML that loadConfig reads back unchanged", () => {
    const committed = temp.copyCommittedConfig();
    const data = Object.fromEntries(
      FILE_IDS.map((id) => [id, YAML.parse(readCommittedConfigText(id))]),
    );
    const written = temp.writeConfigDir(data);

    for (const id of FILE_IDS) {
      expect(fs.existsSync(configFilePath(written, id))).toBe(true);
      expect(loadConfig(id, { configDir: written })).toEqual(
        loadConfig(id, { configDir: committed }),
      );
    }
  });

  it("writes raw text unchanged, including CRLF", () => {
    const text = "# TEST ONLY\r\nnot: [valid\r\n";
    const dir = temp.writeConfigDir({}, { procedure: text });
    expect(fs.readFileSync(configFilePath(dir, "procedure"), "utf8")).toBe(text);
    expect(fs.existsSync(configFilePath(dir, "model"))).toBe(false);
  });

  it("rejects writes into the committed app-config directory", () => {
    expect(() => writeConfigFile(COMMITTED_CONFIG_DIR, "copy", {})).toThrow(
      /must not write into the committed config directory/,
    );
    expect(() => removeDir(COMMITTED_CONFIG_DIR)).toThrow();
  });

  it("removeDir deletes a directory and its files", () => {
    const dir = temp.copyCommittedConfig(["copy"]);
    removeDir(dir);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("useTempDirs cleanup", () => {
  const temp = useTempDirs();
  let created: string | undefined;

  it("tracks a directory during the test", () => {
    created = temp.copyCommittedConfig();
    expect(temp.dirs).toContain(created);
    expect(fs.existsSync(created)).toBe(true);
  });

  it("removed it after the previous test", () => {
    expect(created).toBeDefined();
    expect(fs.existsSync(created as string)).toBe(false);
    expect(temp.dirs).toEqual([]);
  });
});
