/**
 * Prompt_Registry (design "Prompt_Registry"; Requirements 9.1 to 9.8, 9.11).
 *
 * Loads `<promptsDir>/<Prompt_Stage>.md`, checks its version against
 * `prompt_versions.<stage>` in model-config.yaml and renders placeholders.
 * Reads only the prompts folder and, through the config loader,
 * model-config.yaml. Nothing is read at import time.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import {
  getPromptVersion,
  PROMPT_STAGES,
  type LoadOptions,
  type PromptStage,
} from "@/lib/config";

import {
  parseTemplate,
  renderBody,
  TemplateSyntaxError,
} from "./template";

/** Directory name used when neither an option nor `PROMPTS_DIR` is given. */
const DEFAULT_PROMPTS_DIR = path.join("src", "agents", "prompts");

export interface PromptTemplate {
  readonly stage: PromptStage;
  readonly version: string;
  readonly path: string;
  readonly body: string;
  readonly placeholders: readonly string[];
}

export interface RenderedPrompt {
  readonly stage: PromptStage;
  readonly version: string;
  readonly text: string;
}

export interface LoadPromptOptions {
  promptsDir?: string;
  config?: LoadOptions;
}

/** A missing or invalid template, a version mismatch or a rendering problem. */
export class PromptTemplateError extends Error {
  readonly stage: string;
  readonly path: string | undefined;

  constructor(
    message: string,
    details: { stage: string; path?: string; cause?: unknown },
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "PromptTemplateError";
    this.stage = details.stage;
    this.path = details.path;
  }
}

/**
 * Returns the absolute prompts directory.
 * Precedence: `options.promptsDir`, then `env.PROMPTS_DIR`, then
 * `<cwd>/src/agents/prompts`. An empty string counts as not given.
 */
export function resolvePromptsDir(
  options?: { promptsDir?: string },
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  const explicit = options?.promptsDir;
  if (explicit !== undefined && explicit !== "") {
    return path.resolve(cwd, explicit);
  }
  const fromEnv = env.PROMPTS_DIR;
  if (fromEnv !== undefined && fromEnv !== "") {
    return path.resolve(cwd, fromEnv);
  }
  return path.resolve(cwd, DEFAULT_PROMPTS_DIR);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Loads and checks the template of `stage`.
 * An unknown stage propagates ConfigError `unknown_key` from `getPromptVersion`.
 */
export function loadPrompt(
  stage: string,
  options?: LoadPromptOptions,
): PromptTemplate {
  const configured = getPromptVersion(stage, options?.config);
  const knownStage = PROMPT_STAGES.find((s) => s === stage);
  if (knownStage === undefined) {
    // getPromptVersion throws for an unknown stage; this keeps the type honest.
    throw new PromptTemplateError(`'${stage}' is not a prompt stage.`, { stage });
  }

  const file = path.join(resolvePromptsDir(options), `${knownStage}.md`);

  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new PromptTemplateError(
      `Prompt template for '${knownStage}' could not be read at ${file}: ${errorText(error)}`,
      { stage: knownStage, path: file, cause: error },
    );
  }

  let parsed: ReturnType<typeof parseTemplate>;
  try {
    parsed = parseTemplate(text);
  } catch (error) {
    if (error instanceof TemplateSyntaxError) {
      throw new PromptTemplateError(
        `Prompt template for '${knownStage}' at ${file} is invalid: ${error.message}`,
        { stage: knownStage, path: file, cause: error },
      );
    }
    throw error;
  }

  if (parsed.version !== configured) {
    throw new PromptTemplateError(
      `Prompt template for '${knownStage}' at ${file} has version '${parsed.version}', but prompt_versions.${knownStage} is '${configured}'.`,
      { stage: knownStage, path: file },
    );
  }

  return {
    stage: knownStage,
    version: parsed.version,
    path: file,
    body: parsed.body,
    placeholders: parsed.placeholders,
  };
}

/**
 * Replaces every placeholder in one pass. Throws PromptTemplateError naming
 * the placeholder and the stage for a missing, extra or unsafe value.
 */
export function renderPrompt(
  template: PromptTemplate,
  values: Readonly<Record<string, string>>,
): RenderedPrompt {
  try {
    return {
      stage: template.stage,
      version: template.version,
      text: renderBody(template.body, values),
    };
  } catch (error) {
    if (error instanceof TemplateSyntaxError) {
      throw new PromptTemplateError(
        `Cannot render prompt '${template.stage}': ${error.message}`,
        { stage: template.stage, path: template.path, cause: error },
      );
    }
    throw error;
  }
}
