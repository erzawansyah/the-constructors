/**
 * Unit tests for the Prompt_Registry (template.ts and registry.ts).
 *
 * Feature: agent-foundation. Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5,
 * 9.6, 9.7, 9.11, 9.12, 11.8.
 *
 * Prompt dirs and config dirs are temp directories; `app-config/` is only
 * copied from. Versions in fixtures are TEST ONLY.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { ConfigError, PROMPT_STAGES } from "@/lib/config";
import { configFilePath, useTempDirs } from "@/lib/config/__tests__/fixtures";
import fs from "node:fs";

import {
  PromptTemplateError,
  loadPrompt,
  renderPrompt,
  resolvePromptsDir,
} from "../prompt-registry/registry";
import {
  TemplateSyntaxError,
  formatTemplate,
  listPlaceholders,
  parseTemplate,
  renderBody,
} from "../prompt-registry/template";

const dirs = useTempDirs();
const promptDirs: string[] = [];

afterEach(() => {
  for (const d of promptDirs.splice(0))
    rmSync(d, { recursive: true, force: true });
});

function makePromptsDir(): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "constructors-prompts-"));
  promptDirs.push(d);
  return d;
}

/** Temp config dir whose prompt_versions are all TEST ONLY `configured`. */
function makeConfigDir(configured: string): string {
  const dir = dirs.copyCommittedConfig(["model"]);
  const file = configFilePath(dir, "model");
  const data = YAML.parse(fs.readFileSync(file, "utf8")) as {
    prompt_versions: Record<string, string>;
  };
  for (const stage of PROMPT_STAGES) data.prompt_versions[stage] = configured;
  fs.writeFileSync(file, YAML.stringify(data), "utf8");
  return dir;
}

describe("template parsing", () => {
  it("parses header, body and placeholders in order of first use", () => {
    const parsed = parseTemplate(
      "---\nversion: v1.2+x\n---\nA {{b}} {{a_1}} {{b}}\nend",
    );
    expect(parsed.version).toBe("v1.2+x");
    expect(parsed.body).toBe("A {{b}} {{a_1}} {{b}}\nend");
    expect(parsed.placeholders).toEqual(["b", "a_1"]);
  });

  it("normalizes CRLF", () => {
    const parsed = parseTemplate("---\r\nversion: 1\r\n---\r\nx\r\ny");
    expect(parsed).toMatchObject({ version: "1", body: "x\ny" });
  });

  it.each([
    ["no header", "just text"],
    ["missing closing fence", "---\nversion: 1\nbody"],
    ["other key", "---\nname: 1\n---\nx"],
    ["extra space", "---\nversion:  1\n---\nx"],
    ["trailing space", "---\nversion: 1 \n---\nx"],
    ["empty version", "---\nversion: \n---\nx"],
    ["bad version char", "---\nversion: 1_0\n---\nx"],
    ["leading blank line", "\n---\nversion: 1\n---\nx"],
    ["stray open braces", "---\nversion: 1\n---\n{{ x }}"],
    ["uppercase name", "---\nversion: 1\n---\n{{Name}}"],
    ["stray close braces", "---\nversion: 1\n---\nx }}"],
  ])("rejects %s", (_label, text) => {
    expect(() => parseTemplate(text)).toThrow(TemplateSyntaxError);
  });

  it("round-trips formatTemplate and parseTemplate", () => {
    const text = formatTemplate("0.0.1-a", "Hello {{name}}.\n");
    expect(parseTemplate(text)).toMatchObject({
      version: "0.0.1-a",
      body: "Hello {{name}}.\n",
    });
  });

  it("formatTemplate rejects an invalid version", () => {
    expect(() => formatTemplate("a b", "x")).toThrow(TemplateSyntaxError);
  });

  it("listPlaceholders de-duplicates and rejects an unclosed pair", () => {
    expect(listPlaceholders("{{a}}{{a}}{{b}}")).toEqual(["a", "b"]);
    expect(() => listPlaceholders("{{a}} {{b")).toThrow(TemplateSyntaxError);
  });
});

describe("renderBody", () => {
  it("fills every occurrence in one pass", () => {
    expect(renderBody("{{a}}-{{b}}-{{a}}", { a: "1", b: "2" })).toBe("1-2-1");
  });

  it("does not re-expand `$` patterns in values", () => {
    expect(renderBody("{{a}}", { a: "$& $1" })).toBe("$& $1");
  });

  it("rejects a missing value naming the placeholder", () => {
    expect(() => renderBody("{{a}}", {})).toThrow(
      "Placeholder 'a' has no value.",
    );
  });

  it("rejects an extra value naming it", () => {
    expect(() => renderBody("x", { z: "1" })).toThrow(/'z'/);
  });

  it("rejects a value with placeholder syntax", () => {
    expect(() => renderBody("{{a}}", { a: "{{b}}" })).toThrow(
      /placeholder syntax/,
    );
    expect(() => renderBody("{{a}}", { a: "}}" })).toThrow(
      /placeholder syntax/,
    );
  });
});

describe("resolvePromptsDir", () => {
  const cwd = path.resolve("/work");
  const env = (v: Record<string, string>): NodeJS.ProcessEnv =>
    v as NodeJS.ProcessEnv;
  it("prefers the option, then PROMPTS_DIR, then the default", () => {
    expect(
      resolvePromptsDir({ promptsDir: "o" }, env({ PROMPTS_DIR: "e" }), cwd),
    ).toBe(path.resolve(cwd, "o"));
    expect(resolvePromptsDir({}, env({ PROMPTS_DIR: "e" }), cwd)).toBe(
      path.resolve(cwd, "e"),
    );
    expect(resolvePromptsDir(undefined, env({}), cwd)).toBe(
      path.resolve(cwd, "src", "agents", "prompts"),
    );
  });

  it("treats empty strings as not given", () => {
    expect(
      resolvePromptsDir({ promptsDir: "" }, env({ PROMPTS_DIR: "" }), cwd),
    ).toBe(path.resolve(cwd, "src", "agents", "prompts"));
  });
});

describe("loadPrompt", () => {
  it("loads a template whose version matches the config", () => {
    const promptsDir = makePromptsDir();
    const file = path.join(promptsDir, "interviewer.md");
    writeFileSync(file, formatTemplate("T1", "Ask {{topic}}."), "utf8");
    const config = { configDir: makeConfigDir("T1") };

    const tpl = loadPrompt("interviewer", { promptsDir, config });
    expect(tpl).toEqual({
      stage: "interviewer",
      version: "T1",
      path: file,
      body: "Ask {{topic}}.",
      placeholders: ["topic"],
    });
  });

  it("renders with version and stage", () => {
    const promptsDir = makePromptsDir();
    writeFileSync(
      path.join(promptsDir, "reporter.md"),
      formatTemplate("T1", "Hi {{n}}"),
    );
    const tpl = loadPrompt("reporter", {
      promptsDir,
      config: { configDir: makeConfigDir("T1") },
    });
    expect(renderPrompt(tpl, { n: "Ann" })).toEqual({
      stage: "reporter",
      version: "T1",
      text: "Hi Ann",
    });
  });

  it("renderPrompt wraps errors as PromptTemplateError naming stage and placeholder", () => {
    const promptsDir = makePromptsDir();
    writeFileSync(
      path.join(promptsDir, "reporter.md"),
      formatTemplate("T1", "Hi {{n}}"),
    );
    const tpl = loadPrompt("reporter", {
      promptsDir,
      config: { configDir: makeConfigDir("T1") },
    });
    let caught: unknown;
    try {
      renderPrompt(tpl, {});
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as PromptTemplateError).stage).toBe("reporter");
    expect((caught as Error).message).toContain("'reporter'");
    expect((caught as Error).message).toContain("'n'");
    expect(() => renderPrompt(tpl, { n: "a", q: "b" })).toThrow(
      PromptTemplateError,
    );
    expect(() => renderPrompt(tpl, { n: "{{x}}" })).toThrow(
      PromptTemplateError,
    );
  });

  it("names both versions, the stage and the path on a mismatch", () => {
    const promptsDir = makePromptsDir();
    const file = path.join(promptsDir, "literature.md");
    writeFileSync(file, formatTemplate("T-old", "x"), "utf8");
    const config = { configDir: makeConfigDir("T-new") };

    let caught: unknown;
    try {
      loadPrompt("literature", { promptsDir, config });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as Error).message).toBe(
      `Prompt template for 'literature' at ${file} has version 'T-old', but prompt_versions.literature is 'T-new'.`,
    );
  });

  it("compares versions by exact string equality", () => {
    const promptsDir = makePromptsDir();
    writeFileSync(
      path.join(promptsDir, "literature.md"),
      formatTemplate("1.0", "x"),
    );
    expect(() =>
      loadPrompt("literature", {
        promptsDir,
        config: { configDir: makeConfigDir("1.00") },
      }),
    ).toThrow(PromptTemplateError);
  });

  it("reports a missing file with stage and path", () => {
    const promptsDir = makePromptsDir();
    const config = { configDir: makeConfigDir("T1") };
    const file = path.join(promptsDir, "item_writer.md");
    let caught: unknown;
    try {
      loadPrompt("item_writer", { promptsDir, config });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as PromptTemplateError).stage).toBe("item_writer");
    expect((caught as PromptTemplateError).path).toBe(file);
    expect((caught as Error).message).toContain(file);
  });

  it.each([
    ["invalid header", "version: T1\nbody"],
    ["stray braces in the body", "---\nversion: T1\n---\nbad {{ x"],
  ])("reports %s with stage and path", (_label, text) => {
    const promptsDir = makePromptsDir();
    const file = path.join(promptsDir, "persona_simulator.md");
    writeFileSync(file, text, "utf8");
    const config = { configDir: makeConfigDir("T1") };
    let caught: unknown;
    try {
      loadPrompt("persona_simulator", { promptsDir, config });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as PromptTemplateError).path).toBe(file);
    expect((caught as Error).message).toContain("'persona_simulator'");
    expect((caught as Error).message).toContain(file);
  });

  it("propagates ConfigError unknown_key for an unknown stage", () => {
    const promptsDir = makePromptsDir();
    const config = { configDir: makeConfigDir("T1") };
    for (const stage of ["no_such_stage", "toString", "__proto__"]) {
      let caught: unknown;
      try {
        loadPrompt(stage, { promptsDir, config });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(ConfigError);
      expect((caught as ConfigError).reason).toBe("unknown_key");
    }
  });

  it("checks the stage in the config before reading any file", () => {
    // No file exists; an unknown stage must still give ConfigError, not PromptTemplateError.
    expect(() =>
      loadPrompt("nope", {
        promptsDir: makePromptsDir(),
        config: { configDir: makeConfigDir("T1") },
      }),
    ).toThrow(ConfigError);
  });
});
