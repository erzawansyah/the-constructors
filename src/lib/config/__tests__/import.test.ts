/**
 * Import side-effect test for the public config API (design "Testing
 * Strategy", `import.test.ts`; Requirements 9.1, 9.5, 14.9).
 *
 * `node:fs` and `yaml` are replaced with modules whose every function is a
 * spy. Importing `@/lib/config` must call none of them, and every runtime
 * export must be a function, a class or a frozen constant.
 *
 * The mocks apply to this whole file, so this file holds only the import
 * checks; tests that need the real modules live elsewhere.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

/** Spies created by the mock factories, collected so the test can check them all. */
const spies = vi.hoisted(() => ({
  fs: new Map<string, Mock>(),
  yaml: new Map<string, Mock>(),
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const mocked: Record<string, unknown> = {};
  // Mirror every function export of the real module (readFileSync, readFile,
  // existsSync, statSync, readdirSync, openSync, ...) as a spy.
  for (const [name, value] of Object.entries(actual)) {
    if (typeof value === "function" && name !== "default") {
      const spy = vi.fn();
      spies.fs.set(name, spy);
      mocked[name] = spy;
    }
  }
  // fs.promises.* are spies too, so an async read would also be caught.
  const promises: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(actual.promises)) {
    if (typeof value === "function") {
      const spy = vi.fn();
      spies.fs.set(`promises.${name}`, spy);
      promises[name] = spy;
    }
  }
  mocked.promises = promises;
  // loader.ts and hash.ts use `import fs from "node:fs"`, so the default
  // export must carry the same spies as the named exports.
  return { ...mocked, default: { ...mocked } };
});

vi.mock("yaml", () => {
  const names = [
    "parse",
    "parseDocument",
    "parseAllDocuments",
    "stringify",
  ] as const;
  const mocked: Record<string, unknown> = {};
  for (const name of names) {
    const spy = vi.fn();
    spies.yaml.set(name, spy);
    mocked[name] = spy;
  }
  return { ...mocked, default: { ...mocked } };
});

/** True for arrays and objects whose prototype is Object.prototype or null. */
function isPlainData(value: unknown): value is object {
  if (Array.isArray(value)) return true;
  if (value === null || typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Returns the dotted paths of plain arrays/objects under `value` (including
 * `value` itself) that are not frozen. Non-plain objects such as zod schema
 * instances are not descended into.
 */
function unfrozenPlainPaths(value: unknown, at: string): string[] {
  if (!isPlainData(value)) return [];
  const found = Object.isFrozen(value) ? [] : [at];
  for (const [key, child] of Object.entries(value)) {
    found.push(...unfrozenPlainPaths(child, `${at}.${key}`));
  }
  return found;
}

async function importFresh(): Promise<Record<string, unknown>> {
  vi.resetModules();
  return (await import("@/lib/config")) as Record<string, unknown>;
}

describe("importing @/lib/config", () => {
  beforeEach(() => {
    for (const spy of [...spies.fs.values(), ...spies.yaml.values()]) {
      spy.mockClear();
    }
  });

  it("mocks the modules the loader uses", async () => {
    // Guards against a vacuous pass. The mock factories run lazily, so the
    // modules are imported here (as the loader imports them) before checking.
    const fsModule = await import("node:fs");
    const yamlModule = await import("yaml");
    for (const name of [
      "readFileSync",
      "readFile",
      "existsSync",
      "statSync",
      "readdirSync",
      "openSync",
    ] as const) {
      expect(spies.fs.has(name), `node:fs ${name} spy`).toBe(true);
      // loader.ts and hash.ts call fs.<name> on the default export.
      expect(vi.isMockFunction(fsModule.default[name])).toBe(true);
    }
    expect(vi.isMockFunction(yamlModule.parseDocument)).toBe(true);
    expect(vi.isMockFunction(yamlModule.default.parseDocument)).toBe(true);
  });

  it("makes no file-system or yaml calls (Requirements 9.1, 14.9)", async () => {
    await importFresh();

    const calledFs = [...spies.fs].filter(([, s]) => s.mock.calls.length > 0);
    const calledYaml = [...spies.yaml].filter(
      ([, s]) => s.mock.calls.length > 0,
    );
    expect(calledFs.map(([name]) => name)).toEqual([]);
    expect(calledYaml.map(([name]) => name)).toEqual([]);
  });

  it("exports only functions, classes and frozen constants (Requirement 9.5)", async () => {
    const api = await importFresh();
    const names = Object.keys(api);
    expect(names.length).toBeGreaterThan(0);

    for (const name of names) {
      const value = api[name];
      // Classes have typeof "function", so this covers both.
      if (typeof value === "function") continue;
      expect(Object.isFrozen(value), `${name} is not frozen`).toBe(true);
      expect(
        unfrozenPlainPaths(value, name),
        `${name} has unfrozen data`,
      ).toEqual([]);
    }
  });

  it("freezes the array constants and their elements", async () => {
    const api = await importFresh();
    for (const name of ["EGA_CONTRACT_FIELDS", "PROMPT_STAGES"]) {
      const value = api[name];
      expect(Array.isArray(value), `${name} is an array`).toBe(true);
      expect(Object.isFrozen(value)).toBe(true);
    }
  });

  it("freezes CONFIG_FILES and each entry, but not the zod schemas", async () => {
    const api = await importFresh();
    const files = api.CONFIG_FILES as Record<string, Record<string, unknown>>;
    expect(Object.isFrozen(files)).toBe(true);
    expect(Object.keys(files).sort()).toEqual([
      "copy",
      "model",
      "procedure",
      "runtime",
    ]);
    for (const [id, entry] of Object.entries(files)) {
      expect(Object.isFrozen(entry), `CONFIG_FILES.${id} is frozen`).toBe(true);
      expect(typeof entry.fileName).toBe("string");
      // `schema` is a zod schema instance: zod keeps internal mutable state on
      // it, so freezing it would break zod. It is skipped on purpose; the
      // entry is frozen, so the schema reference itself cannot be replaced.
      expect(isPlainData(entry.schema)).toBe(false);
    }
  });
});
