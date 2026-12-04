/**
 * Typed client for the R statistics service (`r-service/CONTRACT.md`).
 *
 * Order per call: validate the request, send, check the HTTP status, parse
 * JSON, check the body `status`, validate the body. Errors branch on HTTP
 * status and parsed `status`, never on message text.
 */
import type { ZodType } from "zod";

import { RServiceError, type RServiceEndpoint } from "./errors";
import {
  cfaRequestSchema,
  cfaResponseSchema,
  egaRequestSchema,
  egaResponseSchema,
  healthResponseSchema,
  rErrorBodySchema,
  type CfaRequest,
  type CfaResponse,
  type EgaRequest,
  type EgaResponse,
  type HealthResponse,
} from "./schemas";

export interface RCallLog {
  endpoint: RServiceEndpoint;
  durationMs: number;
  httpStatus: number | null;
  requestId: string | null;
  /** Removed items with their scores (`/ega` only). Never embeddings or responses. */
  removed?: {
    uva: Record<string, { redundant_with: string | null; wto: number | null }>;
    bootega: Record<string, number | null>;
  };
}

export interface RClient {
  health(): Promise<HealthResponse>;
  /** Throws RServiceError. */
  ega(req: EgaRequest): Promise<EgaResponse>;
  /** Returns success or warning; throws RServiceError otherwise. */
  cfa(req: CfaRequest): Promise<CfaResponse>;
}

export interface RClientDeps {
  baseUrl: string;
  timeoutMs: number;
  fetch?: typeof fetch;
  /** Never receives embeddings, responses or a token. */
  logger?: (record: RCallLog) => void;
}

/**
 * Request headers. Adds `Authorization: Bearer <token>` when R_SERVICE_TOKEN
 * is non-empty. The token is a deploy secret: never log headers or the token.
 * `env` is a parameter for tests.
 */
export function buildHeaders(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  const token = env.R_SERVICE_TOKEN;
  if (token !== undefined && token !== "") {
    headers.authorization = `Bearer ${token}`;
  }
  return headers;
}

function pathOf(issuePath: ReadonlyArray<PropertyKey>): string {
  return issuePath.length === 0 ? "(root)" : issuePath.map(String).join(".");
}

function validate<T>(
  schema: ZodType<T>,
  value: unknown,
  endpoint: RServiceEndpoint,
  what: "request" | "response",
  httpStatus: number | null,
  requestId: string | null,
): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const fieldPath = pathOf(issue?.path ?? []);
  throw new RServiceError({
    message: `R service ${endpoint} ${what} violates the contract at ${fieldPath}: ${issue?.message ?? "invalid"}`,
    endpoint,
    retryable: false,
    httpStatus,
    requestId,
    fieldPath,
  });
}

function errorBodyOf(body: unknown): {
  message: string | null;
  requestId: string | null;
} {
  const parsed = rErrorBodySchema.safeParse(body);
  if (parsed.success) {
    return {
      message: parsed.data.message,
      requestId: parsed.data.request_id ?? null,
    };
  }
  return { message: null, requestId: null };
}

export function createRClient(deps: RClientDeps): RClient {
  const doFetch = deps.fetch ?? fetch;
  const base = deps.baseUrl.replace(/\/+$/, "");

  async function call<T>(
    endpoint: RServiceEndpoint,
    method: "GET" | "POST",
    requestBody: unknown,
    responseSchema: ZodType<T>,
    summarize?: (response: T) => RCallLog["removed"],
  ): Promise<T> {
    const started = Date.now();
    let httpStatus: number | null = null;
    let requestId: string | null = null;
    let logged = false;
    const log = (removed?: RCallLog["removed"]): void => {
      if (logged) return;
      logged = true;
      deps.logger?.({
        endpoint,
        durationMs: Date.now() - started,
        httpStatus,
        requestId,
        ...(removed ? { removed } : {}),
      });
    };

    try {
      let response: Response;
      try {
        response = await doFetch(`${base}/${endpoint}`, {
          method,
          headers: buildHeaders(),
          body: method === "POST" ? JSON.stringify(requestBody) : undefined,
          signal: AbortSignal.timeout(deps.timeoutMs),
        });
      } catch (cause) {
        throw new RServiceError({
          message: `R service ${endpoint} call failed before a response: ${cause instanceof Error ? cause.message : String(cause)}`,
          endpoint,
          retryable: true,
          cause,
        });
      }
      httpStatus = response.status;

      let text: string;
      try {
        text = await response.text();
      } catch (cause) {
        throw new RServiceError({
          message: `R service ${endpoint} response body could not be read (HTTP ${httpStatus})`,
          endpoint,
          retryable: true,
          httpStatus,
          cause,
        });
      }

      let body: unknown;
      let parsedJson = true;
      try {
        body = JSON.parse(text);
      } catch {
        parsedJson = false;
      }

      if (!parsedJson) {
        // Owner decision: a non-JSON body is non-retryable, with the status in the message.
        throw new RServiceError({
          message: `R service ${endpoint} returned a non-JSON body (HTTP ${httpStatus})`,
          endpoint,
          retryable: false,
          httpStatus,
        });
      }

      const err = errorBodyOf(body);
      requestId = err.requestId;

      if (httpStatus === 500) {
        throw new RServiceError({
          message: `R service ${endpoint} internal error (HTTP 500)`,
          endpoint,
          retryable: true,
          httpStatus,
          requestId,
          serviceMessage: err.message,
        });
      }
      // 400, 401 and 404 (and any other non-200) are non-retryable. 401 and 404 are owner decisions.
      if (httpStatus !== 200) {
        throw new RServiceError({
          message: `R service ${endpoint} rejected the call (HTTP ${httpStatus})`,
          endpoint,
          retryable: false,
          httpStatus,
          requestId,
          serviceMessage: err.message,
        });
      }
      if (rErrorBodySchema.safeParse(body).success) {
        throw new RServiceError({
          message: `R service ${endpoint} returned status "error" with HTTP 200`,
          endpoint,
          retryable: false,
          httpStatus,
          requestId,
          serviceMessage: err.message,
        });
      }

      const result = validate(
        responseSchema,
        body,
        endpoint,
        "response",
        httpStatus,
        requestId,
      );
      log(summarize?.(result));
      return result;
    } finally {
      log();
    }
  }

  return {
    health: () => call("health", "GET", undefined, healthResponseSchema),

    // async: a request outside the contract rejects the promise instead of throwing synchronously.
    ega: async (req) => {
      const valid = validate(
        egaRequestSchema,
        req,
        "ega",
        "request",
        null,
        null,
      );
      return call("ega", "POST", valid, egaResponseSchema, (r) => ({
        uva: r.uva.removed_wto_scores,
        bootega: r.bootega.removed_stability_scores,
      }));
    },

    cfa: async (req) => {
      const valid = validate(
        cfaRequestSchema,
        req,
        "cfa",
        "request",
        null,
        null,
      );
      return call("cfa", "POST", valid, cfaResponseSchema);
    },
  };
}
