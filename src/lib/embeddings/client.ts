/**
 * Embedding_Client (structural-and-rehearsal design, "Embedding client").
 *
 * Reads `embedding.*` through the config loader, batches, calls the adapter of
 * the configured provider and checks the vectors. No provider or model name
 * appears here. The API key is read per call and never logged or returned.
 * Worker-safe: no `server-only` import (it throws in plain Node).
 */

import { apiKeyVariableFor, MissingApiKeyError } from "@/agents/models/factory";
import type { Clock } from "@/agents/decision/decide";
import {
  CONFIG_FILES,
  contractError,
  get,
  resolveConfigDir,
  type LoadOptions,
} from "@/lib/config";
import path from "node:path";

import { EMBEDDING_ADAPTERS, type EmbeddingAdapterMap } from "./providers";

export interface EmbeddingResult {
  /** Input order. */
  vectors: number[][];
  provider: string;
  model: string;
  dimensions: number;
  batchCount: number;
  latencyMs: number;
  tokenUsage: { inputTokens: number } | null;
}

export interface EmbeddingClient {
  embedTexts(texts: readonly string[]): Promise<EmbeddingResult>;
}

export interface EmbeddingClientDeps {
  adapters?: EmbeddingAdapterMap;
  config?: LoadOptions;
  clock?: Clock;
  env?: Record<string, string | undefined>;
}

const systemClock: Clock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
};

export function createEmbeddingClient(
  deps: EmbeddingClientDeps = {},
): EmbeddingClient {
  const adapters = deps.adapters ?? EMBEDDING_ADAPTERS;
  const clock = deps.clock ?? systemClock;

  return {
    async embedTexts(texts) {
      // Config first: a null key throws ConfigError before anything else.
      const provider = get("model", "embedding.provider", deps.config);
      const model = get("model", "embedding.model", deps.config);
      const dimensions = get("model", "embedding.dimensions", deps.config);
      const maxBatchSize = get("model", "embedding.max_batch_size", deps.config);

      if (texts.length === 0) {
        throw new Error("embedTexts needs at least one text; got an empty list.");
      }
      texts.forEach((text, index) => {
        if (text.length === 0) {
          throw new Error(`embedTexts got an empty text at index ${index}.`);
        }
      });

      const adapter = Object.prototype.hasOwnProperty.call(adapters, provider)
        ? adapters[provider]
        : undefined;
      if (adapter === undefined) {
        throw contractError(
          "embedding.provider",
          `has no embedding adapter for provider '${provider}'`,
          path.join(
            resolveConfigDir(deps.config),
            CONFIG_FILES.model.fileName,
          ),
        );
      }

      const variable = apiKeyVariableFor(provider);
      if (variable === undefined) {
        throw contractError(
          "embedding.provider",
          `has no API key variable for provider '${provider}'`,
          path.join(
            resolveConfigDir(deps.config),
            CONFIG_FILES.model.fileName,
          ),
        );
      }
      const apiKey = (deps.env ?? process.env)[variable];
      if (apiKey === undefined || apiKey === "") {
        throw new MissingApiKeyError(variable, provider);
      }

      const started = clock.now();
      const vectors: number[][] = [];
      let batchCount = 0;
      let inputTokens: number | null = 0;

      for (let start = 0; start < texts.length; start += maxBatchSize) {
        const batch = texts.slice(start, start + maxBatchSize);
        const out = await adapter({ apiKey, model, dimensions, texts: batch });
        batchCount += 1;

        if (out.vectors.length !== batch.length) {
          throw new Error(
            `Embedding count mismatch from provider '${provider}': expected ${batch.length}, got ${out.vectors.length}, batch starting at text index ${start}.`,
          );
        }
        out.vectors.forEach((vector, offset) => {
          const index = start + offset;
          if (vector.length !== dimensions) {
            throw new Error(
              `Embedding length mismatch from provider '${provider}' at text index ${index}: expected ${dimensions}, got ${vector.length}.`,
            );
          }
          const bad = vector.findIndex((value) => !Number.isFinite(value));
          if (bad !== -1) {
            throw new Error(
              `Embedding from provider '${provider}' at text index ${index} has a non-finite value at position ${bad}: expected a finite number, got ${String(vector[bad])}.`,
            );
          }
          vectors.push(vector);
        });

        inputTokens =
          inputTokens === null || out.inputTokens === null
            ? null
            : inputTokens + out.inputTokens;
      }

      return {
        vectors,
        provider,
        model,
        dimensions,
        batchCount,
        latencyMs: clock.now() - started,
        tokenUsage: inputTokens === null ? null : { inputTokens },
      };
    },
  };
}
