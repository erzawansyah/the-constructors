import { get } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";

import { createRClient, type RCallLog, type RClient } from "./client";

export * from "./client";
export * from "./errors";
export * from "./ids";
export * from "./schemas";

export interface RClientFromEnvOptions {
  fetch?: typeof fetch;
  logger?: (record: RCallLog) => void;
  env?: Record<string, string | undefined>;
  config?: LoadOptions;
}

/**
 * Reads R_SERVICE_URL (throws naming it when unset or empty) and
 * `r_service.request_timeout_seconds` (ConfigError when null; no fallback).
 */
export function createRClientFromEnv(options: RClientFromEnvOptions = {}): RClient {
  const env = options.env ?? process.env;
  const baseUrl = env.R_SERVICE_URL;
  if (baseUrl === undefined || baseUrl.trim() === "") {
    throw new Error("R_SERVICE_URL is not set; set it to the R service base URL (see .env.example)");
  }
  const seconds = get("runtime", "r_service.request_timeout_seconds", options.config);
  return createRClient({
    baseUrl: baseUrl.trim(),
    timeoutMs: seconds * 1000,
    fetch: options.fetch,
    logger: options.logger,
  });
}
