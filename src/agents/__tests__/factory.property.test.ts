// Feature: agent-foundation
/**
 * Property tests for the Model_Factory (design "Correctness Properties").
 * Properties 2 to 4 (tasks 4.7 to 4.9) are appended to this file as further
 * `describe` blocks inside the outer `describe`; shared constants and helpers
 * live in the section below the imports.
 *
 * Property 1 writes a small pool of config directories once (every non-empty
 * combination of undecided stage fields, in three Null_Value forms) and
 * removes them after the suite. No test reads or writes the committed
 * `app-config/` files, and no provider is constructed: the factory throws
 * before it reads an API key.
 *
 * fast-check names used (`fc.constantFrom`, `fc.integer`, `fc.assert`,
 * `fc.property`) were checked against the installed fast-check types.
 *
 * Fixture values are TEST ONLY; vendor and model strings are obviously fake.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ConfigError, clearConfigCache } from "@/lib/config";
import { STAGE_KEYS } from "../models/targets";
import { BoundedModel } from "../models/bounded-model";
import { buildModel, buildStageModel } from "../models/factory";
import {
  makeTempDir,
  removeDir,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200;

// ---------------------------------------------------------------------------
// Shared helpers (used by Property 1 and available to Properties 2 to 4)
// ---------------------------------------------------------------------------

/** The five stage fields in the order the factory reads them. */
const STAGE_FIELDS = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;
type StageField = (typeof STAGE_FIELDS)[number];

/** TEST ONLY valid values per field. */
const VALID_VALUES: Record<StageField, string | number> = {
  vendor: "TEST ONLY vendor",
  model: "TEST ONLY model",
  temperature: 0.5, // TEST ONLY
  max_tokens: 100, // TEST ONLY
  timeout_seconds: 10, // TEST ONLY
};

type NullForm = "null" | "empty" | "absent";
const NULL_FORMS: readonly NullForm[] = ["null", "empty", "absent"];

/** A stage block with the fields in `undecided` set to the given Null_Value form. */
function stageBlock(
  undecided: ReadonlySet<StageField>,
  form: NullForm,
): Record<string, unknown> {
  const block: Record<string, unknown> = {};
  for (const field of STAGE_FIELDS) {
    if (!undecided.has(field)) {
      block[field] = VALID_VALUES[field];
    } else if (form === "null") {
      block[field] = null;
    } else if (form === "empty") {
      block[field] = "";
    }
    // "absent": key omitted
  }
  return block;
}

/** A full model config in which every stage has the given undecided fields. */
function modelConfig(
  undecided: ReadonlySet<StageField>,
  form: NullForm,
): Record<string, unknown> {
  const stage = (): Record<string, unknown> => stageBlock(undecided, form);
  const judge = (id: string, vendor: string): Record<string, unknown> => ({
    id,
    vendor,
    model: "TEST ONLY model",
    temperature: 0.5, // TEST ONLY
    max_tokens: 100, // TEST ONLY
    timeout_seconds: 10, // TEST ONLY
  });
  return {
    stages: {
      interviewer: stage(),
      literature: stage(),
      item_writer: stage(),
      language_reviewer: stage(),
      content_panel: {
        judges: [
          judge("TEST ONLY judge 1", "TEST ONLY vendor a"),
          judge("TEST ONLY judge 2", "TEST ONLY vendor b"),
        ],
      },
      persona_simulator: stage(),
      reporter: stage(),
    },
    structured_output_attempts: null,
    embedding: { provider: null, model: null, dimensions: null },
    prompt_versions: {
      interviewer: "0.1.0",
      interviewer_guidance_scientist: "0.1.0",
      interviewer_guidance_business: "0.1.0",
      interviewer_known: "0.1.0",
      interviewer_clinical: "0.1.0",
      interviewer_clinical_question: "0.1.0",
      interviewer_nearby: "0.1.0",
      interviewer_brief: "0.1.0",
      literature: "0.1.0",
      literature_tool_openalex_search: "0.1.0",
      literature_tool_crossref_lookup: "0.1.0",
      literature_tool_semantic_scholar_search: "0.1.0",
      literature_tool_semantic_scholar_paper: "0.1.0",
      literature_scale_match: "0.1.0",
      literature_key_decision: "0.1.0",
      literature_theory_question: "0.1.0",
      literature_guidance_scientist: "0.1.0",
      literature_guidance_business: "0.1.0",
      literature_committee_decision: "0.1.0",
      literature_framework_revision: "0.1.0",
      item_writer: "0.1.0",
      language_reviewer: "0.1.0",
      item_writer_examples: "0.1.0",
      item_writer_revision: "0.1.0",
      language_trigger: "0.1.0",
      language_flag_double_barreled: "0.1.0",
      language_flag_negation: "0.1.0",
      language_flag_ambiguous_reference: "0.1.0",
      language_flag_jargon: "0.1.0",
      language_flag_identity_bias: "0.1.0",
      language_flag_format_mismatch: "0.1.0",
      language_flag_direction: "0.1.0",
      language_flag_absolute_term: "0.1.0",
      language_flag_endorsement_extreme: "0.1.0",
      language_flag_colloquial_or_dated: "0.1.0",
      language_flag_wordy: "0.1.0",
      language_flag_reading_load: "0.1.0",
      language_flag_time_frame: "0.1.0",
      language_flag_negative_affect_term: "0.1.0",
      language_flag_evaluative_loading: "0.1.0",
      language_flag_affect_without_object: "0.1.0",
      language_flag_hypothetical: "0.1.0",
      language_flag_indicator_fit: "0.1.0",
      language_flag_surface_redundancy: "0.1.0",
      language_flag_direction_mixed: "0.1.0",
      content_panel_relevance: "0.1.0",
      content_panel_distinctiveness: "0.1.0",
      persona_simulator: "0.1.0",
      reporter: "0.1.0",
    },
  };
}

describe("agent-foundation model factory properties", () => {
  // -------------------------------------------------------------------------
  // Property 1 (task 4.6)
  // -------------------------------------------------------------------------
  describe("Property 1: Stage builds stop at the first undecided field", () => {
    // Feature: agent-foundation, Property 1: Stage builds stop at the first undecided field
    // Validates: Requirements 2.2, 2.3
    interface PoolEntry {
      readonly dir: string;
      readonly undecided: ReadonlySet<StageField>;
      readonly form: NullForm;
    }
    const pool: PoolEntry[] = [];

    beforeAll(() => {
      // Masks 1..31: every non-empty subset of the five fields.
      for (let mask = 1; mask < 1 << STAGE_FIELDS.length; mask++) {
        const undecided = new Set<StageField>(
          STAGE_FIELDS.filter((_, i) => (mask & (1 << i)) !== 0),
        );
        for (const form of NULL_FORMS) {
          const dir = makeTempDir();
          writeConfigFile(dir, "model", modelConfig(undecided, form));
          pool.push({ dir, undecided, form });
        }
      }
    });

    afterAll(() => {
      clearConfigCache();
      for (const entry of pool.splice(0)) removeDir(entry.dir);
    });

    it("throws ConfigError 'unset' naming the first undecided field", () => {
      expect(pool.length).toBe(31 * NULL_FORMS.length);
      fc.assert(
        fc.property(
          fc.constantFrom(...STAGE_KEYS),
          fc.integer({ min: 0, max: 31 * NULL_FORMS.length - 1 }),
          (stage, index) => {
            const entry = pool[index];
            if (entry === undefined) throw new Error("pool index out of range");
            const first = STAGE_FIELDS.find((f) => entry.undecided.has(f));
            if (first === undefined)
              throw new Error("pool entry has no undecided field");

            let thrown: unknown;
            try {
              buildStageModel(stage, { configDir: entry.dir });
            } catch (error) {
              thrown = error;
            }
            expect(thrown).toBeInstanceOf(ConfigError);
            const error = thrown as ConfigError;
            expect(error.reason).toBe("unset");
            expect(error.key).toBe(`stages.${stage}.${first}`);
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Property 2 (task 4.7)
  // -------------------------------------------------------------------------
  describe("Property 2: Built models carry the configured values unchanged", () => {
    // Feature: agent-foundation, Property 2: Built models carry the configured values unchanged
    // Validates: Requirements 2.4, 2.5, 2.11, 2.12, 3.1, 3.5
    //
    // One config directory per generated case (written, built from, removed).
    // Provider constructors run offline; API keys are fake TEST ONLY strings.
    // Generators were checked against the installed fast-check types:
    // fc.double({ min, max, noNaN, noDefaultInfinity }), fc.integer,
    // fc.constantFrom, fc.oneof, fc.stringMatching.
    const VENDOR_CASES = [
      { key: "anthropic", className: "AnthropicModel", reads: "top" },
      { key: "google", className: "GoogleModel", reads: "params" },
      { key: "openai", className: "OpenAIModel", reads: "top" },
    ] as const;
    const KEY_VARIABLES = [
      "ANTHROPIC_API_KEY",
      "GOOGLE_API_KEY",
      "OPENAI_API_KEY",
    ] as const;
    const JUDGE_IDS = ["TEST ONLY judge 1", "TEST ONLY judge 2"] as const;
    type TargetChoice =
      (typeof STAGE_KEYS)[number] | (typeof JUDGE_IDS)[number];
    const TARGETS: readonly TargetChoice[] = [...STAGE_KEYS, ...JUDGE_IDS];

    beforeAll(() => {
      for (const variable of KEY_VARIABLES) {
        vi.stubEnv(variable, "TEST ONLY fake key");
      }
    });
    afterAll(() => {
      vi.unstubAllEnvs();
    });

    // Temperature: zero, fractions in [0, 2], and large finite values.
    const temperatureArb = fc.oneof(
      fc.constant(0),
      fc.double({ min: 0, max: 2, noNaN: true, noDefaultInfinity: true }),
      fc.double({
        min: 1e6,
        max: Number.MAX_VALUE,
        noNaN: true,
        noDefaultInfinity: true,
      }),
    );
    const modelIdArb = fc
      .stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/)
      .map((s) => `TEST ONLY ${s}`);

    it("carries vendor, model id, temperature, max tokens and timeout into the built model", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...VENDOR_CASES),
          fc.constantFrom(...TARGETS),
          modelIdArb,
          temperatureArb,
          fc.integer({ min: 1, max: 1_000_000 }), // TEST ONLY range
          fc.integer({ min: 1, max: 3600 }), // TEST ONLY range
          (
            vendorCase,
            target,
            modelId,
            temperature,
            maxTokens,
            timeoutSeconds,
          ) => {
            const fields = {
              vendor: vendorCase.key,
              model: modelId,
              temperature,
              max_tokens: maxTokens,
              timeout_seconds: timeoutSeconds,
            };
            const other =
              vendorCase.key === "anthropic" ? "openai" : "anthropic";
            const config = modelConfig(new Set(), "null") as {
              stages: Record<string, unknown>;
            };
            for (const stage of STAGE_KEYS)
              config.stages[stage] = { ...fields };
            // Two distinct vendors keep the judge list valid; the target judge
            // (if any) carries the generated vendor.
            config.stages.content_panel = {
              judges: JUDGE_IDS.map((id) => ({
                id,
                ...fields,
                vendor: id === target ? vendorCase.key : other,
              })),
            };
            // A stage target leaves both judges on `other`; make them distinct.
            if (!JUDGE_IDS.some((id) => id === target)) {
              const judges = (
                config.stages.content_panel as {
                  judges: { vendor: string }[];
                }
              ).judges;
              const second = judges[1];
              if (second === undefined) throw new Error("missing judge");
              second.vendor = "google";
            }

            const dir = makeTempDir();
            try {
              writeConfigFile(dir, "model", config);
              const built = buildModel(target, { configDir: dir });

              expect(built.vendor).toBe(vendorCase.key);
              expect(built.modelId).toBe(modelId);
              expect(built.settings.temperature).toBe(temperature);
              expect(built.settings.maxTokens).toBe(maxTokens);
              expect(built.settings.timeoutSeconds).toBe(timeoutSeconds);

              expect(built.model).toBeInstanceOf(BoundedModel);
              const wrapped = (built.model as BoundedModel).wrapped;
              expect(wrapped.constructor.name).toBe(vendorCase.className);

              const providerConfig = (
                built.model as BoundedModel
              ).getConfig() as {
                modelId?: string;
                temperature?: number;
                maxTokens?: number;
                params?: { temperature?: number; maxOutputTokens?: number };
              };
              expect(providerConfig.modelId).toBe(modelId);
              if (vendorCase.reads === "params") {
                expect(providerConfig.params?.temperature).toBe(temperature);
                expect(providerConfig.params?.maxOutputTokens).toBe(maxTokens);
              } else {
                expect(providerConfig.temperature).toBe(temperature);
                expect(providerConfig.maxTokens).toBe(maxTokens);
              }
            } finally {
              clearConfigCache();
              removeDir(dir);
            }
          },
        ),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Property 3 (task 4.8)
  // -------------------------------------------------------------------------
  describe("Property 3: Only exact Supported_Vendor_Keys resolve", () => {
    // Feature: agent-foundation, Property 3: Only exact Supported_Vendor_Keys resolve
    // Validates: Requirements 2.7, 3.4
    //
    // fast-check names used (`fc.constantFrom`, `fc.oneof`, `fc.string`,
    // `fc.tuple`, `fc.boolean`, `fc.assert`, `fc.property`) were checked
    // against the installed fast-check types. The empty string is left out of
    // the generators: it is a Null_Value (unset), not a vendor value.
    const SUPPORTED = ["anthropic", "google", "openai"] as const;
    const KEY_VARIABLES = [
      "ANTHROPIC_API_KEY",
      "GOOGLE_API_KEY",
      "OPENAI_API_KEY",
    ] as const;
    const JUDGE_IDS = ["TEST ONLY judge 1", "TEST ONLY judge 2"] as const;
    type Target =
      | { readonly kind: "stage"; readonly stage: (typeof STAGE_KEYS)[number] }
      | { readonly kind: "judge"; readonly index: 0 | 1 };

    beforeAll(() => {
      for (const variable of KEY_VARIABLES) {
        vi.stubEnv(variable, "TEST ONLY fake key");
      }
    });
    afterAll(() => {
      vi.unstubAllEnvs();
    });

    const supportedArb = fc.constantFrom(...SUPPORTED);
    const paddingArb = fc.constantFrom(" ", "  ", "\t", "\n", " \t");
    const caseVariantArb = supportedArb.chain((key) =>
      fc.constantFrom(
        key.toUpperCase(),
        key.charAt(0).toUpperCase() + key.slice(1),
        key.charAt(0) + key.slice(1).toUpperCase(),
      ),
    );
    const paddedArb = fc
      .tuple(supportedArb, paddingArb, paddingArb)
      .map(([key, left, right]) => `${left}${key}${right}`);
    const prototypeArb = fc.constantFrom(
      "toString",
      "__proto__",
      "constructor",
      "hasOwnProperty",
      "valueOf",
    );
    const vendorArb = fc
      .oneof(
        supportedArb,
        caseVariantArb,
        paddedArb,
        prototypeArb,
        fc.string({ minLength: 1, maxLength: 20 }),
      )
      .filter((v) => v !== "");
    const targetArb: fc.Arbitrary<Target> = fc.oneof(
      fc
        .constantFrom(...STAGE_KEYS)
        .map((stage): Target => ({ kind: "stage", stage })),
      fc
        .constantFrom<0 | 1>(0, 1)
        .map((index): Target => ({ kind: "judge", index })),
    );

    it("resolves exactly the own keys of the vendor map; every other string throws invalid_value with the key path and the key list", () => {
      fc.assert(
        fc.property(vendorArb, targetArb, (vendor, target) => {
          const fields = {
            model: "TEST ONLY model",
            temperature: 0.5, // TEST ONLY
            max_tokens: 100, // TEST ONLY
            timeout_seconds: 10, // TEST ONLY
          };
          const config = modelConfig(new Set(), "null") as {
            stages: Record<string, unknown>;
          };
          for (const stage of STAGE_KEYS) {
            config.stages[stage] = { ...fields, vendor: "anthropic" };
          }
          // Keep the judge list valid: the two judges use different vendors.
          const other = vendor === "anthropic" ? "openai" : "anthropic";
          config.stages.content_panel = {
            judges: JUDGE_IDS.map((id, i) => ({
              id,
              ...fields,
              vendor:
                target.kind === "judge" && target.index === i
                  ? vendor
                  : i === 0
                    ? other
                    : "google",
            })),
          };
          if (target.kind === "stage") {
            config.stages[target.stage] = { ...fields, vendor };
          }
          // Two judges must differ when the target is a judge; fix a clash.
          if (target.kind === "judge") {
            const judges = (
              config.stages.content_panel as { judges: { vendor: string }[] }
            ).judges;
            const peer = judges[target.index === 0 ? 1 : 0];
            if (peer === undefined) throw new Error("missing judge");
            // The loader compares judge vendors trimmed and case-insensitively.
            peer.vendor =
              vendor.trim().toLowerCase() === "google" ? "openai" : "google";
          }

          const keyPath =
            target.kind === "stage"
              ? `stages.${target.stage}.vendor`
              : `stages.content_panel.judges.${target.index}.vendor`;
          const buildKey =
            target.kind === "stage" ? target.stage : JUDGE_IDS[target.index];
          const expectedToResolve = (SUPPORTED as readonly string[]).includes(
            vendor,
          );

          const dir = makeTempDir();
          try {
            writeConfigFile(dir, "model", config);
            let thrown: unknown;
            let built: ReturnType<typeof buildModel> | undefined;
            try {
              built = buildModel(buildKey, { configDir: dir });
            } catch (error) {
              thrown = error;
            }
            if (expectedToResolve) {
              expect(thrown).toBeUndefined();
              expect(built?.vendor).toBe(vendor);
            } else {
              expect(thrown).toBeInstanceOf(ConfigError);
              const error = thrown as ConfigError;
              expect(error.reason).toBe("invalid_value");
              expect(error.key).toBe(keyPath);
              expect(error.message).toContain(SUPPORTED.join(", "));
            }
          } finally {
            clearConfigCache();
            removeDir(dir);
          }
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Property 4 (task 4.9)
  // -------------------------------------------------------------------------
  describe("Property 4: Unknown target keys are rejected", () => {
    // Feature: agent-foundation, Property 4: Unknown target keys are rejected
    // Validates: Requirements 2.8
    //
    // fast-check names used (`fc.constantFrom`, `fc.oneof`, `fc.string`,
    // `fc.tuple`, `fc.constant`, `fc.assert`, `fc.property`) were checked
    // against the installed fast-check types. One config directory is written
    // once; `buildModel` throws before it reads an API key or builds a provider.
    const JUDGE_IDS = ["TEST ONLY judge 1", "TEST ONLY judge 2"] as const;
    const KNOWN: readonly string[] = [...STAGE_KEYS, ...JUDGE_IDS];
    let dir = "";

    beforeAll(() => {
      dir = makeTempDir();
      writeConfigFile(dir, "model", modelConfig(new Set(), "null"));
    });
    afterAll(() => {
      clearConfigCache();
      removeDir(dir);
    });

    const knownArb = fc.constantFrom(...KNOWN);
    const nearMissArb = fc
      .tuple(
        knownArb,
        fc.constantFrom(
          "upper",
          "capitalized",
          "padded",
          "prefixed",
          "suffixed",
          "truncated",
          "dashed",
        ),
      )
      .map(([key, form]) => {
        switch (form) {
          case "upper":
            return key.toUpperCase();
          case "capitalized":
            return key.charAt(0).toUpperCase() + key.slice(1);
          case "padded":
            return ` ${key} `;
          case "prefixed":
            return `x${key}`;
          case "suffixed":
            return `${key}s`;
          case "truncated":
            return key.slice(0, -1);
          default:
            return key.replace(/[_ ]/g, "-");
        }
      });
    const specialArb = fc.constantFrom(
      "",
      "content_panel",
      "stages",
      "toString",
      "__proto__",
      "constructor",
      "hasOwnProperty",
      "valueOf",
    );
    const keyArb = fc
      .oneof(nearMissArb, specialArb, fc.string({ maxLength: 30 }))
      .filter((key) => !KNOWN.includes(key));

    it("throws ConfigError 'unknown_key' whose message contains the string", () => {
      fc.assert(
        fc.property(keyArb, (key) => {
          let thrown: unknown;
          try {
            buildModel(key, { configDir: dir });
          } catch (error) {
            thrown = error;
          }
          expect(thrown).toBeInstanceOf(ConfigError);
          const error = thrown as ConfigError;
          expect(error.reason).toBe("unknown_key");
          expect(error.message).toContain(key);
        }),
        { seed: SEED, numRuns: NUM_RUNS },
      );
    });
  });
});
