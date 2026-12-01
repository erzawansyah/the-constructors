/**
 * The four config files: their ids, file names and zod schemas
 * (design "files.ts", Requirement 8.2).
 *
 * Importing this module only constructs the frozen constant below; it reads
 * no file (Requirement 9.1).
 */
import type { z } from "zod";

import { copySchema } from "./schemas/copy";
import { modelSchema } from "./schemas/model";
import { procedureSchema } from "./schemas/procedure";
import { runtimeSchema } from "./schemas/runtime";

export type ConfigFileId = "procedure" | "model" | "copy" | "runtime";

export const CONFIG_FILES = Object.freeze({
  procedure: Object.freeze({
    fileName: "psychometric-procedure.yaml",
    schema: procedureSchema,
  } as const),
  model: Object.freeze({
    fileName: "model-config.yaml",
    schema: modelSchema,
  } as const),
  copy: Object.freeze({
    fileName: "copy-text.yaml",
    schema: copySchema,
  } as const),
  runtime: Object.freeze({
    fileName: "pipeline-runtime.yaml",
    schema: runtimeSchema,
  } as const),
} as const) satisfies Readonly<
  Record<
    ConfigFileId,
    { readonly fileName: string; readonly schema: z.ZodType }
  >
>;

/** Validated (output) data type of a config file, as returned by the loader. */
export type ConfigData<F extends ConfigFileId> = z.infer<
  (typeof CONFIG_FILES)[F]["schema"]
>;
