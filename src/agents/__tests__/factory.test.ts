/**
 * Unit tests for the Model_Factory.
 *
 * Feature: agent-foundation. Validates: Requirements 11.1, 11.2, 11.3, 11.4,
 * 11.13 (design 2.3, 2.4, 2.5, 2.7, 2.8, 2.11, 2.12, 3.2 to 3.5, 4.2, 4.3).
 *
 * Config fixtures live in temp directories and are passed through
 * `LoadOptions`; `app-config/` is only read to copy the key structure. Every
 * fixture value is TEST ONLY. API keys are fake strings set with
 * `vi.stubEnv`; no provider class makes a network call at construction.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";

import { ConfigError, type LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import { BoundedModel } from "../models/bounded-model";
import {
  MissingApiKeyError,
  apiKeySecretsForRedaction,
  buildJudgeModel,
  buildModel,
  buildStageModel,
} from "../models/factory";
import { STAGE_KEYS } from "../models/targets";

type Section = Record<string, unknown>;

const VENDORS = [
  {
    key: "anthropic",
    variable: "ANTHROPIC_API_KEY",
    className: "AnthropicModel",
  },
  { key: "google", variable: "GOOGLE_API_KEY", className: "GoogleModel" },
  { key: "openai", variable: "OPENAI_API_KEY", className: "OpenAIModel" },
] as const;

const ALL_KEY_VARIABLES: readonly string[] = VENDORS.map((v) => v.variable);

/** TEST ONLY fake key; never a real secret. */
const FAKE_KEY = "test-only-fake-key-value";

/** TEST ONLY generation settings. */
const TEST_TEMPERATURE = 0.3;
const TEST_MAX_TOKENS = 123;
const TEST_TIMEOUT_SECONDS = 7;

interface FixtureStage {
  vendor: string | null;
  model: string | null;
  temperature: number | null;
  max_tokens: number | null;
  timeout_seconds: number | null;
}

function testStage(
  vendor: string,
  temperature = TEST_TEMPERATURE,
): FixtureStage {
  return {
    vendor,
    model: `TEST ONLY model for ${vendor}`,
    temperature,
    max_tokens: TEST_MAX_TOKENS,
    timeout_seconds: TEST_TIMEOUT_SECONDS,
  };
}

function committedModelConfig(): Section {
  return YAML.parse(readCommittedConfigText("model")) as Section;
}

describe("Model_Factory", () => {
  const temp = useTempDirs();

  /** Writes a model-config.yaml (TEST ONLY values) and returns LoadOptions. */
  function configWith(
    edit: (config: Section, stages: Section, judges: Section[]) => void,
  ): LoadOptions {
    const config = committedModelConfig();
    const stages = config.stages as Section;
    const panel = stages.content_panel as Section;
    // TEST ONLY: keep exactly two judges so tests do not depend on how many
    // judges the committed config lists; each test overwrites both entries.
    const judges = (panel.judges as Section[]).slice(0, 2);
    panel.judges = judges;
    edit(config, stages, judges);
    const dir = temp.makeTempDir();
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  /** Every stage set to `vendor`; judges from two distinct vendors. */
  function fullConfig(
    vendor: string,
    temperature = TEST_TEMPERATURE,
  ): LoadOptions {
    return configWith((_config, stages, judges) => {
      for (const stage of STAGE_KEYS)
        stages[stage] = testStage(vendor, temperature);
      judges[0] = { id: "judge_1", ...testStage("anthropic", temperature) };
      judges[1] = { id: "judge_2", ...testStage("openai", temperature) };
    });
  }

  beforeEach(() => {
    for (const variable of ALL_KEY_VARIABLES) vi.stubEnv(variable, FAKE_KEY);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("vendor mapping (2.4, 11.4)", () => {
    it.each(VENDORS)(
      "maps vendor key $key to $className inside a BoundedModel",
      ({ key, className }) => {
        const options = fullConfig(key);

        const built = buildStageModel("interviewer", options);

        expect(built.model).toBeInstanceOf(BoundedModel);
        const wrapped = (built.model as BoundedModel).wrapped;
        // Compared by class name: only the factory imports provider classes.
        expect(wrapped.constructor.name).toBe(className);
        expect(built.vendor).toBe(key);
        expect(built.modelId).toBe(`TEST ONLY model for ${key}`);
        expect(built.target).toEqual({ kind: "stage", stage: "interviewer" });
        expect(built.settings).toEqual({
          temperature: TEST_TEMPERATURE,
          maxTokens: TEST_MAX_TOKENS,
          timeoutSeconds: TEST_TIMEOUT_SECONDS,
        });
      },
    );

    it("builds a judge model through buildModel and returns judge settings unchanged", () => {
      const options = fullConfig("anthropic");

      const built = buildModel("judge_2", options);

      expect((built.model as BoundedModel).wrapped.constructor.name).toBe(
        "OpenAIModel",
      );
      expect(built.target).toEqual({ kind: "judge", id: "judge_2", index: 1 });
      expect(built.modelId).toBe("TEST ONLY model for openai");
      expect(built.settings.maxTokens).toBe(TEST_MAX_TOKENS);
    });

    it("passes the configured timeout key to the BoundedModel", () => {
      const options = fullConfig("anthropic");

      const stage = buildModel("reporter", options).model as unknown as {
        configKey: string;
        timeoutSeconds: number;
      };
      const judge = buildModel("judge_2", options).model as unknown as {
        configKey: string;
        timeoutSeconds: number;
      };

      expect(stage.configKey).toBe("stages.reporter.timeout_seconds");
      expect(stage.timeoutSeconds).toBe(TEST_TIMEOUT_SECONDS);
      expect(judge.configKey).toBe(
        "stages.content_panel.judges.1.timeout_seconds",
      );
    });
  });

  describe("configured values reach the provider option it reads (2.11, 2.12, 11.13)", () => {
    const TEMPERATURES = [0, 0.3, 1.5] as const; // TEST ONLY

    describe.each(TEMPERATURES)("temperature %s", (temperature) => {
      it("anthropic carries temperature and maxTokens", () => {
        const built = buildStageModel(
          "interviewer",
          fullConfig("anthropic", temperature),
        );
        const config = (built.model as BoundedModel).getConfig();
        expect(config.temperature).toBe(temperature);
        expect(config.maxTokens).toBe(TEST_MAX_TOKENS);
        expect(built.settings.temperature).toBe(temperature);
      });

      it("openai carries temperature and maxTokens", () => {
        const built = buildStageModel(
          "interviewer",
          fullConfig("openai", temperature),
        );
        const config = (built.model as BoundedModel).getConfig();
        expect(config.temperature).toBe(temperature);
        expect(config.maxTokens).toBe(TEST_MAX_TOKENS);
        expect(built.settings.temperature).toBe(temperature);
      });

      it("google carries them in params.temperature and params.maxOutputTokens", () => {
        const built = buildStageModel(
          "interviewer",
          fullConfig("google", temperature),
        );
        const config = (built.model as BoundedModel).getConfig() as {
          params?: { temperature?: number; maxOutputTokens?: number };
        };
        expect(config.params?.temperature).toBe(temperature);
        expect(config.params?.maxOutputTokens).toBe(TEST_MAX_TOKENS);
        expect(built.settings.temperature).toBe(temperature);
      });
    });

    it.each(VENDORS)(
      "the configured model id reaches the $key provider config",
      ({ key }) => {
        const built = buildStageModel("literature", fullConfig(key));
        expect((built.model as BoundedModel).getConfig().modelId).toBe(
          `TEST ONLY model for ${key}`,
        );
      },
    );
  });

  describe("stage errors", () => {
    it.each([
      "vendor",
      "model",
      "temperature",
      "max_tokens",
      "timeout_seconds",
    ])("propagates ConfigError unset for a null %s (2.3)", (field) => {
      const options = configWith((_c, stages) => {
        stages.interviewer = { ...testStage("anthropic"), [field]: null };
      });

      const error = catchError(() => buildStageModel("interviewer", options));

      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.reason).toBe("unset");
      expect(configError.key).toBe(`stages.interviewer.${field}`);
    });

    it("stops at the first null field in the order vendor, model, temperature, max_tokens, timeout_seconds (2.2)", () => {
      const options = configWith((_c, stages) => {
        stages.interviewer = {
          ...testStage("anthropic"),
          temperature: null,
          timeout_seconds: null,
        };
      });

      const error = catchError(() => buildStageModel("interviewer", options));

      expect((error as ConfigError).key).toBe("stages.interviewer.temperature");
    });

    it("reads no API key when a field is unset", () => {
      const options = configWith((_c, stages) => {
        stages.interviewer = { ...testStage("anthropic"), model: null };
      });

      const reads = recordEnvReads(() => {
        catchError(() => buildStageModel("interviewer", options));
      });

      expect(keyVariablesIn(reads)).toEqual([]);
    });

    it("rejects an unsupported vendor with invalid_value, the vendor key and the supported list (2.7)", () => {
      const options = configWith((_c, stages) => {
        stages.interviewer = testStage("test-only-unknown-vendor");
      });

      const error = catchError(() => buildStageModel("interviewer", options));

      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.reason).toBe("invalid_value");
      expect(configError.key).toBe("stages.interviewer.vendor");
      expect(configError.message).toContain("anthropic, google, openai");
      expect(configError.message).toContain("'test-only-unknown-vendor'");
    });

    it.each(["Anthropic", " anthropic", "toString", "__proto__"])(
      "rejects the non-exact vendor value %j",
      (vendor) => {
        const options = configWith((_c, stages) => {
          stages.interviewer = testStage(vendor);
        });

        const error = catchError(() => buildStageModel("interviewer", options));

        expect((error as ConfigError).reason).toBe("invalid_value");
        expect((error as ConfigError).key).toBe("stages.interviewer.vendor");
      },
    );

    it("rejects a key that is neither a stage nor a judge with unknown_key naming it (2.8)", () => {
      const options = fullConfig("anthropic");

      const error = catchError(() =>
        buildModel("test-only-no-such-key", options),
      );

      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.reason).toBe("unknown_key");
      expect(configError.key).toBe("test-only-no-such-key");
    });

    it("rejects content_panel as a stage key with unknown_key", () => {
      const options = fullConfig("anthropic");

      const error = catchError(() => buildStageModel("content_panel", options));

      expect((error as ConfigError).reason).toBe("unknown_key");
      expect((error as ConfigError).key).toBe("content_panel");
    });

    it("rejects a key that is both a stage key and a judge id with a contract error", () => {
      const options = configWith((_c, stages, judges) => {
        stages.interviewer = testStage("anthropic");
        judges[0] = { id: "interviewer", ...testStage("anthropic") };
        judges[1] = { id: "judge_2", ...testStage("openai") };
      });

      const error = catchError(() => buildModel("interviewer", options));

      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).reason).toBe("contract");
      expect((error as ConfigError).key).toBe("interviewer");
    });
  });

  describe("judge errors", () => {
    it("propagates unset with the judge field key unchanged (3.2)", () => {
      const options = configWith((_c, _s, judges) => {
        judges[0] = { id: "judge_1", ...testStage("anthropic") };
        judges[1] = {
          id: "judge_2",
          ...testStage("openai"),
          timeout_seconds: null,
        };
      });

      const error = catchError(() => buildJudgeModel("judge_1", options));

      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).reason).toBe("unset");
      expect((error as ConfigError).key).toBe(
        "stages.content_panel.judges.1.timeout_seconds",
      );
    });

    it("propagates the contract error for fewer than two distinct vendors (3.2)", () => {
      const options = configWith((_c, _s, judges) => {
        judges[0] = { id: "judge_1", ...testStage("anthropic") };
        judges[1] = { id: "judge_2", ...testStage("anthropic") };
      });

      const error = catchError(() => buildJudgeModel("judge_1", options));

      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).reason).toBe("contract");
      expect((error as ConfigError).key).toBe("stages.content_panel.judges");
    });

    it("rejects an unlisted judge id with unknown_key on the judges key naming the id (3.3)", () => {
      const options = fullConfig("anthropic");

      const error = catchError(() =>
        buildJudgeModel("test-only-missing-judge", options),
      );

      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.reason).toBe("unknown_key");
      expect(configError.key).toBe("stages.content_panel.judges");
      expect(configError.message).toContain("test-only-missing-judge");
    });

    it("rejects an unsupported judge vendor with invalid_value on the indexed vendor key (3.4)", () => {
      const options = configWith((_c, _s, judges) => {
        judges[0] = { id: "judge_1", ...testStage("anthropic") };
        judges[1] = { id: "judge_2", ...testStage("test-only-unknown-vendor") };
      });

      const error = catchError(() => buildJudgeModel("judge_2", options));

      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.reason).toBe("invalid_value");
      expect(configError.key).toBe("stages.content_panel.judges.1.vendor");
      expect(configError.message).toContain("anthropic, google, openai");
    });

    it.each(VENDORS)(
      "carries the judge temperature and max_tokens into the $key provider (3.5)",
      ({ key }) => {
        const options = configWith((_c, _s, judges) => {
          judges[0] = { id: "judge_1", ...testStage(key, 0) };
          const other = key === "anthropic" ? "openai" : "anthropic";
          judges[1] = { id: "judge_2", ...testStage(other) };
        });

        const built = buildJudgeModel("judge_1", options);
        const config = (built.model as BoundedModel).getConfig() as {
          temperature?: number;
          maxTokens?: number;
          params?: { temperature?: number; maxOutputTokens?: number };
        };

        const temperature =
          key === "google" ? config.params?.temperature : config.temperature;
        const maxTokens =
          key === "google" ? config.params?.maxOutputTokens : config.maxTokens;
        expect(temperature).toBe(0);
        expect(maxTokens).toBe(TEST_MAX_TOKENS);
      },
    );
  });

  describe("API keys (4.2, 4.3)", () => {
    it.each(VENDORS)(
      "throws MissingApiKeyError naming $variable and .env.example when it is unset",
      ({ key, variable }) => {
        vi.stubEnv(variable, undefined);
        const options = fullConfig(key);

        const error = catchError(() => buildStageModel("interviewer", options));

        expect(error).toBeInstanceOf(MissingApiKeyError);
        const missing = error as MissingApiKeyError;
        expect(missing.variable).toBe(variable);
        expect(missing.message).toBe(
          `Missing environment variable ${variable} for vendor key '${key}'. Set it in your environment (see .env.example).`,
        );
        expect(missing.message).not.toContain(FAKE_KEY);
      },
    );

    it("treats an empty key as missing", () => {
      vi.stubEnv("GOOGLE_API_KEY", "");
      const options = fullConfig("google");

      const error = catchError(() => buildStageModel("interviewer", options));

      expect(error).toBeInstanceOf(MissingApiKeyError);
      expect((error as MissingApiKeyError).variable).toBe("GOOGLE_API_KEY");
    });

    it("does not complain about the keys of other vendors", () => {
      vi.stubEnv("ANTHROPIC_API_KEY", undefined);
      vi.stubEnv("OPENAI_API_KEY", undefined);
      const options = fullConfig("google");

      expect(() => buildStageModel("interviewer", options)).not.toThrow();
    });

    it.each(VENDORS)(
      "reads only $variable when it builds a $key model",
      ({ key, variable }) => {
        const options = fullConfig(key);

        const reads = recordEnvReads(() => {
          buildStageModel("interviewer", options);
        });

        expect(keyVariablesIn(reads)).toEqual([variable]);
      },
    );

    it("reads only the judge vendor's variable when it builds a judge model", () => {
      const options = fullConfig("anthropic");

      const reads = recordEnvReads(() => {
        buildJudgeModel("judge_2", options);
      });

      expect(keyVariablesIn(reads)).toEqual(["OPENAI_API_KEY"]);
    });

    it("redaction lists the set variables with their values and skips unset ones", () => {
      vi.stubEnv("GOOGLE_API_KEY", undefined);

      const secrets = apiKeySecretsForRedaction();

      expect(secrets).toEqual([
        { name: "ANTHROPIC_API_KEY", value: FAKE_KEY },
        { name: "OPENAI_API_KEY", value: FAKE_KEY },
      ]);
    });
  });
});

function catchError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

/**
 * Runs `action` with `process.env` replaced by a recording proxy and returns
 * the string keys read through it, in order. Restores `process.env` after.
 */
function recordEnvReads(action: () => void): string[] {
  const original = process.env;
  const reads: string[] = [];
  process.env = new Proxy(original, {
    get(target, property, receiver) {
      if (typeof property === "string") reads.push(property);
      return Reflect.get(target, property, receiver);
    },
  });
  try {
    action();
  } finally {
    process.env = original;
  }
  return reads;
}

/** The API_Key_Variables among the recorded reads, without duplicates. */
function keyVariablesIn(reads: readonly string[]): string[] {
  return [...new Set(reads.filter((name) => ALL_KEY_VARIABLES.includes(name)))];
}
