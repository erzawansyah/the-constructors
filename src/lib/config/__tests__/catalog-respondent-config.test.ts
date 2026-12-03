/**
 * Tests of the catalog-respondent config keys (FR-CAT-27 to FR-CAT-30).
 *
 * Every value set here is TEST ONLY, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { get } from "../get";
import { readCommittedConfigText, useTempDirs, writeConfigText } from "./fixtures";

type Doc = Record<string, Record<string, unknown>>;

function fileText(fileId: "runtime" | "copy", set: (doc: Doc) => void): string {
  const doc = YAML.parse(readCommittedConfigText(fileId)) as Doc;
  set(doc);
  return YAML.stringify(doc);
}

function catchError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("expected a ConfigError");
}

const COPY_KEYS = [
  "catalog.search_label",
  "catalog.search_placeholder",
  "catalog.search_button",
  "catalog.search_empty",
  "catalog.citation_label",
  "catalog.doi_label",
  "catalog.license_label",
  "catalog.license_status.open",
  "catalog.license_status.closed",
  "catalog.license_status.unknown",
  "respondent.intro_template",
] as const;

function setCopy(doc: Doc, key: string, value: unknown): void {
  const parts = key.split(".");
  let node: Record<string, unknown> = doc;
  for (const p of parts.slice(0, -1)) node = node[p] as Record<string, unknown>;
  node[parts[parts.length - 1]!] = value;
}

describe("catalog-respondent config keys", () => {
  const temp = useTempDirs();

  it.each(COPY_KEYS)("reading %s while null throws ConfigError naming the key", (key) => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "copy", fileText("copy", (doc) => setCopy(doc, key, null)));
    const error = catchError(() => get("copy", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
  });

  it("reading ui.catalog_search_max_chars while null throws ConfigError naming the key", () => {
    const key = "ui.catalog_search_max_chars";
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "runtime",
      fileText("runtime", (doc) => {
        doc.ui!.catalog_search_max_chars = null;
      }),
    );
    const error = catchError(() => get("runtime", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
  });

  it("a template without {item_count} is rejected", () => {
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "copy",
      fileText("copy", (doc) => setCopy(doc, "respondent.intro_template", "TEST ONLY {scale_name}")),
    );
    const error = catchError(() => get("copy", "respondent.intro_template", { configDir: dir }));
    expect(error.reason).toBe("invalid_value");
  });

  it("a template without {scale_name} is rejected", () => {
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "copy",
      fileText("copy", (doc) => setCopy(doc, "respondent.intro_template", "TEST ONLY {item_count}")),
    );
    const error = catchError(() => get("copy", "respondent.intro_template", { configDir: dir }));
    expect(error.reason).toBe("invalid_value");
  });

  it("a non-integer ui.catalog_search_max_chars is rejected", () => {
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "runtime",
      fileText("runtime", (doc) => {
        doc.ui!.catalog_search_max_chars = 2.5; // TEST ONLY
      }),
    );
    const error = catchError(() => get("runtime", "ui.catalog_search_max_chars", { configDir: dir }));
    expect(error.reason).toBe("invalid_value");
  });
});
