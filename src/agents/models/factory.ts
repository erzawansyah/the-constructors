/**
 * Model_Factory (agent-foundation design, "Model_Factory").
 *
 * The only module that imports provider classes from SDK provider subpaths and
 * the only place with vendor key strings (VENDOR_KEY_MAP). Every vendor, model
 * id and generation setting comes from model-config.yaml through the config
 * loader; there is no default, fallback or model id here. Server code only:
 * it reads API keys from the environment.
 */
import path from "node:path";

import type { BaseModelConfig, Model } from "@strands-agents/sdk";
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
import { GoogleModel } from "@strands-agents/sdk/models/google";
import { OpenAIModel } from "@strands-agents/sdk/models/openai";

import {
  CONFIG_FILES,
  ConfigError,
  contractError,
  getByPath,
  getJudges,
  invalidTypeError,
  invalidValueError,
  loadConfig,
  resolveConfigDir,
  unknownKeyError,
  type LoadOptions,
} from "@/lib/config";

import { BoundedModel } from "./bounded-model";
import {
  STAGE_KEYS,
  type BuiltModel,
  type ModelTarget,
  type StageKey,
} from "./targets";

interface ProviderSettings {
  readonly modelId: string;
  readonly temperature: number;
  readonly maxTokens: number;
}

interface VendorEntry {
  /** Name of the API_Key_Variable, for error messages and redaction. */
  readonly apiKeyVariable: string;
  /** Literal `process.env.<NAME>` access (Requirement 4.1). */
  readonly readApiKey: () => string | undefined;
  readonly create: (
    settings: ProviderSettings,
    apiKey: string,
  ) => Model<BaseModelConfig>;
}

const VENDOR_KEY_MAP = {
  anthropic: {
    apiKeyVariable: "ANTHROPIC_API_KEY",
    readApiKey: () => process.env.ANTHROPIC_API_KEY,
    create: (s, apiKey) =>
      new AnthropicModel({
        apiKey,
        modelId: s.modelId,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
      }),
  },
  google: {
    apiKeyVariable: "GOOGLE_API_KEY",
    readApiKey: () => process.env.GOOGLE_API_KEY,
    // GoogleModel ignores the common temperature/maxTokens options; it spreads `params`.
    create: (s, apiKey) =>
      new GoogleModel({
        apiKey,
        modelId: s.modelId,
        params: { temperature: s.temperature, maxOutputTokens: s.maxTokens },
      }),
  },
  openai: {
    apiKeyVariable: "OPENAI_API_KEY",
    readApiKey: () => process.env.OPENAI_API_KEY,
    // Explicit api so an SDK default change cannot switch the API silently.
    create: (s, apiKey) =>
      new OpenAIModel({
        api: "responses",
        apiKey,
        modelId: s.modelId,
        temperature: s.temperature,
        maxTokens: s.maxTokens,
      }),
  },
} as const satisfies Record<string, VendorEntry>;

export type SupportedVendorKey = keyof typeof VENDOR_KEY_MAP;

/** Thrown when the API_Key_Variable of the requested vendor is unset or empty. */
export class MissingApiKeyError extends Error {
  override readonly name = "MissingApiKeyError";
  readonly variable: string;

  constructor(variable: string, vendor: string) {
    super(
      `Missing environment variable ${variable} for vendor key '${vendor}'. Set it in your environment (see .env.example).`,
    );
    this.variable = variable;
  }
}

function isSupportedVendorKey(value: string): value is SupportedVendorKey {
  return Object.prototype.hasOwnProperty.call(VENDOR_KEY_MAP, value);
}

/**
 * Name of the API_Key_Variable of a vendor key, or undefined for an unknown
 * vendor key. Used by the Embedding_Client so both read the same variable.
 */
export function apiKeyVariableFor(vendorKey: string): string | undefined {
  return isSupportedVendorKey(vendorKey)
    ? VENDOR_KEY_MAP[vendorKey].apiKeyVariable
    : undefined;
}

function isStageKey(value: string): value is StageKey {
  return (STAGE_KEYS as readonly string[]).includes(value);
}

function modelFilePath(options?: LoadOptions): string {
  return path.join(resolveConfigDir(options), CONFIG_FILES.model.fileName);
}

interface TargetFields {
  readonly vendor: string;
  readonly model: string;
  readonly temperature: number;
  readonly maxTokens: number;
  readonly timeoutSeconds: number;
}

function expectString(value: unknown, key: string, file: string): string {
  if (typeof value !== "string") throw invalidTypeError(key, file, "a string");
  return value;
}

function expectNumber(value: unknown, key: string, file: string): number {
  if (typeof value !== "number") throw invalidTypeError(key, file, "a number");
  return value;
}

/**
 * Shared steps 3 to 5: vendor check, API key, provider model, BoundedModel.
 * `vendorKey` and `timeoutKey` are the config key paths used in errors.
 */
function assemble(
  fields: TargetFields,
  target: ModelTarget,
  vendorKey: string,
  timeoutKey: string,
  file: string,
): BuiltModel {
  const vendor = fields.vendor;
  if (!isSupportedVendorKey(vendor)) {
    throw invalidValueError(
      vendorKey,
      file,
      `must be one of ${Object.keys(VENDOR_KEY_MAP).join(", ")}; got '${vendor}'`,
    );
  }
  const entry: VendorEntry = VENDOR_KEY_MAP[vendor];
  const apiKey = entry.readApiKey();
  if (apiKey === undefined || apiKey === "") {
    throw new MissingApiKeyError(entry.apiKeyVariable, vendor);
  }
  const provider = entry.create(
    {
      modelId: fields.model,
      temperature: fields.temperature,
      maxTokens: fields.maxTokens,
    },
    apiKey,
  );
  return {
    model: new BoundedModel(
      provider,
      target,
      fields.timeoutSeconds,
      timeoutKey,
    ),
    target,
    vendor,
    modelId: fields.model,
    settings: {
      temperature: fields.temperature,
      maxTokens: fields.maxTokens,
      timeoutSeconds: fields.timeoutSeconds,
    },
  };
}

/** Builds the model of one stage from `stages.<stage>.*` (Requirement 2). */
export function buildStageModel(
  stage: string,
  options?: LoadOptions,
): BuiltModel {
  const file = modelFilePath(options);
  if (!isStageKey(stage)) {
    throw unknownKeyError(stage, file);
  }
  const base = `stages.${stage}`;
  // Order matters: the first Null_Value throws its ConfigError unchanged.
  const vendor = expectString(
    getByPath("model", `${base}.vendor`, options),
    `${base}.vendor`,
    file,
  );
  const model = expectString(
    getByPath("model", `${base}.model`, options),
    `${base}.model`,
    file,
  );
  const temperature = expectNumber(
    getByPath("model", `${base}.temperature`, options),
    `${base}.temperature`,
    file,
  );
  const maxTokens = expectNumber(
    getByPath("model", `${base}.max_tokens`, options),
    `${base}.max_tokens`,
    file,
  );
  const timeoutSeconds = expectNumber(
    getByPath("model", `${base}.timeout_seconds`, options),
    `${base}.timeout_seconds`,
    file,
  );
  return assemble(
    { vendor, model, temperature, maxTokens, timeoutSeconds },
    { kind: "stage", stage },
    `${base}.vendor`,
    `${base}.timeout_seconds`,
    file,
  );
}

const JUDGES_KEY = "stages.content_panel.judges";

/** Builds the model of one content-panel judge (Requirement 3). */
export function buildJudgeModel(id: string, options?: LoadOptions): BuiltModel {
  const file = modelFilePath(options);
  const raw = loadConfig("model", options).stages.content_panel.judges;
  if (!raw.some((judge) => judge.id === id)) {
    throw new ConfigError(
      JUDGES_KEY,
      "unknown_key",
      `Judge id '${id}' is not listed in ${JUDGES_KEY} in ${file}.`,
      file,
    );
  }
  // ConfigError (unset, contract) propagates unchanged.
  const judges = getJudges(options);
  const index = judges.findIndex((judge) => judge.id === id);
  const judge = judges[index];
  if (judge === undefined) {
    throw new ConfigError(
      JUDGES_KEY,
      "unknown_key",
      `Judge id '${id}' is not listed in ${JUDGES_KEY} in ${file}.`,
      file,
    );
  }
  const base = `${JUDGES_KEY}.${index}`;
  return assemble(
    {
      vendor: judge.vendor,
      model: judge.model,
      temperature: judge.temperature,
      maxTokens: judge.max_tokens,
      timeoutSeconds: judge.timeout_seconds,
    },
    { kind: "judge", id, index },
    `${base}.vendor`,
    `${base}.timeout_seconds`,
    file,
  );
}

/** Dispatches a Stage_Key to `buildStageModel` and a Judge id to `buildJudgeModel`. */
export function buildModel(key: string, options?: LoadOptions): BuiltModel {
  const file = modelFilePath(options);
  const judges = loadConfig("model", options).stages.content_panel.judges;
  const isJudge = judges.some((judge) => judge.id === key);
  const isStage = isStageKey(key);
  if (isStage && isJudge) {
    throw contractError(
      key,
      "is both a stage key and a judge id; rename the judge",
      file,
    );
  }
  if (isStage) return buildStageModel(key, options);
  if (isJudge) return buildJudgeModel(key, options);
  throw unknownKeyError(key, file);
}

/** Name/value pairs of the API_Key_Variables that are set, for redaction. */
export function apiKeySecretsForRedaction(): ReadonlyArray<{
  name: string;
  value: string;
}> {
  const result: { name: string; value: string }[] = [];
  for (const entry of Object.values(VENDOR_KEY_MAP) as VendorEntry[]) {
    const value = entry.readApiKey();
    if (value !== undefined && value !== "") {
      result.push({ name: entry.apiKeyVariable, value });
    }
  }
  return result;
}
