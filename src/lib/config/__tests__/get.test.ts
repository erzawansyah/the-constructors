/**
 * Example tests for the `get`, `getByPath` and `isSet` accessors against
 * temp-dir fixtures (design "Testing Strategy", get.test.ts; Requirements
 * 14.2, 14.3).
 *
 * Each fixture starts from the committed procedure file, parsed and copied
 * into a temp directory, with specific leaves overwritten by TEST ONLY
 * values. No assertion depends on a committed (Initial_Content) value, so
 * owner edits to `app-config/` keep this file green. Nothing is written to
 * `app-config/`.
 *
 * Compile-time checks of `get()` key paths live in `get.types.ts`.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { get, getByPath, isSet } from "../get";
import { readCommittedConfigText, useTempDirs } from "./fixtures";

type Section = Record<string, unknown>;

/** Committed procedure data as a mutable plain object. */
function committedProcedure(): Record<string, Section> {
  return YAML.parse(readCommittedConfigText("procedure")) as Record<string, Section>;
}

function section(data: Record<string, Section>, name: string): Section {
  const value = data[name];
  if (value === undefined) throw new Error(`fixture: section '${name}' missing`);
  return value;
}

/** Runs `fn` and returns the ConfigError it throws; fails if it throws nothing else. */
function catchConfigError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error("expected a ConfigError, but nothing was thrown");
}

describe("get / getByPath / isSet on temp-dir fixtures", () => {
  const temp = useTempDirs();

  /**
   * Writes a procedure fixture with these TEST ONLY leaves:
   * - content_panel.i_cvi_threshold = 0.8 (set number)
   * - content_panel.kappa_star_threshold = null
   * - content_panel.s_cvi_ave_threshold absent
   * - structural_screening.network_method = "" (Null_Value)
   * - structural_screening.random_seed = 0 (set value)
   * - interview.checklist_items = [] (set value)
   */
  function fixtureDir(): string {
    const data = committedProcedure();
    const panel = section(data, "content_panel");
    panel.i_cvi_threshold = 0.8; // TEST ONLY
    panel.kappa_star_threshold = null; // TEST ONLY
    delete panel.s_cvi_ave_threshold; // TEST ONLY
    const structural = section(data, "structural_screening");
    structural.network_method = ""; // TEST ONLY
    structural.random_seed = 0; // TEST ONLY
    section(data, "interview").checklist_items = []; // TEST ONLY
    return temp.writeConfigDir({ procedure: data });
  }

  describe("unset keys", () => {
    it.each([
      ["null", "content_panel.kappa_star_threshold"],
      ["absent", "content_panel.s_cvi_ave_threshold"],
      ['""', "structural_screening.network_method"],
    ] as const)("get on a %s value throws ConfigError 'unset' naming the key", (_kind, key) => {
      const configDir = fixtureDir();
      const err = catchConfigError(() => get("procedure", key, { configDir }));
      expect(err.reason).toBe("unset");
      expect(err.key).toBe(key);
      expect(err.message).toContain(`'${key}'`);
      expect(err.message).toContain("Owner decision required");
      expect(err.file).toContain("psychometric-procedure.yaml");
    });

    it("getByPath reports the same unset error", () => {
      const configDir = fixtureDir();
      const err = catchConfigError(() =>
        getByPath("procedure", "content_panel.kappa_star_threshold", { configDir }),
      );
      expect(err.reason).toBe("unset");
      expect(err.key).toBe("content_panel.kappa_star_threshold");
    });
  });

  describe("unknown keys", () => {
    it.each([
      "content_panel.no_such_threshold", // missing leaf
      "no_such_section.value", // missing section
      "content_panel", // stops at a section
      "content_panel.i_cvi_threshold.extra", // continues past a leaf
    ])("getByPath('%s') throws ConfigError 'unknown_key' naming the key", (key) => {
      const configDir = fixtureDir();
      const err = catchConfigError(() => getByPath("procedure", key, { configDir }));
      expect(err.reason).toBe("unknown_key");
      expect(err.key).toBe(key);
      expect(err.message).toContain(`'${key}'`);
    });

    it("typed get rejects an unknown key at compile time and at run time", () => {
      const configDir = fixtureDir();
      const err = catchConfigError(() =>
        // @ts-expect-error -- not a key path of the procedure schema
        get("procedure", "content_panel.no_such_threshold", { configDir }),
      );
      expect(err.reason).toBe("unknown_key");
      expect(err.key).toBe("content_panel.no_such_threshold");
    });
  });

  describe("set keys", () => {
    it("returns a set threshold as a number", () => {
      const configDir = fixtureDir();
      const value: number = get("procedure", "content_panel.i_cvi_threshold", { configDir });
      expect(value).toBe(0.8);
    });

    it("returns 0 as a set value", () => {
      const configDir = fixtureDir();
      expect(get("procedure", "structural_screening.random_seed", { configDir })).toBe(0);
    });

    it("returns [] as a set value for a list", () => {
      const configDir = fixtureDir();
      const value: string[] = get("procedure", "interview.checklist_items", { configDir });
      expect(value).toEqual([]);
    });
  });

  describe("isSet", () => {
    it.each([
      ["null", "content_panel.kappa_star_threshold"],
      ["absent", "content_panel.s_cvi_ave_threshold"],
      ['""', "structural_screening.network_method"],
      ["unknown leaf", "content_panel.no_such_threshold"],
      ["section path", "content_panel"],
      ["past a leaf", "content_panel.i_cvi_threshold.extra"],
    ])("returns false for %s (%s)", (_kind, key) => {
      const configDir = fixtureDir();
      expect(isSet("procedure", key, { configDir })).toBe(false);
    });

    it.each([
      "content_panel.i_cvi_threshold",
      "structural_screening.random_seed",
      "interview.checklist_items",
    ])("returns true for set key %s", (key) => {
      const configDir = fixtureDir();
      expect(isSet("procedure", key, { configDir })).toBe(true);
    });

    it("throws file_missing when the file does not exist", () => {
      const configDir = temp.makeTempDir();
      const err = catchConfigError(() =>
        isSet("procedure", "content_panel.i_cvi_threshold", { configDir }),
      );
      expect(err.reason).toBe("file_missing");
      expect(err.key).toContain("psychometric-procedure.yaml");
    });

    it("throws yaml_syntax when the file is invalid YAML", () => {
      const configDir = temp.writeConfigDir(
        {},
        { procedure: "# TEST ONLY\ncontent_panel: [unclosed\n" },
      );
      const err = catchConfigError(() =>
        isSet("procedure", "content_panel.i_cvi_threshold", { configDir }),
      );
      expect(err.reason).toBe("yaml_syntax");
      expect(err.key).toContain("psychometric-procedure.yaml");
    });
  });
});
