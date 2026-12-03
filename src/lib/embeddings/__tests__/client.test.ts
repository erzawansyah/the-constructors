/**
 * Unit tests for the Embedding_Client.
 *
 * Feature: structural-and-rehearsal. Validates: FR-STRUCT-01 to FR-STRUCT-07.
 *
 * Config fixtures live in temp directories passed through `LoadOptions`. Every
 * fixture value (vendor key, model, dimensions, batch size, API key) is TEST
 * ONLY. Adapters are fakes; no network call is made.
 */
import fs from "node:fs";
import path from "node:path";

import YAML from "yaml";
import { describe, expect, it } from "vitest";

import { MissingApiKeyError } from "@/agents/models/factory";
import { ConfigError, type LoadOptions } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import { createEmbeddingClient } from "../client";
import type { EmbeddingAdapter } from "../providers";

/** TEST ONLY values. */
const TEST_PROVIDER = "openai";
const TEST_KEY_VARIABLE = "OPENAI_API_KEY";
const TEST_API_KEY = "test-only-secret-value-123";
const TEST_ENV = { [TEST_KEY_VARIABLE]: TEST_API_KEY };

type Section = Record<string, unknown>;

interface Calls {
  texts: string[][];
}

/** Fake adapter: vector of `dimensions` numbers, each equal to the text's number. */
function fakeAdapter(
  calls: Calls,
  inputTokens: (call: number) => number | null = () => 1,
): EmbeddingAdapter {
  return async ({ dimensions, texts }) => {
    calls.texts.push([...texts]);
    return {
      vectors: texts.map((text) =>
        Array.from({ length: dimensions }, () => Number(text)),
      ),
      inputTokens: inputTokens(calls.texts.length - 1),
    };
  };
}

describe("embedding client", () => {
  const temp = useTempDirs();

  function configWith(
    overrides: Record<string, unknown> = {},
    provider: string = TEST_PROVIDER,
  ): LoadOptions {
    const dir = temp.makeTempDir();
    const config = YAML.parse(readCommittedConfigText("model")) as Section;
    config.embedding = {
      provider,
      model: "test-only-embedding-model",
      dimensions: 3,
      max_batch_size: 2,
      ...overrides,
    };
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error("expected the promise to reject");
  }

  it("unknown provider is a contract error naming the key", async () => {
    const calls: Calls = { texts: [] };
    const client = createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: fakeAdapter(calls) },
      config: configWith({}, "test-only-unknown"),
      env: TEST_ENV,
    });
    const error = await rejection(client.embedTexts(["1"]));
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain("embedding.provider");
    expect((error as Error).message).toContain("test-only-unknown");
    expect(calls.texts).toHaveLength(0);
  });

  it("config is read before the adapter is called", async () => {
    const calls: Calls = { texts: [] };
    const client = createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: fakeAdapter(calls) },
      config: configWith({ dimensions: null }),
      env: TEST_ENV,
    });
    const error = await rejection(client.embedTexts(["1"]));
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain("embedding.dimensions");
    // Config comes first, even before the empty-list check.
    const empty = await rejection(client.embedTexts([]));
    expect(empty).toBeInstanceOf(ConfigError);
    expect(calls.texts).toHaveLength(0);
  });

  it("wrong vector length names provider expected actual and index", async () => {
    const adapter: EmbeddingAdapter = async ({ texts }) => ({
      vectors: texts.map((_, i) => (i === 1 ? [1, 2] : [1, 2, 3])),
      inputTokens: null,
    });
    const client = createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: adapter },
      config: configWith(),
      env: TEST_ENV,
    });
    const error = (await rejection(client.embedTexts(["1", "2"]))) as Error;
    expect(error.message).toContain(`'${TEST_PROVIDER}'`);
    expect(error.message).toContain("index 1");
    expect(error.message).toContain("expected 3");
    expect(error.message).toContain("got 2");
  });

  it("non-finite value is rejected", async () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const adapter: EmbeddingAdapter = async ({ texts }) => ({
        vectors: texts.map(() => [1, bad, 3]),
        inputTokens: null,
      });
      const client = createEmbeddingClient({
        adapters: { [TEST_PROVIDER]: adapter },
        config: configWith(),
        env: TEST_ENV,
      });
      const error = (await rejection(client.embedTexts(["1"]))) as Error;
      expect(error.message).toContain("non-finite");
      expect(error.message).toContain("index 0");
      expect(error.message).toContain("position 1");
    }
  });

  it("count mismatch is rejected", async () => {
    const adapter: EmbeddingAdapter = async () => ({
      vectors: [[1, 2, 3]],
      inputTokens: null,
    });
    const client = createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: adapter },
      config: configWith(),
      env: TEST_ENV,
    });
    const error = (await rejection(client.embedTexts(["1", "2"]))) as Error;
    expect(error.message).toContain("count mismatch");
    expect(error.message).toContain("expected 2, got 1");
  });

  it("empty list and empty text are rejected before any call", async () => {
    const calls: Calls = { texts: [] };
    const client = createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: fakeAdapter(calls) },
      config: configWith(),
      env: TEST_ENV,
    });
    const emptyList = (await rejection(client.embedTexts([]))) as Error;
    expect(emptyList.message).toContain("at least one text");
    const emptyText = (await rejection(client.embedTexts(["1", ""]))) as Error;
    expect(emptyText.message).toContain("index 1");
    expect(calls.texts).toHaveLength(0);
  });

  it("missing api key throws MissingApiKeyError and the message holds no key", async () => {
    const calls: Calls = { texts: [] };
    const options = configWith();
    for (const env of [{}, { [TEST_KEY_VARIABLE]: "" }, { OTHER: TEST_API_KEY }]) {
      const client = createEmbeddingClient({
        adapters: { [TEST_PROVIDER]: fakeAdapter(calls) },
        config: options,
        env,
      });
      const error = await rejection(client.embedTexts(["1"]));
      expect(error).toBeInstanceOf(MissingApiKeyError);
      expect((error as Error).message).toContain(TEST_KEY_VARIABLE);
      expect((error as Error).message).not.toContain(TEST_API_KEY);
    }
    expect(calls.texts).toHaveLength(0);
  });

  it("token usage is summed and null when a batch has none", async () => {
    const options = configWith();
    const summed = await createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: fakeAdapter({ texts: [] }, (c) => c + 10) },
      config: options,
      env: TEST_ENV,
    }).embedTexts(["1", "2", "3"]);
    expect(summed.batchCount).toBe(2);
    expect(summed.tokenUsage).toEqual({ inputTokens: 10 + 11 });

    const partial = await createEmbeddingClient({
      adapters: {
        [TEST_PROVIDER]: fakeAdapter({ texts: [] }, (c) => (c === 1 ? null : 5)),
      },
      config: options,
      env: TEST_ENV,
    }).embedTexts(["1", "2", "3"]);
    expect(partial.tokenUsage).toBeNull();
  });

  it("batches respect max_batch_size", async () => {
    const calls: Calls = { texts: [] };
    const result = await createEmbeddingClient({
      adapters: { [TEST_PROVIDER]: fakeAdapter(calls) },
      config: configWith({ max_batch_size: 2 }),
      env: TEST_ENV,
    }).embedTexts(["1", "2", "3", "4", "5"]);
    expect(calls.texts).toEqual([["1", "2"], ["3", "4"], ["5"]]);
    expect(result.batchCount).toBe(3);
    expect(result.vectors.map((v) => v[0])).toEqual([1, 2, 3, 4, 5]);
    expect(result.provider).toBe(TEST_PROVIDER);
    expect(result.dimensions).toBe(3);
  });

  it("no vendor name appears in client.ts", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "..", "client.ts"),
      "utf8",
    );
    for (const name of ["openai", "google", "anthropic", "gemini", "gpt"]) {
      expect(source.toLowerCase()).not.toContain(name);
    }
  });
});
