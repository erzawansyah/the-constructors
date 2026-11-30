import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface PackageJson {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const pkg = JSON.parse(
  readFileSync(resolve(process.cwd(), "package.json"), "utf8"),
) as PackageJson;
const dependencies = pkg.dependencies ?? {};
const devDependencies = pkg.devDependencies ?? {};

/** A pin is exact when it starts with a digit and has no range operator or wildcard. */
const EXACT_VERSION =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

describe("package pins (agent-foundation Requirement 1)", () => {
  it("pins @strands-agents/sdk to exactly 1.26.0 in dependencies (1.1)", () => {
    expect(dependencies["@strands-agents/sdk"]).toBe("1.26.0");
  });

  it("pins @anthropic-ai/sdk to exactly 0.137.0 in dependencies (1.2)", () => {
    expect(dependencies["@anthropic-ai/sdk"]).toBe("0.137.0");
  });

  it.each(["openai", "@google/genai"])(
    "lists %s in dependencies with no range prefix (1.3)",
    (name) => {
      expect(dependencies[name]).toBeDefined();
      expect(dependencies[name]).toMatch(EXACT_VERSION);
    },
  );

  it("lists tsx in devDependencies with no range prefix (1.9)", () => {
    expect(devDependencies["tsx"]).toBeDefined();
    expect(devDependencies["tsx"]).toMatch(EXACT_VERSION);
  });

  it("does not list vite as a direct dependency or devDependency (1.8)", () => {
    expect(Object.keys(dependencies)).not.toContain("vite");
    expect(Object.keys(devDependencies)).not.toContain("vite");
  });
});

/** All files under `dir`, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

describe("smoke script wiring (agent-foundation Requirement 10)", () => {
  it("runs the entry file with tsx (10.17)", () => {
    expect(pkg.scripts?.["smoke:models"]).toBe(
      "tsx src/agents/smoke/live-smoke.ts",
    );
  });

  it("uses runnerImport nowhere under src/ (10.18)", () => {
    const offenders = filesUnder(resolve(process.cwd(), "src")).filter(
      (file) =>
        !file.endsWith("package-pins.test.ts") &&
        readFileSync(file, "utf8").includes("runnerImport"),
    );
    expect(offenders).toEqual([]);
  });

  it("has no .mjs file under src/agents/smoke/ (10.18)", () => {
    const mjs = filesUnder(
      resolve(process.cwd(), "src", "agents", "smoke"),
    ).filter((file) => file.endsWith(".mjs"));
    expect(mjs).toEqual([]);
  });
});
