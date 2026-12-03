/**
 * Embedding_Adapter map (structural-and-rehearsal design, "Embedding client").
 *
 * The second vendor-SDK import site besides the model factory. Vendor keys map
 * to adapter functions here; model ids and dimensions come from the caller
 * (config). SDK clients are created inside the call, never at import time.
 * Worker-safe: no `server-only` import (it throws in plain Node).
 */

import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";

export type EmbeddingAdapter = (args: {
  apiKey: string;
  model: string;
  dimensions: number;
  texts: readonly string[];
}) => Promise<{ vectors: number[][]; inputTokens: number | null }>;

export type EmbeddingAdapterMap = Readonly<Record<string, EmbeddingAdapter>>;

const openaiAdapter: EmbeddingAdapter = async ({
  apiKey,
  model,
  dimensions,
  texts,
}) => {
  const client = new OpenAI({ apiKey });
  const response = await client.embeddings.create({
    model,
    input: [...texts],
    dimensions,
  });
  const sorted = [...response.data].sort((a, b) => a.index - b.index);
  return {
    vectors: sorted.map((entry) => entry.embedding),
    inputTokens: response.usage.prompt_tokens,
  };
};

const googleAdapter: EmbeddingAdapter = async ({
  apiKey,
  model,
  dimensions,
  texts,
}) => {
  const client = new GoogleGenAI({ apiKey });
  const response = await client.models.embedContent({
    model,
    contents: [...texts],
    config: { outputDimensionality: dimensions },
  });
  const embeddings = response.embeddings;
  if (embeddings === undefined) {
    throw new Error(
      "Embedding response from provider 'google' has no embeddings array.",
    );
  }
  const vectors = embeddings.map((entry, index) => {
    if (entry.values === undefined) {
      throw new Error(
        `Embedding response from provider 'google' has no values at index ${index}.`,
      );
    }
    return entry.values;
  });
  return { vectors, inputTokens: null };
};

export const EMBEDDING_ADAPTERS: EmbeddingAdapterMap = {
  openai: openaiAdapter,
  google: googleAdapter,
};
