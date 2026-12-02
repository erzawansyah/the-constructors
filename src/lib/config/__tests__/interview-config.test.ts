/**
 * Config tests for `interview.completeness_criteria` (interviewer-agent
 * Requirement 4.4).
 *
 * The committed procedure file is only read. Sections and wording written here
 * are `TEST ONLY`, put into a temporary config directory built from a copy of
 * the committed file.
 */
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import { get } from "../get";
import { readCommittedConfigText, useTempDirs, writeConfigText } from "./fixtures";

const IDS = [
  "construct_definition",
  "target_population",
  "intended_dimensions",
  "time_frame",
  "context_of_use",
] as const;

function catchError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("expected a ConfigError");
}

/** Committed procedure text without any completeness_criteria section. */
function baseText(): string {
  const text = readCommittedConfigText("procedure");
  const start = text.indexOf("  completeness_criteria:");
  if (start === -1) return text;
  // Section is the last block of `interview:`; cut up to the next top-level key.
  const rest = text.slice(start);
  const next = rest.search(/\n(?=\S)/);
  return text.slice(0, start) + (next === -1 ? "" : rest.slice(next + 1));
}

/** Inserts a `completeness_criteria` block (TEST ONLY lines) under `interview:`. */
function withCriteria(lines: readonly string[]): string {
  const text = baseText();
  expect(text).toContain("\ninterview:\n");
  return text.replace(
    "\ninterview:\n",
    `\ninterview:\n  completeness_criteria:\n${lines.map((l) => `    ${l}`).join("\n")}\n`,
  );
}

describe("interview.completeness_criteria", () => {
  const temp = useTempDirs();

  function dirWith(procedureText: string): string {
    const dir = temp.copyCommittedConfig();
    writeConfigText(dir, "procedure", procedureText);
    return dir;
  }

  it.each(IDS)("an absent section reads as unset naming %s", (id) => {
    const dir = dirWith(baseText());
    const key = `interview.completeness_criteria.${id}`;
    const error = catchError(() => get("procedure", key as never, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
    expect(error.message).toContain(key);
  });

  it("an absent key reads as unset while a present key loads (TEST ONLY wording)", () => {
    const dir = dirWith(withCriteria(['construct_definition: "TEST ONLY criterion"']));
    expect(
      get("procedure", "interview.completeness_criteria.construct_definition", {
        configDir: dir,
      }),
    ).toBe("TEST ONLY criterion");
    const error = catchError(() =>
      get("procedure", "interview.completeness_criteria.time_frame", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
    expect(error.key).toBe("interview.completeness_criteria.time_frame");
  });

  it("a TEST ONLY section with every id loads", () => {
    const dir = dirWith(withCriteria(IDS.map((id) => `${id}: "TEST ONLY ${id}"`)));
    for (const id of IDS) {
      expect(
        get("procedure", `interview.completeness_criteria.${id}` as never, {
          configDir: dir,
        }),
      ).toBe(`TEST ONLY ${id}`);
    }
  });

  it("an explicit null reads as unset", () => {
    const dir = dirWith(withCriteria(["context_of_use: null"]));
    const error = catchError(() =>
      get("procedure", "interview.completeness_criteria.context_of_use", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
  });

  it("rejects an unknown id", () => {
    const dir = dirWith(withCriteria(['not_an_item: "TEST ONLY"']));
    const error = catchError(() =>
      get("procedure", "interview.checklist_items", { configDir: dir }),
    );
    expect(error.reason).toBe("unknown_key");
  });
});
