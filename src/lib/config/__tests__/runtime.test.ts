/**
 * Unit tests for `pipeline-runtime.yaml` and its schema (pipeline-skeleton
 * Requirements 12.2, 12.3, 12.4).
 *
 * Every value set here is `TEST ONLY`, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../errors";
import { CONFIG_FILES } from "../files";
import { get } from "../get";
import { getConfigHash, getConfigHashes } from "../hash";
import { parseConfigText } from "../parse";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigText,
} from "./fixtures";

const RUNTIME_PATH = path.resolve(
  process.cwd(),
  "app-config",
  "pipeline-runtime.yaml",
);

const ALL_KEYS = [
  "worker.poll_interval_seconds",
  "worker.heartbeat_interval_seconds",
  "worker.heartbeat_timeout_seconds",
  "worker.shutdown_grace_seconds",
  "stages.max_attempts",
  "stages.attempt_timeout_seconds",
  "runs.max_active_per_creator",
  "runs.max_request_chars",
  "runs.max_answer_chars",
  "ui.poll_interval_seconds",
] as const;

/** Keys the owner has not decided yet: `null` in the committed file. None at present. */
const COMMITTED_NULL_KEYS: ReadonlySet<string> = new Set<string>();

const INTEGER_KEYS: ReadonlySet<string> = new Set([
  "stages.max_attempts",
  "runs.max_active_per_creator",
  "runs.max_request_chars",
  "runs.max_answer_chars",
]);

function parse(text: string) {
  return parseConfigText("runtime", text, RUNTIME_PATH);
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

/** Full runtime document with every key null, except the overrides (TEST ONLY). */
function doc(overrides: Record<string, string> = {}): string {
  const values: Record<string, string> = Object.fromEntries(
    ALL_KEYS.map((k) => [k, "null"]),
  );
  Object.assign(values, overrides);
  return [
    "worker:",
    `  poll_interval_seconds: ${values["worker.poll_interval_seconds"]}`,
    `  heartbeat_interval_seconds: ${values["worker.heartbeat_interval_seconds"]}`,
    `  heartbeat_timeout_seconds: ${values["worker.heartbeat_timeout_seconds"]}`,
    `  shutdown_grace_seconds: ${values["worker.shutdown_grace_seconds"]}`,
    "stages:",
    `  max_attempts: ${values["stages.max_attempts"]}`,
    `  attempt_timeout_seconds: ${values["stages.attempt_timeout_seconds"]}`,
    "runs:",
    `  max_active_per_creator: ${values["runs.max_active_per_creator"]}`,
    `  max_request_chars: ${values["runs.max_request_chars"]}`,
    `  max_answer_chars: ${values["runs.max_answer_chars"]}`,
    "ui:",
    `  poll_interval_seconds: ${values["ui.poll_interval_seconds"]}`,
    "",
  ].join("\n");
}

describe("committed pipeline-runtime.yaml", () => {
  it("parses with every key a positive number of the right kind", () => {
    const parsed = parse(readCommittedConfigText("runtime")) as Record<
      string,
      Record<string, unknown>
    >;
    for (const key of ALL_KEYS) {
      if (COMMITTED_NULL_KEYS.has(key)) continue;
      const [section, name] = key.split(".") as [string, string];
      const value = parsed[section]?.[name];
      expect(typeof value, key).toBe("number");
      expect(value as number, key).toBeGreaterThan(0);
      if (INTEGER_KEYS.has(key)) {
        expect(Number.isInteger(value), key).toBe(true);
      }
    }
  });

  it("parses with runs.max_answer_chars set to the owner's 2000 (interviewer-agent 8.1)", () => {
    const parsed = parse(readCommittedConfigText("runtime")) as {
      runs: { max_answer_chars?: unknown };
    };
    expect(parsed.runs.max_answer_chars).toBe(2000);
  });

  it("is registered under the file name pipeline-runtime.yaml", () => {
    expect(CONFIG_FILES.runtime.fileName).toBe("pipeline-runtime.yaml");
  });
});

describe("runtime schema", () => {
  it("rejects an unknown key at the root and in a section", () => {
    expect(catchError(() => parse(doc() + "extra: 1\n")).reason).toBe(
      "unknown_key",
    );
    expect(
      catchError(() => parse(doc().replace("runs:", "runs:\n  extra: 1")))
        .reason,
    ).toBe("unknown_key");
  });

  it("counts an empty string and an absent key as Null_Value", () => {
    const empty = parse(doc({ "stages.max_attempts": '""' })) as {
      stages: { max_attempts: unknown };
    };
    expect(
      empty.stages.max_attempts == null || empty.stages.max_attempts === "",
    ).toBe(true);

    const absent = parse(doc().replace("  max_attempts: null\n", "")) as {
      stages: { max_attempts?: unknown };
    };
    expect(absent.stages.max_attempts ?? null).toBeNull();
  });

  it("rejects non-positive numbers and non-integers where an integer is required", () => {
    // TEST ONLY values
    for (const bad of ["0", "-1"]) {
      expect(
        catchError(() => parse(doc({ "worker.poll_interval_seconds": bad })))
          .reason,
        `poll ${bad}`,
      ).toBe("invalid_value");
      expect(
        catchError(() => parse(doc({ "stages.max_attempts": bad }))).reason,
        `attempts ${bad}`,
      ).toBe("invalid_value");
    }
    expect(
      catchError(() => parse(doc({ "stages.max_attempts": "1.5" }))).reason,
    ).toBe("invalid_value");
    expect(
      catchError(() => parse(doc({ "runs.max_request_chars": "2.5" }))).reason,
    ).toBe("invalid_value");
  });

  it("accepts positive values (TEST ONLY)", () => {
    expect(() =>
      parse(
        doc({
          "stages.max_attempts": "2",
          "worker.poll_interval_seconds": "0.5",
        }),
      ),
    ).not.toThrow();
  });
});

describe("runs.max_answer_chars (interviewer-agent Requirements 8.1, 8.7)", () => {
  const temp = useTempDirs();

  it("get throws unset naming the key and the file when the key is null (TEST ONLY config directory)", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "runtime", doc({ "runs.max_answer_chars": "null" })); // TEST ONLY
    const error = catchError(() =>
      get("runtime", "runs.max_answer_chars", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
    expect(error.key).toBe("runs.max_answer_chars");
    expect(error.message).toContain("runs.max_answer_chars");
    expect(error.message).toContain("pipeline-runtime.yaml");
  });

  it("accepts a TEST ONLY positive integer", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "runtime", doc({ "runs.max_answer_chars": "7" })); // TEST ONLY
    expect(get("runtime", "runs.max_answer_chars", { configDir: dir })).toBe(7);
  });

  it("rejects zero, a negative number and a non-integer (TEST ONLY values)", () => {
    for (const bad of ["0", "-3", "2.5"]) {
      expect(
        catchError(() => parse(doc({ "runs.max_answer_chars": bad }))).reason,
        `max_answer_chars ${bad}`,
      ).toBe("invalid_value");
    }
  });
});

describe("ui section (run-screen Requirements 6.5, 6.6, 15.3, 15.6)", () => {
  const temp = useTempDirs();

  it("committed file parses with ui.poll_interval_seconds a positive number", () => {
    const parsed = parse(readCommittedConfigText("runtime")) as {
      ui: Record<string, unknown>;
    };
    expect(typeof parsed.ui.poll_interval_seconds).toBe("number");
    expect(parsed.ui.poll_interval_seconds as number).toBeGreaterThan(0);
  });

  it("get throws unset naming the key and the file", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "runtime", doc()); // TEST ONLY all-null runtime file
    const error = catchError(() =>
      get("runtime", "ui.poll_interval_seconds", { configDir: dir }),
    );
    expect(error.reason).toBe("unset");
    expect(error.key).toBe("ui.poll_interval_seconds");
    expect(error.message).toContain("ui.poll_interval_seconds");
    expect(error.message).toContain("pipeline-runtime.yaml");
  });

  it("accepts a TEST ONLY positive value", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "runtime", doc({ "ui.poll_interval_seconds": "2.5" })); // TEST ONLY
    expect(get("runtime", "ui.poll_interval_seconds", { configDir: dir })).toBe(
      2.5,
    );
  });

  it("rejects zero and a negative number (TEST ONLY values)", () => {
    for (const bad of ["0", "-1"]) {
      expect(
        catchError(() => parse(doc({ "ui.poll_interval_seconds": bad })))
          .reason,
        `ui poll ${bad}`,
      ).toBe("invalid_value");
    }
  });

  it("rejects an unknown key under ui", () => {
    const text = doc() + "  extra: 1\n"; // ui is the last section
    expect(catchError(() => parse(text)).reason).toBe("unknown_key");
  });
});

describe("get on the runtime file", () => {
  const temp = useTempDirs();

  it.each(ALL_KEYS)(
    "throws unset for null key %s, naming key and file",
    (key) => {
      const dir = temp.makeTempDir();
      writeConfigText(dir, "runtime", doc()); // TEST ONLY all-null runtime file
      const error = catchError(() => get("runtime", key, { configDir: dir }));
      expect(error.reason).toBe("unset");
      expect(error.key).toBe(key);
      expect(error.message).toContain(key);
      expect(error.message).toContain("pipeline-runtime.yaml");
    },
  );

  it("returns a number once a TEST ONLY value is set", () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "runtime", doc({ "stages.max_attempts": "3" }));
    expect(get("runtime", "stages.max_attempts", { configDir: dir })).toBe(3);
  });
});

describe("getConfigHashes with the runtime file", () => {
  const temp = useTempDirs();

  it("contains runtime and changes only that hash when only that file changes", () => {
    const dir = temp.copyCommittedConfig();
    const before = getConfigHashes({ configDir: dir });
    expect(Object.keys(before).sort()).toEqual([
      "copy",
      "model",
      "procedure",
      "runtime",
    ]);
    expect(before.runtime).toBe(getConfigHash("runtime", { configDir: dir }));

    writeConfigText(
      dir,
      "runtime",
      readCommittedConfigText("runtime") + "# TEST ONLY\n",
    );
    const after = getConfigHashes({ configDir: dir });
    expect(after.runtime).not.toBe(before.runtime);
    expect(after.procedure).toBe(before.procedure);
    expect(after.model).toBe(before.model);
    expect(after.copy).toBe(before.copy);
  });
});
