/**
 * Property 3: embedding vectors keep input order across batches.
 *
 * Feature: structural-and-rehearsal. **Validates: Requirements FR-STRUCT-01 to
 * FR-STRUCT-07** (batching, order, vector checks).
 *
 * The fake adapter encodes the text index in every component of its vector.
 * Fixed seed below. All config values are TEST ONLY.
 */
import fc from "fast-check";
import YAML from "yaml";
import { describe, expect, it } from "vitest";

import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
} from "@/lib/config/__tests__/fixtures";

import { createEmbeddingClient } from "../client";
import type { EmbeddingAdapter } from "../providers";

const SEED = 20260301;

describe("embedding client properties", () => {
  const temp = useTempDirs();

  it("property 3: vectors come back in input order for any batch size", async () => {
    // The config is written once per case; temp dirs are cleaned after the test.
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 6 }),
        async (count, batchSize, dimensions) => {
          const dir = temp.makeTempDir();
          const config = YAML.parse(readCommittedConfigText("model")) as Record<
            string,
            unknown
          >;
          config.embedding = {
            provider: "openai",
            model: "test-only-embedding-model",
            dimensions,
            max_batch_size: batchSize,
          };
          writeConfigFile(dir, "model", config);

          const sizes: number[] = [];
          const adapter: EmbeddingAdapter = async ({ texts, dimensions: d }) => {
            sizes.push(texts.length);
            return {
              vectors: texts.map((text) => Array.from({ length: d }, () => Number(text))),
              inputTokens: texts.length,
            };
          };
          const texts = Array.from({ length: count }, (_, i) => String(i));
          const result = await createEmbeddingClient({
            adapters: { openai: adapter },
            config: { configDir: dir },
            env: { OPENAI_API_KEY: "test-only" },
          }).embedTexts(texts);

          expect(result.vectors).toHaveLength(count);
          result.vectors.forEach((vector, i) => {
            expect(vector).toEqual(Array.from({ length: dimensions }, () => i));
          });
          expect(result.batchCount).toBe(Math.ceil(count / batchSize));
          expect(Math.max(...sizes)).toBeLessThanOrEqual(batchSize);
          expect(result.tokenUsage).toEqual({ inputTokens: count });
        },
      ),
      { seed: SEED, numRuns: 50 },
    );
  });
});
