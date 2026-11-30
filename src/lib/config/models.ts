/**
 * Accessors for `model-config.yaml`: content panel judges and prompt versions
 * (design "models.ts", decision D3; Requirements 6.11, 6.12, 13.4).
 *
 * `getJudgesFrom` is pure. `getJudges` and `getPromptVersion` load the file
 * through the loader; nothing is read at import time.
 */
import path from "node:path";

import { isNullValue } from "./access";
import { contractError, unknownKeyError, unsetError } from "./errors";
import { CONFIG_FILES } from "./files";
import { loadConfig } from "./loader";
import { resolveConfigDir, type LoadOptions } from "./paths";
import { PROMPT_STAGES, type PromptStage } from "./prompt-stages";
import type { RawJudge } from "./schemas/model";

export { PROMPT_STAGES, type PromptStage };

/** One content panel judge with every field decided. */
export interface Judge {
  id: string;
  vendor: string;
  model: string;
  temperature: number;
  max_tokens: number;
  timeout_seconds: number;
}

const JUDGES_KEY = "stages.content_panel.judges";

/** Judge fields checked for a Null_Value, in this order (Requirement 6.11). */
const JUDGE_FIELDS = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;

function modelFilePath(options?: LoadOptions): string {
  return path.join(resolveConfigDir(options), CONFIG_FILES.model.fileName);
}

/**
 * Returns the judges with every field set.
 *
 * Checks judges in list order and, within a judge, the fields `vendor`,
 * `model`, `temperature`, `max_tokens`, `timeout_seconds`. The first Null_Value throws ConfigError `unset` with
 * key `stages.content_panel.judges.<i>.<field>` (Requirement 6.11).
 *
 * Then counts distinct vendors (trimmed, case-insensitive). Fewer than two
 * throws ConfigError `contract` with key `stages.content_panel.judges`
 * (FR-PANEL-3, Requirement 6.12).
 *
 * `sourcePath` is the config file path used in error messages.
 */
export function getJudgesFrom(
  judges: readonly RawJudge[],
  sourcePath: string = CONFIG_FILES.model.fileName,
): Judge[] {
  const result: Judge[] = [];
  judges.forEach((judge, index) => {
    for (const field of JUDGE_FIELDS) {
      if (isNullValue(judge[field])) {
        throw unsetError(`${JUDGES_KEY}.${index}.${field}`, sourcePath);
      }
    }
    const { vendor, model, temperature, max_tokens, timeout_seconds } = judge;
    // Narrowing for the type checker; the loop above already rejected these.
    if (
      typeof vendor !== "string" ||
      typeof model !== "string" ||
      typeof temperature !== "number" ||
      typeof max_tokens !== "number" ||
      typeof timeout_seconds !== "number"
    ) {
      throw unsetError(`${JUDGES_KEY}.${index}`, sourcePath);
    }
    result.push({
      id: judge.id,
      vendor,
      model,
      temperature,
      max_tokens,
      timeout_seconds,
    });
  });

  const vendors = new Set(result.map((j) => j.vendor.trim().toLowerCase()));
  if (vendors.size < 2) {
    throw contractError(
      JUDGES_KEY,
      `judges must come from at least two distinct vendors (FR-PANEL-3); found ${vendors.size}`,
      sourcePath,
    );
  }
  return result;
}

/** Loads `model-config.yaml` and returns the validated judges (see `getJudgesFrom`). */
export function getJudges(options?: LoadOptions): Judge[] {
  const data = loadConfig("model", options);
  return getJudgesFrom(
    data.stages.content_panel.judges,
    modelFilePath(options),
  );
}

function isPromptStage(stage: string): stage is PromptStage {
  return (PROMPT_STAGES as readonly string[]).includes(stage);
}

/**
 * Returns the configured prompt version of `stage`.
 *
 * Throws ConfigError `unknown_key` with key `prompt_versions.<stage>` when
 * `stage` is not in PROMPT_STAGES (Requirement 13.4). Inherited property names
 * such as "toString" or "__proto__" are unknown.
 */
export function getPromptVersion(stage: string, options?: LoadOptions): string {
  const key = `prompt_versions.${stage}`;
  if (!isPromptStage(stage)) {
    throw unknownKeyError(key, modelFilePath(options));
  }
  const versions = loadConfig("model", options).prompt_versions;
  if (!Object.prototype.hasOwnProperty.call(versions, stage)) {
    throw unknownKeyError(key, modelFilePath(options));
  }
  const version = versions[stage];
  if (isNullValue(version)) {
    throw unsetError(key, modelFilePath(options));
  }
  return version;
}
