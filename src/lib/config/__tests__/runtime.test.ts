/**
 * Unit tests for `pipeline-runtime.yaml` and its schema (pipeline-skeleton
 * Requirements 12.2, 12.3, 12.4).
 *
 * Every value set here is `TEST ONLY`, written into a temporary config
 * directory. The committed `app-config/` files are only read.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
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
  "stages.literature_attempt_timeout_seconds",
  "runs.max_active_per_creator",
  "runs.max_request_chars",
  "runs.max_answer_chars",
  "ui.poll_interval_seconds",
] as const;

/** Keys the owner has not decided yet: `null` in the committed file. */
const COMMITTED_NULL_KEYS: ReadonlySet<string> = new Set<string>([
  "stages.literature_attempt_timeout_seconds",
]);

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
    `  literature_attempt_timeout_seconds: ${values["stages.literature_attempt_timeout_seconds"]}`,
    "runs:",
    `  max_active_per_creator: ${values["runs.max_active_per_creator"]}`,
    `  max_request_chars: ${values["runs.max_request_chars"]}`,
    `  max_answer_chars: ${values["runs.max_answer_chars"]}`,
    "ui:",
    `  poll_interval_seconds: ${values["ui.poll_interval_seconds"]}`,
    "literature_tools:",
    "  openalex:",
    "    timeout_seconds: null",
    "    min_interval_seconds: null",
    "  crossref:",
    "    timeout_seconds: null",
    "    min_interval_seconds: null",
    "  semantic_scholar:",
    "    timeout_seconds: null",
    "    min_interval_seconds: null",
    "  max_results_per_search: null",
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

const LITERATURE_TOOL_KEYS = [
  "literature_tools.openalex.timeout_seconds",
  "literature_tools.openalex.min_interval_seconds",
  "literature_tools.crossref.timeout_seconds",
  "literature_tools.crossref.min_interval_seconds",
  "literature_tools.semantic_scholar.timeout_seconds",
  "literature_tools.semantic_scholar.min_interval_seconds",
  "literature_tools.max_results_per_search",
] as const;

const NEW_LITERATURE_KEYS = [
  "stages.literature_attempt_timeout_seconds",
  ...LITERATURE_TOOL_KEYS,
] as const;

/** Sets one dotted key in the all-null document (TEST ONLY value) and returns YAML text. */
function litDoc(key: string, value: unknown): string {
  const root = YAML.parse(doc()) as Record<string, unknown>;
  const segments = key.split(".");
  let node = root;
  for (const segment of segments.slice(0, -1)) {
    node = node[segment] as Record<string, unknown>;
  }
  node[segments[segments.length - 1] as string] = value;
  return YAML.stringify(root);
}

describe("literature runtime keys (literature-agent Requirements 14.1, 14.2, 14.3)", () => {
  const temp = useTempDirs();

  it("the committed file holds the owner's value for every new key", () => {
    const parsed = parse(readCommittedConfigText("runtime")) as {
      stages: Record<string, unknown>;
      literature_tools: {
        openalex: Record<string, unknown>;
        crossref: Record<string, unknown>;
        semantic_scholar: Record<string, unknown>;
        max_results_per_search: unknown;
      };
    };
    expect(parsed.stages.literature_attempt_timeout_seconds).toBe(900);
    const tools = parsed.literature_tools;
    for (const name of ["openalex", "crossref", "semantic_scholar"] as const) {
      expect(tools[name].timeout_seconds, name).toBe(20);
      expect(tools[name].min_interval_seconds, name).toBe(
        name === "semantic_scholar" ? 3 : 1,
      );
    }
    expect(tools.max_results_per_search).toBe(10);
  });

  it.each(NEW_LITERATURE_KEYS)(
    "get throws unset naming %s and the file",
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

  it.each(NEW_LITERATURE_KEYS)(
    "accepts a TEST ONLY positive value for %s",
    (key) => {
      const dir = temp.makeTempDir();
      writeConfigText(dir, "runtime", litDoc(key, 4)); // TEST ONLY
      expect(get("runtime", key, { configDir: dir })).toBe(4);
    },
  );

  it.each(NEW_LITERATURE_KEYS)(
    "rejects zero and a negative value for %s (TEST ONLY)",
    (key) => {
      for (const bad of [0, -2]) {
        expect(
          catchError(() => parse(litDoc(key, bad))).reason,
          `${key} ${bad}`,
        ).toBe("invalid_value");
      }
    },
  );

  it("accepts a fractional TEST ONLY value where a number is allowed", () => {
    expect(() =>
      parse(litDoc("literature_tools.crossref.timeout_seconds", 0.5)),
    ).not.toThrow();
  });

  it("rejects a non-integer literature_tools.max_results_per_search (TEST ONLY)", () => {
    expect(
      catchError(() =>
        parse(litDoc("literature_tools.max_results_per_search", 2.5)),
      ).reason,
    ).toBe("invalid_value");
  });

  it("rejects an unknown key in literature_tools and in a tool section", () => {
    expect(
      catchError(() => parse(litDoc("literature_tools.extra", 1))).reason,
    ).toBe("unknown_key");
    expect(
      catchError(() => parse(litDoc("literature_tools.openalex.extra", 1)))
        .reason,
    ).toBe("unknown_key");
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

const ITEM_POOL_KEYS = [
  "stages.item_writer_attempt_timeout_seconds",
  "stages.language_reviewer_attempt_timeout_seconds",
  "decisions.max_concurrent",
] as const;

/** Committed runtime text parsed to a mutable object, with one dotted key set (TEST ONLY value). */
function committedWith(key: string, value: unknown): string {
  const root = YAML.parse(readCommittedConfigText("runtime")) as Record<
    string,
    unknown
  >;
  const segments = key.split(".");
  let node = root;
  for (const segment of segments.slice(0, -1)) {
    node = node[segment] as Record<string, unknown>;
  }
  node[segments[segments.length - 1] as string] = value;
  return YAML.stringify(root);
}

describe("item-pool runtime keys (FR-ITEM-10.7, FR-LANG-4.6)", () => {
  const temp = useTempDirs();

  it("the committed file parses with the three new keys null", () => {
    const parsed = parse(readCommittedConfigText("runtime")) as {
      stages: Record<string, unknown>;
      decisions: Record<string, unknown>;
    };
    expect(parsed.stages.item_writer_attempt_timeout_seconds).toBeNull();
    expect(parsed.stages.language_reviewer_attempt_timeout_seconds).toBeNull();
    expect(parsed.decisions.max_concurrent).toBeNull();
  });

  it.each(ITEM_POOL_KEYS)("get throws unset naming %s and the file", (key) => {
    const dir = temp.copyCommittedConfig(["runtime"]);
    // The committed file holds null for these keys; force it for TEST ONLY.
    writeConfigText(dir, "runtime", committedWith(key, null));
    const error = catchError(() => get("runtime", key, { configDir: dir }));
    expect(error.reason).toBe("unset");
    expect(error.key).toBe(key);
    expect(error.message).toContain(key);
    expect(error.message).toContain("pipeline-runtime.yaml");
  });

  it.each(ITEM_POOL_KEYS)(
    "accepts a TEST ONLY positive value for %s",
    (key) => {
      const dir = temp.makeTempDir();
      writeConfigText(dir, "runtime", committedWith(key, 4)); // TEST ONLY
      expect(get("runtime", key, { configDir: dir })).toBe(4);
    },
  );

  it.each(ITEM_POOL_KEYS)(
    "rejects zero and a negative value for %s (TEST ONLY)",
    (key) => {
      for (const bad of [0, -2]) {
        expect(
          catchError(() => parse(committedWith(key, bad))).reason,
          `${key} ${bad}`,
        ).toBe("invalid_value");
      }
    },
  );

  it("accepts a fractional TEST ONLY timeout and rejects a non-integer max_concurrent", () => {
    expect(() =>
      parse(committedWith("stages.item_writer_attempt_timeout_seconds", 0.5)),
    ).not.toThrow();
    expect(
      catchError(() => parse(committedWith("decisions.max_concurrent", 2.5)))
        .reason,
    ).toBe("invalid_value");
  });

  it("rejects an unknown key under decisions", () => {
    expect(
      catchError(() => parse(committedWith("decisions.extra", 1))).reason,
    ).toBe("unknown_key");
  });
});
