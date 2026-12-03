/**
 * Unit tests for src/agents/literature/prompts.ts.
 *
 * Feature: literature-agent. Validates: Requirements 3.11, 12.2, 14.8.
 *
 * Templates and prompt_versions are TEST ONLY temp files; nothing under
 * `app-config/` or `src/agents/prompts/` is modified.
 */
import fs from "node:fs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";

import { PROMPT_STAGES } from "@/lib/config";
import { configFilePath, useTempDirs } from "@/lib/config/__tests__/fixtures";

import { loadPrompt, PromptTemplateError } from "../../prompt-registry/registry";
import { formatTemplate } from "../../prompt-registry/template";
import {
  ALL_LITERATURE_PROMPT_STAGES,
  checkFragmentVersions,
  FRAGMENT_PARENTS,
  loadAllLiteraturePrompts,
  renderTheoryQuestionPrompt,
} from "../prompts";

const dirs = useTempDirs();
const promptDirs: string[] = [];

afterEach(() => {
  for (const d of promptDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// TEST ONLY version string.
const VERSION = "T1";

const SCIENTIST_TEXT = "TEST ONLY scientist guidance";
const BUSINESS_TEXT = "TEST ONLY business guidance";

function bodyFor(stage: string): string {
  if (stage === "literature_guidance_scientist") return SCIENTIST_TEXT;
  if (stage === "literature_guidance_business") return BUSINESS_TEXT;
  if (stage === "literature_theory_question") return "TEST ONLY theory: {{role_guidance}}";
  return `TEST ONLY body of ${stage}`;
}

/** Writes a TEST ONLY template per literature stage; `versions` overrides the header version. */
function makePromptsDir(versions: Record<string, string> = {}): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "constructors-lit-prompts-"));
  promptDirs.push(d);
  for (const stage of ALL_LITERATURE_PROMPT_STAGES) {
    writeFileSync(
      path.join(d, `${stage}.md`),
      formatTemplate(versions[stage] ?? VERSION, bodyFor(stage)),
      "utf8",
    );
  }
  return d;
}

/** Temp config dir: every prompt_versions entry is TEST ONLY VERSION, then `overrides` apply. */
function makeConfigDir(overrides: Record<string, string> = {}): string {
  const dir = dirs.copyCommittedConfig(["model"]);
  const file = configFilePath(dir, "model");
  const data = YAML.parse(fs.readFileSync(file, "utf8")) as {
    prompt_versions: Record<string, string>;
  };
  for (const stage of PROMPT_STAGES) data.prompt_versions[stage] = VERSION;
  Object.assign(data.prompt_versions, overrides);
  fs.writeFileSync(file, YAML.stringify(data), "utf8");
  return dir;
}

function options(promptsDir: string, overrides: Record<string, string> = {}) {
  return { promptsDir, config: { configDir: makeConfigDir(overrides) } };
}

describe("checkFragmentVersions", () => {
  it("passes when every fragment version equals its parent's", () => {
    expect(() => checkFragmentVersions(options(makePromptsDir()))).not.toThrow();
  });

  it.each(Object.keys(FRAGMENT_PARENTS))(
    "throws PromptTemplateError naming '%s' when its version differs from its parent",
    (fragment) => {
      const opts = options(makePromptsDir({ [fragment]: "T2" }), { [fragment]: "T2" });

      let caught: unknown;
      try {
        checkFragmentVersions(opts);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(PromptTemplateError);
      expect((caught as PromptTemplateError).stage).toBe(fragment);
      expect((caught as Error).message).toContain(`'${fragment}'`);
      expect((caught as Error).message).toContain("'T2'");
      expect((caught as Error).message).toContain("'T1'");
    },
  );
});

describe("loadAllLiteraturePrompts", () => {
  it("loads every template of the stage", () => {
    const opts = options(makePromptsDir());
    const loaded = loadAllLiteraturePrompts({ loadPrompt, options: opts });
    expect([...loaded.keys()]).toEqual([...ALL_LITERATURE_PROMPT_STAGES]);
  });

  it("throws the fragment version error through the loader", () => {
    const opts = options(makePromptsDir({ literature_guidance_business: "T2" }), {
      literature_guidance_business: "T2",
    });
    expect(() => loadAllLiteraturePrompts({ loadPrompt, options: opts })).toThrow(
      /literature_guidance_business/,
    );
  });

  it("stops with the registry error when a template version differs from prompt_versions", () => {
    const opts = options(makePromptsDir({ literature: "T-old" }));
    let caught: unknown;
    try {
      loadAllLiteraturePrompts({ loadPrompt, options: opts });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as PromptTemplateError).stage).toBe("literature");
    expect((caught as Error).message).toContain("prompt_versions.literature");
  });
});

describe("renderTheoryQuestionPrompt", () => {
  it("contains the scientist guidance and not the business guidance", () => {
    const rendered = renderTheoryQuestionPrompt("scientist", {
      loadPrompt,
      options: options(makePromptsDir()),
    });
    expect(rendered.text).toContain(SCIENTIST_TEXT);
    expect(rendered.text).not.toContain(BUSINESS_TEXT);
    expect(rendered.stage).toBe("literature_theory_question");
  });

  it("contains the business guidance and not the scientist guidance", () => {
    const rendered = renderTheoryQuestionPrompt("business", {
      loadPrompt,
      options: options(makePromptsDir()),
    });
    expect(rendered.text).toContain(BUSINESS_TEXT);
    expect(rendered.text).not.toContain(SCIENTIST_TEXT);
  });

  it("stops with the registry error when the template version differs from prompt_versions", () => {
    const opts = options(makePromptsDir({ literature_theory_question: "T-old" }));
    expect(() => renderTheoryQuestionPrompt("scientist", { loadPrompt, options: opts })).toThrow(
      PromptTemplateError,
    );
  });

  it("stops with the registry error when a guidance fragment version mismatches", () => {
    const opts = options(makePromptsDir({ literature_guidance_business: "T-old" }));
    expect(() => renderTheoryQuestionPrompt("business", { loadPrompt, options: opts })).toThrow(
      PromptTemplateError,
    );
  });
});
