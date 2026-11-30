/**
 * Scaffold structure tests (design "Testing Strategy", `scaffold.test.ts`;
 * Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 12.5).
 *
 * Read only: every check reads a committed repository file and never writes.
 * Files are located relative to this test file, so the result does not depend
 * on the working directory. CRLF line endings are tolerated.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT: string = fileURLToPath(new URL("../../../../", import.meta.url));

function repoPath(relative: string): string {
  return path.join(REPO_ROOT, relative);
}

function readRepoFile(relative: string): string {
  return fs.readFileSync(repoPath(relative), "utf8");
}

function lines(text: string): string[] {
  return text.split(/\r?\n/);
}

/**
 * Parses JSON with comments and trailing commas (tsconfig style).
 * The installed TypeScript (native compiler) exposes no
 * `parseConfigFileTextToJson`, so comments and trailing commas are removed
 * here while string literals are kept intact.
 */
function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') {
        j += text[j] === "\\" ? 2 : 1;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += ch;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readPackageJson(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readRepoFile("package.json"));
  if (!isRecord(parsed)) throw new Error("package.json is not a JSON object");
  return parsed;
}

function section(pkg: Record<string, unknown>, name: string): Record<string, unknown> {
  const value = pkg[name];
  return isRecord(value) ? value : {};
}

describe("parseJsonc helper", () => {
  it("strips comments and trailing commas but keeps strings", () => {
    const text = '{\r\n  // c\r\n  "a": "x//y", /* b */ "p": ["./src/*",],\r\n}';
    expect(parseJsonc(text)).toEqual({ a: "x//y", p: ["./src/*"] });
  });
});

describe("tsconfig.json (1.2)", () => {
  it("has compilerOptions.strict set to true", () => {
    const tsconfig = parseJsonc(readRepoFile("tsconfig.json"));
    expect(isRecord(tsconfig)).toBe(true);
    const compilerOptions = isRecord(tsconfig) ? tsconfig.compilerOptions : undefined;
    expect(isRecord(compilerOptions)).toBe(true);
    expect(isRecord(compilerOptions) ? compilerOptions.strict : undefined).toBe(true);
  });
});

describe("package.json (1.4, 1.5, 1.6)", () => {
  const pkg = readPackageJson();

  it.each(["next", "react", "react-dom", "zod", "yaml"])(
    "lists %s in dependencies",
    (name) => {
      expect(Object.keys(section(pkg, "dependencies"))).toContain(name);
    },
  );

  it.each(["vitest", "fast-check", "typescript", "@types/node"])(
    "lists %s in devDependencies",
    (name) => {
      expect(Object.keys(section(pkg, "devDependencies"))).toContain(name);
    },
  );

  it('has scripts.test exactly "vitest run"', () => {
    expect(section(pkg, "scripts").test).toBe("vitest run");
  });
});

describe("App Router and vitest files (1.3)", () => {
  it.each(["src/app/layout.tsx", "src/app/page.tsx"])("%s exists", (file) => {
    expect(fs.existsSync(repoPath(file))).toBe(true);
  });

  it("a vitest config file exists (vitest.config.ts or vitest.config.mts)", () => {
    const found = ["vitest.config.ts", "vitest.config.mts"].filter((f) =>
      fs.existsSync(repoPath(f)),
    );
    expect(found.length).toBeGreaterThan(0);
  });
});

describe(".env.example (12.5)", () => {
  const envLines = lines(readRepoFile(".env.example"));

  it.each(["APP_CONFIG_DIR", "R_SERVICE_URL"])("lists %s as a variable", (name) => {
    const pattern = new RegExp(`^${name}=`);
    expect(envLines.some((l) => pattern.test(l))).toBe(true);
  });

  it("holds no secret-looking value", () => {
    const secretValuePatterns: RegExp[] = [
      /sk-[A-Za-z0-9_-]{20,}/,
      /sb_secret_[A-Za-z0-9_-]{8,}/,
    ];
    for (const line of envLines) {
      for (const pattern of secretValuePatterns) {
        expect(line, String(pattern)).not.toMatch(pattern);
      }
    }
  });
});

describe(".gitignore (1.8)", () => {
  it('still has a line ignoring "notes/"', () => {
    const ignored = lines(readRepoFile(".gitignore")).map((l) => l.trim());
    expect(ignored.some((l) => l === "notes/" || l === "/notes/")).toBe(true);
  });
});
