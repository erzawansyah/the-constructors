/**
 * Tests of the structural-and-rehearsal config keys (FR-STRUCT-19,
 * FR-STRUCT-39).
 *
 * Every value set here is TEST ONLY, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { EGA_CONTRACT_FIELDS, buildEgaConfigFrom } from "../ega";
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

const FILE_PATHS = {
  procedure: path.resolve(
    process.cwd(),
    "app-config",
    "psychometric-procedure.yaml",
  ),
  model: path.resolve(process.cwd(), "app-config", "model-config.yaml"),
  runtime: path.resolve(process.cwd(), "app-config", "pipeline-runtime.yaml"),
} as const;

type FileId = keyof typeof FILE_PATHS;
type Mapping = Record<string, Record<string, unknown>>;

/** Committed file as YAML text with `set` applied to the parsed document (TEST ONLY). */
function fileText(
  fileId: FileId,
  set: (doc: Mapping) => void = () => {},
): string {
  const doc = YAML.parse(readCommittedConfigText(fileId)) as Mapping;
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

const procedureWith = (order: unknown): string =>
  fileText("procedure", (doc) => {
    doc.structural_screening!.selection_order = order;
  });

describe("structural-and-rehearsal config keys", () => {
  const temp = useTempDirs();

  describe("null new keys throw unset, naming the key", () => {
    it("structural_screening.selection_order", () => {
      const key = "structural_screening.selection_order";
      const dir = temp.makeTempDir();
      writeConfigText(dir, "procedure", procedureWith(null));
      const error = catchError(() => get("procedure", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });

    it("embedding.max_batch_size", () => {
      const key = "embedding.max_batch_size";
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "model",
        fileText("model", (doc) => {
          doc.embedding!.max_batch_size = null;
        }),
      );
      const error = catchError(() => get("model", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });

    it("r_service.request_timeout_seconds", () => {
      const key = "r_service.request_timeout_seconds";
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "runtime",
        fileText("runtime", (doc) => {
          doc.r_service = { request_timeout_seconds: null };
        }),
      );
      const error = catchError(() => get("runtime", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });

    it("stages.structural_screening_attempt_timeout_seconds", () => {
      const key = "stages.structural_screening_attempt_timeout_seconds";
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "runtime",
        fileText("runtime", (doc) => {
          doc.stages!.structural_screening_attempt_timeout_seconds = null;
        }),
      );
      const error = catchError(() => get("runtime", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });
  });

  describe("selection_order validation", () => {
    const parse = (order: unknown) =>
      parseConfigText("procedure", procedureWith(order), FILE_PATHS.procedure);

    it("loads a set order (TEST ONLY)", () => {
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        "procedure",
        procedureWith(["stability", "i_cvi", "kappa_star", "attribute_flags"]),
      );
      expect(
        get("procedure", "structural_screening.selection_order", {
          configDir: dir,
        }),
      ).toEqual(["stability", "i_cvi", "kappa_star", "attribute_flags"]);
    });

    it("rejects a repeated entry (TEST ONLY)", () => {
      const error = catchError(() => parse(["i_cvi", "i_cvi"]));
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("structural_screening.selection_order");
    });

    it("rejects an unknown entry (TEST ONLY)", () => {
      const error = catchError(() => parse(["i_cvi", "not_a_criterion"]));
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("structural_screening.selection_order");
    });

    it("rejects an empty list (TEST ONLY)", () => {
      const error = catchError(() => parse([]));
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("structural_screening.selection_order");
    });
  });

  describe("non-positive numbers are rejected (TEST ONLY)", () => {
    it.each([0, -1])("embedding.max_batch_size %s", (bad) => {
      const text = fileText("model", (doc) => {
        doc.embedding!.max_batch_size = bad;
      });
      const error = catchError(() =>
        parseConfigText("model", text, FILE_PATHS.model),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("embedding.max_batch_size");
    });

    it("embedding.max_batch_size rejects a non-integer", () => {
      const text = fileText("model", (doc) => {
        doc.embedding!.max_batch_size = 1.5;
      });
      const error = catchError(() =>
        parseConfigText("model", text, FILE_PATHS.model),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("embedding.max_batch_size");
    });

    it.each([0, -1])("r_service.request_timeout_seconds %s", (bad) => {
      const text = fileText("runtime", (doc) => {
        doc.r_service = { request_timeout_seconds: bad };
      });
      const error = catchError(() =>
        parseConfigText("runtime", text, FILE_PATHS.runtime),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain("r_service.request_timeout_seconds");
    });

    it.each([0, -1])(
      "stages.structural_screening_attempt_timeout_seconds %s",
      (bad) => {
        const text = fileText("runtime", (doc) => {
          doc.stages!.structural_screening_attempt_timeout_seconds = bad;
        });
        const error = catchError(() =>
          parseConfigText("runtime", text, FILE_PATHS.runtime),
        );
        expect(error.reason).toBe("invalid_value");
        expect(error.message).toContain(
          "stages.structural_screening_attempt_timeout_seconds",
        );
      },
    );
  });

  it("the committed files still load with the new keys", () => {
    const dir = copyCommittedConfig();
    try {
      for (const id of ["procedure", "model", "runtime", "copy"] as const) {
        expect(() => loadConfig(id, { configDir: dir })).not.toThrow();
      }
    } finally {
      removeDir(dir);
    }
  });

  it("the committed selection_order is the owner's list", () => {
    const dir = copyCommittedConfig();
    try {
      expect(
        get("procedure", "structural_screening.selection_order", {
          configDir: dir,
        }),
      ).toEqual(["i_cvi", "kappa_star", "stability", "attribute_flags"]);
    } finally {
      removeDir(dir);
    }
  });

  it("buildEgaConfigFrom ignores selection_order", () => {
    const doc = YAML.parse(readCommittedConfigText("procedure")) as Mapping;
    const section = doc.structural_screening! as Parameters<
      typeof buildEgaConfigFrom
    >[0];
    const out: Record<string, unknown> = { ...buildEgaConfigFrom(section) };
    expect(Object.keys(out).sort()).toEqual([...EGA_CONTRACT_FIELDS].sort());
    expect("selection_order" in out).toBe(false);
  });
});
