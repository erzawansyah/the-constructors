/**
 * Builder for the `config` object of the R service `/ega` request
 * (design "ega.ts", decision D3; Requirements 4.3, 11.1 to 11.6).
 *
 * `buildEgaConfigFrom` is pure. `buildEgaConfig` loads the procedure config and
 * calls it. This module never reads the service URL: the R client in a later
 * spec owns the HTTP call (Requirement 11.6).
 */
import path from "node:path";
import { isNullValue } from "./access";
import { EGA_CONTRACT_FIELDS, type EgaContractField } from "./ega-contract";
import { contractError, unsetError } from "./errors";
import { CONFIG_FILES } from "./files";
import { loadConfig } from "./loader";
import { resolveConfigDir, type LoadOptions } from "./paths";
import type { StructuralScreening } from "./schemas/procedure";

export { EGA_CONTRACT_FIELDS, type EgaContractField };

/** The eight `/ega` request `config` fields, all required (r-service/CONTRACT.md). */
export interface EgaRequestConfig {
  wto_threshold: number;
  stability_threshold: number;
  boot_iterations: number;
  network_method: string;
  community_algorithm: string;
  random_seed: number;
  uva_method: string;
  bootstrap_type: string;
}

/**
 * Input of the pure builder: a `structural_screening` section whose contract
 * fields may be Null_Values, plus any extra keys (which are never copied).
 */
export type EgaSectionInput =
  | StructuralScreening
  | Readonly<Partial<Record<EgaContractField, unknown>> & Record<string, unknown>>;

const SECTION = "structural_screening";

/**
 * Returns exactly the eight contract fields of `section`, values unchanged
 * (including the letter case of `uva_method`).
 *
 * Throws ConfigError:
 * - `unset` with key `structural_screening.<field>` for the first contract
 *   field, in `EGA_CONTRACT_FIELDS` order, that is `null`, absent or `""`;
 * - `contract` with key `structural_screening.uva_method` when `uva_method`
 *   is not `mbr` (case-insensitive), the only value the R service accepts.
 *
 * `sourcePath` is the config file path used in messages.
 */
export function buildEgaConfigFrom(
  section: EgaSectionInput,
  sourcePath: string = CONFIG_FILES.procedure.fileName,
): EgaRequestConfig {
  const input: Readonly<Record<string, unknown>> = section;
  const out: Record<string, unknown> = {};
  for (const field of EGA_CONTRACT_FIELDS) {
    const value = input[field];
    if (isNullValue(value)) {
      throw unsetError(`${SECTION}.${field}`, sourcePath);
    }
    out[field] = value;
  }

  const uva = out.uva_method;
  if (typeof uva !== "string" || uva.toLowerCase() !== "mbr") {
    throw contractError(
      `${SECTION}.uva_method`,
      `the R service /ega endpoint accepts only "mbr" (case-insensitive), got ${JSON.stringify(uva)} (r-service/CONTRACT.md)`,
      sourcePath,
    );
  }

  // Every contract field was copied from the section and checked as set above;
  // the section's types come from the procedure schema.
  return out as unknown as EgaRequestConfig;
}

/** Loads `structural_screening` from the procedure config and builds the `/ega` config. */
export function buildEgaConfig(options?: LoadOptions): EgaRequestConfig {
  const config = loadConfig("procedure", options);
  const sourcePath = path.join(
    resolveConfigDir(options),
    CONFIG_FILES.procedure.fileName,
  );
  return buildEgaConfigFrom(config.structural_screening, sourcePath);
}
