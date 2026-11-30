/**
 * Example tests for config hashing on disk (design "Testing Strategy",
 * hash.test.ts; Requirements 13.3, 14.13).
 *
 * Fixtures are written into temp directories with `writeConfigText`, so the
 * bytes on disk are exactly the given text. The committed `app-config/` files
 * are only read, as the content base.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import { CONFIG_FILES, type ConfigFileId } from "../files";
import { getConfigHash, getConfigHashes, hashConfigText } from "../hash";
import { readCommittedConfigText, useTempDirs, writeConfigText } from "./fixtures";

const FILE_IDS = Object.keys(CONFIG_FILES) as ConfigFileId[];

const GITATTRIBUTES_PATH = fileURLToPath(new URL("../../../../.gitattributes", import.meta.url));

function toLf(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

function toCrlf(text: string): string {
  return toLf(text).replaceAll("\n", "\r\n");
}

describe("getConfigHash with CRLF and LF files", () => {
  const temp = useTempDirs();

  /** Writes every committed file into two temp dirs, one with LF and one with CRLF. */
  function writeLfAndCrlfDirs(): { lfDir: string; crlfDir: string } {
    const lfDir = temp.makeTempDir();
    const crlfDir = temp.makeTempDir();
    for (const fileId of FILE_IDS) {
      const base = readCommittedConfigText(fileId);
      writeConfigText(lfDir, fileId, toLf(base));
      writeConfigText(crlfDir, fileId, toCrlf(base));
    }
    return { lfDir, crlfDir };
  }

  it("writes files whose bytes really differ in line endings", () => {
    const { lfDir, crlfDir } = writeLfAndCrlfDirs();
    for (const fileId of FILE_IDS) {
      const fileName = CONFIG_FILES[fileId].fileName;
      const lfBytes = fs.readFileSync(`${lfDir}/${fileName}`);
      const crlfBytes = fs.readFileSync(`${crlfDir}/${fileName}`);
      const lfText = lfBytes.toString("utf8");
      const crlfText = crlfBytes.toString("utf8");

      expect(lfText.includes("\n")).toBe(true);
      expect(lfText.includes("\r")).toBe(false);
      expect(crlfText.includes("\r\n")).toBe(true);
      // Every LF in the CRLF file is preceded by CR.
      expect(/(^|[^\r])\n/.test(crlfText)).toBe(false);
      expect(crlfBytes.length - lfBytes.length).toBe(lfText.split("\n").length - 1);
      expect(lfBytes.equals(crlfBytes)).toBe(false);
    }
  });

  it("returns the same hash for the CRLF and the LF file", () => {
    const { lfDir, crlfDir } = writeLfAndCrlfDirs();
    for (const fileId of FILE_IDS) {
      const lfHash = getConfigHash(fileId, { configDir: lfDir });
      const crlfHash = getConfigHash(fileId, { configDir: crlfDir });
      expect(lfHash).toMatch(/^[0-9a-f]{64}$/);
      expect(crlfHash).toBe(lfHash);
      expect(lfHash).toBe(hashConfigText(toLf(readCommittedConfigText(fileId))));
    }
  });

  it("getConfigHashes returns all three ids with matching hashes", () => {
    const { lfDir, crlfDir } = writeLfAndCrlfDirs();
    const lfHashes = getConfigHashes({ configDir: lfDir });
    const crlfHashes = getConfigHashes({ configDir: crlfDir });

    expect(Object.keys(lfHashes).sort()).toEqual([...FILE_IDS].sort());
    expect(crlfHashes).toEqual(lfHashes);
    for (const fileId of FILE_IDS) {
      expect(lfHashes[fileId]).toBe(getConfigHash(fileId, { configDir: lfDir }));
    }
    // Different files give different hashes.
    expect(new Set(Object.values(lfHashes)).size).toBe(FILE_IDS.length);
  });

  it("throws ConfigError file_missing for a missing file", () => {
    const emptyDir = temp.makeTempDir();
    let caught: unknown;
    try {
      getConfigHash("procedure", { configDir: emptyDir });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const error = caught as ConfigError;
    expect(error.reason).toBe("file_missing");
    expect(error.key).toContain(CONFIG_FILES.procedure.fileName);
    expect(error.message).toContain(CONFIG_FILES.procedure.fileName);
  });
});

describe(".gitattributes", () => {
  it("contains the line 'app-config/** text eol=lf'", () => {
    const lines = fs.readFileSync(GITATTRIBUTES_PATH, "utf8").split(/\r?\n/);
    expect(lines).toContain("app-config/** text eol=lf");
  });
});
