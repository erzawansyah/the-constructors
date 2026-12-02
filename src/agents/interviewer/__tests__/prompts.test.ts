/**
 * Unit tests for src/agents/interviewer/prompts.ts.
 *
 * Feature: interviewer-agent. Validates: Requirements 3.8, 3.12.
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

import { PromptTemplateError } from "../../prompt-registry/registry";
import { formatTemplate } from "../../prompt-registry/template";
import {
  checkFragmentVersions,
  FRAGMENT_PARENTS,
  renderClinicalQuestion,
  renderInterviewQuestionPrompt,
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

const BODIES: Record<string, string> = {
  interviewer: "Guide: {{role_guidance}} | Item: {{checklist_item}} | Criterion: {{completeness_criterion}}",
  interviewer_guidance_scientist: SCIENTIST_TEXT,
  interviewer_guidance_business: BUSINESS_TEXT,
  interviewer_clinical: "TEST ONLY clinical system prompt",
  interviewer_clinical_question: "TEST ONLY clinical question",
};

/** Writes the TEST ONLY templates; `versions` overrides the header version per stage. */
function makePromptsDir(versions: Record<string, string> = {}): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "constructors-prompts-"));
  promptDirs.push(d);
  for (const [stage, body] of Object.entries(BODIES)) {
    writeFileSync(
      path.join(d, `${stage}.md`),
      formatTemplate(versions[stage] ?? VERSION, body),
      "utf8",
    );
  }
  return d;
}

/** Temp config dir whose prompt_versions are all TEST ONLY VERSION. */
function makeConfigDir(): string {
  const dir = dirs.copyCommittedConfig(["model"]);
  const file = configFilePath(dir, "model");
  const data = YAML.parse(fs.readFileSync(file, "utf8")) as {
    prompt_versions: Record<string, string>;
  };
  for (const stage of PROMPT_STAGES) data.prompt_versions[stage] = VERSION;
  fs.writeFileSync(file, YAML.stringify(data), "utf8");
  return dir;
}

function options(promptsDir: string) {
  return { promptsDir, config: { configDir: makeConfigDir() } };
}

const INPUT = {
  checklistItem: "TEST_ONLY_ITEM",
  completenessCriterion: "TEST ONLY criterion",
} as const;

describe("checkFragmentVersions", () => {
  it("passes when every fragment version equals its parent's", () => {
    expect(() => checkFragmentVersions(options(makePromptsDir()))).not.toThrow();
  });

  it.each(Object.keys(FRAGMENT_PARENTS))(
    "throws PromptTemplateError naming '%s' when its version differs from its parent",
    (fragment) => {
      // A fragment header differing from the parent also differs from the
      // configured version, so give the config the same differing value.
      const promptsDir = makePromptsDir({ [fragment]: "T2" });
      const configDir = dirs.copyCommittedConfig(["model"]);
      const file = configFilePath(configDir, "model");
      const data = YAML.parse(fs.readFileSync(file, "utf8")) as {
        prompt_versions: Record<string, string>;
      };
      for (const stage of PROMPT_STAGES) data.prompt_versions[stage] = VERSION;
      data.prompt_versions[fragment] = "T2";
      fs.writeFileSync(file, YAML.stringify(data), "utf8");

      let caught: unknown;
      try {
        checkFragmentVersions({ promptsDir, config: { configDir } });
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

describe("renderInterviewQuestionPrompt", () => {
  it("contains the scientist guidance and not the business guidance", () => {
    const rendered = renderInterviewQuestionPrompt(
      { role: "scientist", ...INPUT },
      options(makePromptsDir()),
    );
    expect(rendered.text).toContain(SCIENTIST_TEXT);
    expect(rendered.text).not.toContain(BUSINESS_TEXT);
    expect(rendered.text).toContain(INPUT.checklistItem);
    expect(rendered.text).toContain(INPUT.completenessCriterion);
    expect(rendered.stage).toBe("interviewer");
    expect(rendered.version).toBe(VERSION);
  });

  it("contains the business guidance and not the scientist guidance", () => {
    const rendered = renderInterviewQuestionPrompt(
      { role: "business", ...INPUT },
      options(makePromptsDir()),
    );
    expect(rendered.text).toContain(BUSINESS_TEXT);
    expect(rendered.text).not.toContain(SCIENTIST_TEXT);
  });

  it("stops with the registry error when the template version differs from prompt_versions", () => {
    const promptsDir = makePromptsDir({ interviewer: "T-old" });
    let caught: unknown;
    try {
      renderInterviewQuestionPrompt({ role: "scientist", ...INPUT }, options(promptsDir));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PromptTemplateError);
    expect((caught as PromptTemplateError).stage).toBe("interviewer");
    expect((caught as Error).message).toContain("version 'T-old'");
    expect((caught as Error).message).toContain("prompt_versions.interviewer is 'T1'");
  });

  it("stops with the registry error when a guidance fragment version mismatches", () => {
    const promptsDir = makePromptsDir({ interviewer_guidance_business: "T-old" });
    expect(() =>
      renderInterviewQuestionPrompt({ role: "business", ...INPUT }, options(promptsDir)),
    ).toThrow(PromptTemplateError);
  });
});

describe("renderClinicalQuestion", () => {
  it("returns the trimmed fragment body", () => {
    const rendered = renderClinicalQuestion(options(makePromptsDir()));
    expect(rendered.text).toBe("TEST ONLY clinical question");
    expect(rendered.stage).toBe("interviewer_clinical_question");
  });

  it("stops with the registry error on a version mismatch", () => {
    const promptsDir = makePromptsDir({ interviewer_clinical_question: "T-old" });
    expect(() => renderClinicalQuestion(options(promptsDir))).toThrow(PromptTemplateError);
  });
});
