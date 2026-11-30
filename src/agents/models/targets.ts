/**
 * Model targets: the stage keys, the target union and the generation settings
 * shared by the model factory and its callers (agent-foundation design,
 * "Model_Factory"). Holds no configured value; every setting is read through
 * the config loader.
 */
import type { Model } from "@strands-agents/sdk";

import type { ModelConfig } from "@/lib/config";

import type { SupportedVendorKey } from "./factory";

/** Stage keys in model-config.yaml file order, without the content_panel section. */
export const STAGE_KEYS = Object.freeze([
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const) satisfies readonly Exclude<
  keyof ModelConfig["stages"],
  "content_panel"
>[];
export type StageKey = (typeof STAGE_KEYS)[number];

export type ModelTarget =
  | { readonly kind: "stage"; readonly stage: StageKey }
  | { readonly kind: "judge"; readonly id: string; readonly index: number };

export interface GenerationSettings {
  readonly temperature: number;
  readonly maxTokens: number;
  readonly timeoutSeconds: number;
}

/** A model built by the factory, with the configured values returned unchanged. */
export interface BuiltModel {
  /** A BoundedModel around the provider model. */
  readonly model: Model;
  readonly target: ModelTarget;
  readonly vendor: SupportedVendorKey;
  /** The configured model id, unchanged. */
  readonly modelId: string;
  /** The configured settings, unchanged. */
  readonly settings: GenerationSettings;
}

// Compile-time check (same pattern as src/lib/config/__tests__/get.types.ts):
// a stage added to or removed from the schema fails `npm run typecheck` until
// STAGE_KEYS is updated.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;

export type _StageKeyMatchesConfig = Expect<
  Equal<StageKey, Exclude<keyof ModelConfig["stages"], "content_panel">>
>;
