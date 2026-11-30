/**
 * Public API of the config loader (design "index.ts", Requirements 9.1, 9.5).
 *
 * Re-exports only. This module creates no instance and reads no file at
 * import time; every file read happens inside an accessor function.
 *
 * The zod schema objects (`procedureSchema`, `modelSchema`, `copySchema`) and
 * the field builders in `schemas/fields.ts` are not exported here: they are
 * mutable instances, not frozen constants. Only their inferred types are
 * exported. Code that needs a schema imports it from `./schemas/*` directly.
 */

// errors.ts
export {
  ConfigError,
  contractError,
  fileMissingError,
  invalidTypeError,
  invalidValueError,
  unknownKeyError,
  unsetError,
  yamlSyntaxError,
} from "./errors";
export type { ConfigErrorOptions, ConfigErrorReason } from "./errors";

// files.ts
export { CONFIG_FILES } from "./files";
export type { ConfigData, ConfigFileId } from "./files";

// paths.ts
export { resolveConfigDir } from "./paths";
export type { LoadOptions } from "./paths";

// parse.ts
export { parseConfigText } from "./parse";

// access.ts
export {
  isNullValue,
  isSetValue,
  listLeafPaths,
  resolveKey,
  schemaHasPath,
} from "./access";
export type { ObjectSchema } from "./access";

// loader.ts
export { clearConfigCache, loadConfig } from "./loader";

// get.ts
export { get, getByPath, isSet } from "./get";
export type { KeyPath, PathValue } from "./get";

// ega.ts (EGA_CONTRACT_FIELDS is re-exported by ega.ts from ega-contract.ts)
export { buildEgaConfig, buildEgaConfigFrom, EGA_CONTRACT_FIELDS } from "./ega";
export type { EgaContractField, EgaRequestConfig, EgaSectionInput } from "./ega";

// models.ts (PROMPT_STAGES is re-exported by models.ts from prompt-stages.ts)
export {
  getJudges,
  getJudgesFrom,
  getPromptVersion,
  PROMPT_STAGES,
} from "./models";
export type { Judge, PromptStage } from "./models";

// hash.ts
export {
  getConfigHash,
  getConfigHashes,
  hashConfigText,
  normalizeLineEndings,
} from "./hash";

// schemas/*.ts (types only)
export type { CopyConfig } from "./schemas/copy";
export type {
  EmbeddingConfig,
  ModelConfig,
  PromptVersions,
  RawJudge,
  StageModelConfig,
} from "./schemas/model";
export type {
  ContentPanel,
  FeedbackTiers,
  Interview,
  ItemGeneration,
  LanguageReview,
  Literature,
  ProcedureConfig,
  Rewrite,
  Simulation,
  StructuralScreening,
} from "./schemas/procedure";
