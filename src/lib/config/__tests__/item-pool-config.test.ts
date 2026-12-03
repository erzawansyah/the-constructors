/**
 * Tests of the item-pool procedure keys (item-pool FR-ITEM-14.1, FR-LANG-7.3):
 * `item_generation.pool_rounding`, `item_generation.response_format`,
 * `language_review.active_flags` and `language_review.uncertain_defect_rule`.
 *
 * Every value set here is TEST ONLY, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { get } from "../get";
import { parseConfigText } from "../parse";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigText,
} from "./fixtures";

const PROCEDURE_PATH = path.resolve(
  process.cwd(),
  "app-config",
  "psychometric-procedure.yaml",
);

type Mapping = Record<string, Record<string, unknown>>;

/** Committed procedure as an object with the four keys removed, then `set` applied (TEST ONLY). */
function procedureText(set: (doc: Mapping) => void = () => {}): string {
  const doc = YAML.parse(readCommittedConfigText("procedure")) as Mapping;
  delete doc.item_generation!.pool_rounding;
  delete doc.item_generation!.response_format;
  delete doc.language_review!.active_flags;
  delete doc.language_review!.uncertain_defect_rule;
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

const KEYS = [
  "item_generation.pool_rounding",
  "item_generation.response_format.min_option",
  "item_generation.response_format.max_option",
  "item_generation.response_format.options",
  "language_review.active_flags",
  "language_review.uncertain_defect_rule",
] as const;

describe("item-pool procedure keys", () => {
  const temp = useTempDirs();

  it.each(KEYS)("an absent %s reads as unset, naming the key", (key) => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "procedure", procedureText());
    const error = catchError(() => get("procedure", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
    expect(error.message).toContain(key);
  });

  it("loads set values (TEST ONLY)", () => {
    const dir = temp.makeTempDir();
    writeConfigText(
      dir,
      "procedure",
      procedureText((doc) => {
        doc.item_generation!.pool_rounding = "ceil";
        doc.item_generation!.response_format = {
          min_option: 1,
          max_option: 2,
          options: [
            { value: 1, label: "TEST ONLY low" },
            { value: 2, label: "TEST ONLY high" },
          ],
        };
        doc.language_review!.active_flags = ["double_barreled", "jargon"];
        doc.language_review!.uncertain_defect_rule = "keep_flagged";
      }),
    );
    const opts = { configDir: dir };
    expect(get("procedure", "item_generation.pool_rounding", opts)).toBe(
      "ceil",
    );
    expect(get("procedure", "language_review.active_flags", opts)).toEqual([
      "double_barreled",
      "jargon",
    ]);
    expect(
      get("procedure", "language_review.uncertain_defect_rule", opts),
    ).toBe("keep_flagged");
    expect(
      get("procedure", "item_generation.response_format.options", opts),
    ).toEqual([
      { value: 1, label: "TEST ONLY low" },
      { value: 2, label: "TEST ONLY high" },
    ]);
    expect(
      get("procedure", "item_generation.response_format.min_option", opts),
    ).toBe(1);
  });

  it("rejects a pool_rounding of trunc (TEST ONLY)", () => {
    const text = procedureText((doc) => {
      doc.item_generation!.pool_rounding = "trunc";
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_value");
    expect(error.message).toContain("item_generation.pool_rounding");
  });

  it("rejects an empty active_flags list (TEST ONLY)", () => {
    const text = procedureText((doc) => {
      doc.language_review!.active_flags = [];
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_value");
    expect(error.message).toContain("language_review.active_flags");
  });

  it("rejects a response_format options item without label (TEST ONLY)", () => {
    const text = procedureText((doc) => {
      doc.item_generation!.response_format = {
        min_option: 1,
        max_option: 2,
        options: [{ value: 1 }],
      };
    });
    const error = catchError(() =>
      parseConfigText("procedure", text, PROCEDURE_PATH),
    );
    expect(error.reason).toBe("invalid_type");
    expect(error.message).toContain("item_generation.response_format");
  });
});
