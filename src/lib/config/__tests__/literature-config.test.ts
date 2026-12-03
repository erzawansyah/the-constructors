/**
 * Config tests for `literature.max_theory_questions` and
 * `literature.criteria.*` (literature-agent Requirements 14.1, 14.6).
 *
 * The committed procedure file is only read. Values written here are
 * `TEST ONLY`, put into a temporary config directory built from a copy of the
 * committed files with the `literature:` section replaced.
 */
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import { get } from "../get";
import { readCommittedConfigText, useTempDirs, writeConfigText } from "./fixtures";

const CRITERIA_KEYS = ["measures_construct", "business_key_decision"] as const;

function catchError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("expected a ConfigError");
}

/** Committed procedure text with the `literature:` block replaced by `block` lines (TEST ONLY). */
function withLiterature(block: readonly string[]): string {
  const text = readCommittedConfigText("procedure");
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith("literature:"));
  expect(start).toBeGreaterThanOrEqual(0);
  let end = start + 1;
  while (end < lines.length && (lines[end] === "" || /^\s/.test(lines[end] as string))) end++;
  return [...lines.slice(0, start), "literature:", ...block.map((l) => `  ${l}`), ...lines.slice(end)].join(
    "\n",
  );
}

describe("literature.max_theory_questions and literature.criteria", () => {
  const temp = useTempDirs();

  function dirWith(procedureText: string): string {
    const dir = temp.copyCommittedConfig();
    writeConfigText(dir, "procedure", procedureText);
    return dir;
  }

  it("an absent max_theory_questions reads as unset naming the key", () => {
    const dir = dirWith(withLiterature(["max_iterations: 3", "min_citations_per_decision: 2"])); // TEST ONLY
    const error = catchError(() =>
      get("procedure", "literature.max_theory_questions", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
    expect(error.key).toBe("literature.max_theory_questions");
    expect(error.message).toContain("literature.max_theory_questions");
  });

  it.each(CRITERIA_KEYS)("an absent criteria.%s reads as unset naming the key", (id) => {
    const dir = dirWith(withLiterature(["max_iterations: 3"])); // TEST ONLY
    const key = `literature.criteria.${id}`;
    const error = catchError(() => get("procedure", key as never, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
    expect(error.message).toContain(key);
  });

  it("an absent key beside a present criteria key reads as unset", () => {
    const dir = dirWith(
      withLiterature(["criteria:", '  measures_construct: "TEST ONLY criterion"']),
    );
    const error = catchError(() =>
      get("procedure", "literature.criteria.business_key_decision", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
    expect(error.key).toBe("literature.criteria.business_key_decision");
  });

  it("set values load (TEST ONLY values)", () => {
    const dir = dirWith(
      withLiterature([
        "max_theory_questions: 2",
        "criteria:",
        '  measures_construct: "TEST ONLY measures"',
        '  business_key_decision: "TEST ONLY business"',
      ]),
    );
    expect(get("procedure", "literature.max_theory_questions", { configDir: dir })).toBe(2);
    expect(get("procedure", "literature.criteria.measures_construct", { configDir: dir })).toBe(
      "TEST ONLY measures",
    );
    expect(
      get("procedure", "literature.criteria.business_key_decision", { configDir: dir }),
    ).toBe("TEST ONLY business");
  });

  it("rejects zero and a non-integer max_theory_questions (TEST ONLY values)", () => {
    for (const bad of ["0", "1.5"]) {
      const dir = dirWith(withLiterature([`max_theory_questions: ${bad}`]));
      const error = catchError(() =>
        get("procedure", "literature.max_theory_questions", { configDir: dir }),
      );
      expect(error.reason, bad).toBe("invalid_value");
    }
  });

  it("rejects an unknown key under literature.criteria", () => {
    const dir = dirWith(withLiterature(["criteria:", '  not_a_criterion: "TEST ONLY"']));
    const error = catchError(() =>
      get("procedure", "literature.max_theory_questions", { configDir: dir }),
    );
    expect(error.reason).toBe("unknown_key");
  });
});
