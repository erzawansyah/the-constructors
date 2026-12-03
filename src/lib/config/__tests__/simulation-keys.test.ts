/**
 * Tests of the simulation config keys (FR-SIM-06, FR-SIM-30, FR-SIM-31).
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
const RUNTIME_PATH = path.resolve(
  process.cwd(),
  "app-config",
  "pipeline-runtime.yaml",
);

type Mapping = Record<string, Record<string, unknown>>;
type FileId = "procedure" | "copy" | "runtime";

/** Committed file as YAML text with `set` applied to the parsed document (TEST ONLY). */
function fileText(fileId: FileId, set: (doc: Mapping) => void): string {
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

const procedureWith = (key: string, value: unknown): string =>
  fileText("procedure", (doc) => {
    doc.simulation![key] = value;
  });

const parseProcedure = (text: string) =>
  parseConfigText("procedure", text, PROCEDURE_PATH);

const NULL_KEYS: ReadonlyArray<readonly [FileId, string, string]> = [
  ["procedure", "simulation", "enabled"],
  ["procedure", "simulation", "persona_rounding"],
  ["procedure", "simulation", "band_cut_low"],
  ["procedure", "simulation", "band_cut_high"],
  ["procedure", "simulation", "rehearsal_pass_rule"],
  ["copy", "simulation", "band_low"],
  ["copy", "simulation", "band_mid"],
  ["copy", "simulation", "band_high"],
  ["runtime", "stages", "simulation_attempt_timeout_seconds"],
];

describe("simulation config keys", () => {
  const temp = useTempDirs();

  describe("null new keys throw unset, naming the key", () => {
    it.each(NULL_KEYS)("%s: %s.%s", (fileId, section, leaf) => {
      const key = `${section}.${leaf}`;
      const dir = temp.makeTempDir();
      writeConfigText(
        dir,
        fileId,
        fileText(fileId, (doc) => {
          doc[section]![leaf] = null;
        }),
      );
      const error = catchError(() =>
        (get as (f: FileId, k: string, o: { configDir: string }) => unknown)(
          fileId,
          key,
          { configDir: dir },
        ),
      );
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
    });
  });

  describe("band cuts (TEST ONLY values)", () => {
    const withCuts = (low: unknown, high: unknown): string =>
      fileText("procedure", (doc) => {
        doc.simulation!.band_cut_low = low;
        doc.simulation!.band_cut_high = high;
      });

    it("accepts low below high", () => {
      expect(() => parseProcedure(withCuts(-1, 1))).not.toThrow();
    });

    it.each([
      [1, 1],
      [2, 1],
    ])("rejects low %s not below high %s", (low, high) => {
      const error = catchError(() => parseProcedure(withCuts(low, high)));
      expect(error.reason).toBe("invalid_value");
      expect(error.key).toBe("simulation.band_cut_low");
      expect(error.message).toContain(
        "band_cut_low must be less than band_cut_high",
      );
    });

    it("accepts one cut set and the other null", () => {
      expect(() => parseProcedure(withCuts(5, null))).not.toThrow();
      expect(() => parseProcedure(withCuts(null, -5))).not.toThrow();
    });
  });

  describe("enum keys reject unknown values (TEST ONLY)", () => {
    it.each(["persona_rounding", "rehearsal_pass_rule"])("%s", (leaf) => {
      const error = catchError(() =>
        parseProcedure(procedureWith(leaf, "not_a_value")),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.key).toBe(`simulation.${leaf}`);
    });

    it.each(["ceil", "floor", "round"])("accepts persona_rounding %s", (v) => {
      expect(() =>
        parseProcedure(procedureWith("persona_rounding", v)),
      ).not.toThrow();
    });

    it.each(["converged", "converged_and_loadings_positive"])(
      "accepts rehearsal_pass_rule %s",
      (v) => {
        expect(() =>
          parseProcedure(procedureWith("rehearsal_pass_rule", v)),
        ).not.toThrow();
      },
    );

    it.each(["disabled", "missing"])("accepts uncertain_handling %s", (v) => {
      expect(() =>
        parseProcedure(procedureWith("uncertain_handling", v)),
      ).not.toThrow();
    });
  });

  describe("enabled must be a boolean (TEST ONLY)", () => {
    it.each([true, false])("accepts %s", (v) => {
      expect(() => parseProcedure(procedureWith("enabled", v))).not.toThrow();
    });

    it.each(["yes", 1, 0, ["true"]])("rejects %j", (bad) => {
      const error = catchError(() =>
        parseProcedure(procedureWith("enabled", bad)),
      );
      expect(error.reason).toBe("invalid_type");
      expect(error.key).toBe("simulation.enabled");
    });

    it("false counts as set", () => {
      const dir = temp.makeTempDir();
      writeConfigText(dir, "procedure", procedureWith("enabled", false));
      expect(get("procedure", "simulation.enabled", { configDir: dir })).toBe(
        false,
      );
    });
  });

  describe("simulation_attempt_timeout_seconds (TEST ONLY values)", () => {
    it.each([0, -1])("rejects %s", (bad) => {
      const text = fileText("runtime", (doc) => {
        doc.stages!.simulation_attempt_timeout_seconds = bad;
      });
      const error = catchError(() =>
        parseConfigText("runtime", text, RUNTIME_PATH),
      );
      expect(error.reason).toBe("invalid_value");
      expect(error.message).toContain(
        "stages.simulation_attempt_timeout_seconds",
      );
    });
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
});
