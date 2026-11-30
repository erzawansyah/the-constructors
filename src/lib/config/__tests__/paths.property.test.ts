// Feature: config-structure
/**
 * Property test for config directory resolution (design "Correctness
 * Properties", Property 14) plus one example test for the default arguments.
 *
 * `resolveConfigDir` is pure given its arguments, so options, env and cwd are
 * generated in memory. No test reads or writes the committed `app-config/`.
 *
 * Generated paths are platform-correct: absolute values are built from
 * `os.tmpdir()` or the root of `process.cwd()` (a drive root on Windows, `/`
 * on Linux) with `path.resolve`, relative values with `path.join`. Segments
 * are lowercase names, so they never equal "..", "." or a drive letter.
 *
 * Verified against the installed packages (fast-check 4.11.0, vitest 5.1.2):
 * fc.stringMatching, fc.constantFrom, fc.oneof, fc.record, fc.dictionary,
 * fc.array, fc.option; vi.stubEnv, vi.unstubAllEnvs.
 *
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import os from "node:os";
import path from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveConfigDir, type LoadOptions } from "../paths";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200;

/** One path segment, never special to path.resolve (TEST ONLY). */
const arbSegment: fc.Arbitrary<string> = fc.stringMatching(
  /^[a-z][a-z0-9_-]{0,7}$/,
);
const arbSegments = (min: number): fc.Arbitrary<string[]> =>
  fc.array(arbSegment, { minLength: min, maxLength: 4 });

/** Absolute path under the temp dir or the file-system root (TEST ONLY). */
const arbAbsolute: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(os.tmpdir(), path.parse(process.cwd()).root),
    arbSegments(0),
  )
  .map(([base, segs]) => path.resolve(base, ...segs));

/** Relative path of one or more segments (TEST ONLY). */
const arbRelative: fc.Arbitrary<string> = arbSegments(1).map((segs) =>
  path.join(...segs),
);

type DirValue =
  | { kind: "absolute"; value: string }
  | { kind: "relative"; value: string };

const arbDirValue: fc.Arbitrary<DirValue> = fc.oneof(
  arbAbsolute.map((value) => ({ kind: "absolute" as const, value })),
  arbRelative.map((value) => ({ kind: "relative" as const, value })),
);

/** Options in every shape the task lists (TEST ONLY). */
type OptionsCase =
  | { shape: "undefined" }
  | { shape: "empty-object" }
  | { shape: "configDir-undefined" }
  | { shape: "configDir-empty" }
  | { shape: "configDir"; dir: DirValue };

const arbOptionsCase: fc.Arbitrary<OptionsCase> = fc.oneof(
  fc.constant({ shape: "undefined" as const }),
  fc.constant({ shape: "empty-object" as const }),
  fc.constant({ shape: "configDir-undefined" as const }),
  fc.constant({ shape: "configDir-empty" as const }),
  arbDirValue.map((dir) => ({ shape: "configDir" as const, dir })),
);

function toOptions(c: OptionsCase): LoadOptions | undefined {
  switch (c.shape) {
    case "undefined":
      return undefined;
    case "empty-object":
      return {};
    case "configDir-undefined":
      return { configDir: undefined };
    case "configDir-empty":
      return { configDir: "" };
    case "configDir":
      return { configDir: c.dir.value };
  }
}

/** APP_CONFIG_DIR: absent, "", relative or absolute (TEST ONLY). */
type EnvCase =
  | { shape: "absent" }
  | { shape: "empty" }
  | { shape: "set"; dir: DirValue };

const arbEnvCase: fc.Arbitrary<EnvCase> = fc.oneof(
  fc.constant({ shape: "absent" as const }),
  fc.constant({ shape: "empty" as const }),
  arbDirValue.map((dir) => ({ shape: "set" as const, dir })),
);

/** Unrelated env keys that must not influence the result (TEST ONLY). */
const arbUnrelatedEnv: fc.Arbitrary<Record<string, string>> = fc.dictionary(
  fc
    .stringMatching(/^[A-Z][A-Z0-9_]{0,15}$/)
    .filter((k) => k !== "APP_CONFIG_DIR"),
  fc.oneof(fc.constant(""), arbAbsolute, arbRelative),
  { maxKeys: 4 },
);

function toEnv(
  c: EnvCase,
  unrelated: Record<string, string>,
): NodeJS.ProcessEnv {
  // Cast: Next.js types declare NODE_ENV as required on ProcessEnv; a
  // generated env legitimately lacks it.
  const env = { ...unrelated } as NodeJS.ProcessEnv;
  if (c.shape === "empty") env.APP_CONFIG_DIR = "";
  if (c.shape === "set") env.APP_CONFIG_DIR = c.dir.value;
  return env;
}

/**
 * Oracle: picks the source by precedence, then resolves it. Absolute values
 * are compared with path.normalize and relative ones with path.join(cwd, ...),
 * so the check does not only repeat path.resolve.
 */
function expectedDir(o: OptionsCase, e: EnvCase, cwd: string): string {
  let chosen: DirValue;
  if (o.shape === "configDir") chosen = o.dir;
  else if (e.shape === "set") chosen = e.dir;
  else chosen = { kind: "relative", value: "app-config" };

  return chosen.kind === "absolute"
    ? path.normalize(chosen.value)
    : path.join(cwd, chosen.value);
}

describe("Property 14: Config directory precedence", () => {
  // Feature: config-structure, Property 14: Config directory precedence
  // **Validates: Requirements 12.1, 12.2, 12.3, 12.4**
  it("explicit dir, then non-empty APP_CONFIG_DIR, then <cwd>/app-config, relative values against cwd", () => {
    fc.assert(
      fc.property(
        arbOptionsCase,
        arbEnvCase,
        arbUnrelatedEnv,
        arbAbsolute,
        (optionsCase, envCase, unrelated, cwd) => {
          const result = resolveConfigDir(
            toOptions(optionsCase),
            toEnv(envCase, unrelated),
            cwd,
          );
          expect(path.isAbsolute(result)).toBe(true);
          expect(result).toBe(expectedDir(optionsCase, envCase, cwd));
          expect(result).toBe(
            path.resolve(
              cwd,
              optionsCase.shape === "configDir"
                ? optionsCase.dir.value
                : envCase.shape === "set"
                  ? envCase.dir.value
                  : "app-config",
            ),
          );
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  });
});

describe("resolveConfigDir defaults", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("with no arguments and APP_CONFIG_DIR unset, resolves to <process.cwd()>/app-config", () => {
    vi.stubEnv("APP_CONFIG_DIR", undefined);
    expect(process.env.APP_CONFIG_DIR).toBeUndefined();
    expect(resolveConfigDir()).toBe(path.resolve(process.cwd(), "app-config"));
  });
});
