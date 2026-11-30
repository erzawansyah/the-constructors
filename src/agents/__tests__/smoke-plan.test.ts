/**
 * Unit tests for the pure smoke helpers in `../smoke/plan.ts`, the entry file
 * shape and the README exit-code table.
 *
 * Feature: agent-foundation. Validates: Requirements 10.11, 10.13, 10.14,
 * 10.15, 10.16, 10.21, 10.25.
 *
 * No network call, no model, no config file. Fixture values are TEST ONLY.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  EXIT_CODES,
  formatPairReport,
  pairOutcome,
  redactSecrets,
  selectExitCode,
  type DecisionOutcome,
  type PairOutcome,
  type StructuredOutcome,
} from "../smoke/plan";

const AGENTS_DIR = resolve(process.cwd(), "src", "agents");

describe("selectExitCode (10.13, 10.14, 10.15)", () => {
  it("returns nothingConfigured when no pair was called (10.14)", () => {
    expect(selectExitCode([])).toBe(EXIT_CODES.nothingConfigured);
    expect(EXIT_CODES.nothingConfigured).toBe(3);
  });

  it("returns allPassed when every called pair succeeded (10.13)", () => {
    expect(selectExitCode(["succeeded"])).toBe(EXIT_CODES.allPassed);
    expect(selectExitCode(["succeeded", "succeeded"])).toBe(0);
  });

  it("returns pairFailed when any called pair failed (10.15)", () => {
    expect(selectExitCode(["failed"])).toBe(EXIT_CODES.pairFailed);
    expect(selectExitCode(["succeeded", "failed", "succeeded"])).toBe(1);
  });

  it("never returns setupError or envFileMissing", () => {
    const samples: PairOutcome[][] = [
      [],
      ["succeeded"],
      ["failed"],
      ["succeeded", "failed"],
    ];
    for (const sample of samples) {
      const code: number = selectExitCode(sample);
      expect(code).not.toBe(EXIT_CODES.setupError);
      expect(code).not.toBe(EXIT_CODES.envFileMissing);
    }
  });
});

describe("pairOutcome (10.21)", () => {
  const cases: ReadonlyArray<
    readonly [DecisionOutcome, StructuredOutcome, PairOutcome]
  > = [
    ["honored", "ok", "succeeded"],
    ["fallback", "ok", "succeeded"],
    ["failed", "ok", "failed"],
    ["honored", "failed", "failed"],
    ["fallback", "failed", "failed"],
    ["failed", "failed", "failed"],
  ];

  it.each(cases)("%s + %s -> %s", (decision, structured, expected) => {
    expect(pairOutcome(decision, structured)).toBe(expected);
  });
});

describe("redactSecrets (10.11)", () => {
  it("replaces every occurrence with *** and prefers the longest secret", () => {
    const text = "a test-only-key-long b test-only-key c test-only-key-long";
    const out = redactSecrets(text, ["test-only-key", "test-only-key-long"]);
    expect(out).toBe("a *** b *** c ***");
  });

  it("ignores empty secrets", () => {
    expect(redactSecrets("plain text", [""])).toBe("plain text");
  });
});

describe("formatPairReport (10.9)", () => {
  it("prints target, vendor, model, covers, outcomes and error texts", () => {
    const text = formatPairReport({
      targetLabel: "test-only-target",
      vendor: "test-only-vendor",
      model: "test-only-model",
      covers: ["test-only-covered"],
      decision: {
        outcome: "failed",
        answer: null,
        latencyMs: 5,
        error: "test-only decision error",
      },
      structured: { outcome: "ok", latencyMs: null, error: null },
    });
    expect(text).toContain("Target: test-only-target");
    expect(text).toContain("vendor: test-only-vendor");
    expect(text).toContain("model: test-only-model");
    expect(text).toContain("covers: test-only-covered");
    expect(text).toContain("decision: failed, answer: none, latency: 5 ms");
    expect(text).toContain("decision error: test-only decision error");
    expect(text).toContain("structured output: ok, latency: n/a");
    expect(text).not.toContain("structured output error");
    expect(text).toContain("pair: failed");
  });
});

describe("entry file (10.17, 10.25)", () => {
  const source = readFileSync(
    resolve(AGENTS_DIR, "smoke", "live-smoke.ts"),
    "utf8",
  );

  it("loads main only through a dynamic import and maps a load failure to setupError", () => {
    expect(source).toContain('import("./main")');
    expect(source).not.toMatch(/^import\s[^(\n][^\n]*from\s+["']\.\/main["']/m);
    expect(source).toContain("EXIT_CODES.setupError");
    expect(source).toContain("process.exitCode");
  });

  it("has no top-level await", () => {
    expect(source).not.toMatch(/^\s*await\s/m);
  });
});

describe("README exit codes (10.16)", () => {
  const readme = readFileSync(resolve(AGENTS_DIR, "README.md"), "utf8");

  it.each(Object.entries(EXIT_CODES))(
    "lists %s with its number",
    (name, code) => {
      const row = readme
        .split("\n")
        .find(
          (line) =>
            line.includes(`\`${name}\``) && line.trimStart().startsWith("|"),
        );
      expect(row, `README row for ${name}`).toBeDefined();
      expect(row).toMatch(new RegExp(`^\\|\\s*${code}\\s*\\|`));
    },
  );
});
