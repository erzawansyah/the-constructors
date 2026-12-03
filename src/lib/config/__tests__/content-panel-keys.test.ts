/**
 * Tests of the content-panel config keys (content-panel FR-PANEL-06,
 * FR-PANEL-10, FR-PANEL-40..42).
 *
 * Every value set here is TEST ONLY, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { get } from "../get";
import { loadConfig } from "../loader";
import { parseConfigText } from "../parse";
import {
  copyCommittedConfig,
  readCommittedConfigText,
  removeDir,
  useTempDirs,
  writeConfigText,
} from "./fixtures";

const PROCEDURE_PATH = path.resolve(
  process.cwd(),
  "app-config",
  "psychometric-procedure.yaml",
);

type Mapping = Record<string, Record<string, unknown>>;

/** Committed file as an object with `set` applied (TEST ONLY). */
function fileText(
  fileId: "procedure" | "runtime" | "copy",
  set: (doc: Mapping) => void = () => {},
): string {
  const doc = YAML.parse(readCommittedConfigText(fileId)) as Mapping;
  set(doc);
  return YAML.stringify(doc);
}

function procedureWith(set: (panel: Record<string, unknown>) => void): string {
  return fileText("procedure", (doc) => {
    // TEST ONLY option lists so the refinement has something to compare.
    doc.content_panel!.relevance_options = ["TEST ONLY a", "TEST ONLY b"];
    // The owner has since set `relevant_options` in the committed file; keep
    // it a subset of the TEST ONLY list so only the key under test differs.
    doc.content_panel!.relevant_options = ["TEST ONLY b"];
    set(doc.content_panel!);
  });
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

const PROCEDURE_KEYS = [
  "content_panel.relevant_options",
  "content_panel.uncertain_rule",
  "content_panel.distinctiveness_mode",
  "content_panel.i_cvi_comparison",
  "content_panel.kappa_star_comparison",
] as const;

describe("content-panel config keys", () => {
  const temp = useTempDirs();

  describe.each(PROCEDURE_KEYS)("%s", (key) => {
    const field = key.split(".")[1]!;

    it("absent reads as unset, naming the key", () => {
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "procedure",
        procedureWith((p) => delete p[field]),
      );
      const error = catchError(() => get("procedure", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });

    it("null reads as unset, naming the key", () => {
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "procedure",
        procedureWith((p) => {
          p[field] = null;
        }),
      );
      const error = catchError(() => get("procedure", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
    });
  });

  it("null runtime timeout reads as unset, naming the key", () => {
    const key = "stages.content_panel_attempt_timeout_seconds";
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "runtime",
      fileText("runtime", (doc) => {
        doc.stages!.content_panel_attempt_timeout_seconds = null;
      }),
    );
    const error = catchError(() => get("runtime", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
  });

  it.each([
    "content_panel.relevance_question",
    "content_panel.distinctiveness_question",
  ] as const)("null copy %s reads as unset, naming the key", (key) => {
    const field = key.split(".")[1]!;
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "copy",
      fileText("copy", (doc) => {
        doc.content_panel![field] = null;
      }),
    );
    const error = catchError(() => get("copy", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
  });

  it("loads set values (TEST ONLY)", () => {
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "procedure",
      procedureWith((p) => {
        p.relevant_options = ["TEST ONLY b"];
        p.uncertain_rule = "exclude_from_denominator";
        p.distinctiveness_mode = "record";
        p.i_cvi_comparison = "gt";
        p.kappa_star_comparison = "gte";
      }),
    );
    const opts = { configDir: dir };
    expect(get("procedure", "content_panel.relevant_options", opts)).toEqual([
      "TEST ONLY b",
    ]);
    expect(get("procedure", "content_panel.uncertain_rule", opts)).toBe(
      "exclude_from_denominator",
    );
    expect(get("procedure", "content_panel.distinctiveness_mode", opts)).toBe(
      "record",
    );
    expect(get("procedure", "content_panel.i_cvi_comparison", opts)).toBe("gt");
    expect(get("procedure", "content_panel.kappa_star_comparison", opts)).toBe(
      "gte",
    );
  });

  it("rejects distinctiveness_mode 'gate' (TEST ONLY)", () => {
    const text = procedureWith((p) => {
      p.distinctiveness_mode = "gate";
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_value");
    expect(error.message).toContain("content_panel.distinctiveness_mode");
  });

  it("rejects relevant_options that are not a subset of relevance_options (TEST ONLY)", () => {
    const text = procedureWith((p) => {
      p.relevant_options = ["TEST ONLY b", "TEST ONLY not listed"];
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_value");
    expect(error.message).toContain("content_panel.relevant_options");
  });

  it.each(["i_cvi_comparison", "kappa_star_comparison"])(
    "rejects an invalid %s (TEST ONLY)",
    (field) => {
      const text = procedureWith((p) => {
        p[field] = "lt";
      });
      const error = catchError(() =>
        parseConfigText("procedure", text, PROCEDURE_PATH),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain(`content_panel.${field}`);
    },
  );

  it("rejects an invalid uncertain_rule (TEST ONLY)", () => {
    const text = procedureWith((p) => {
      p.uncertain_rule = "coerce";
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_value");
    expect(error.message).toContain("content_panel.uncertain_rule");
  });

  it("the committed files still load with the new null or absent keys", () => {
    const dir = copyCommittedConfig();
    try {
      expect(() => loadConfig("procedure", { configDir: dir })).not.toThrow();
      expect(() => loadConfig("runtime", { configDir: dir })).not.toThrow();
      expect(() => loadConfig("copy", { configDir: dir })).not.toThrow();
    } finally {
      removeDir(dir);
    }
  });
});
