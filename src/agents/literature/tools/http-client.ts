/**
 * HTTP client for the Literature_Tools (literature-agent design "HTTP client";
 * Requirements 2.4, 2.7, 2.9, 2.11, 2.12, 2.14, 2.15, 2.16).
 *
 * Every outcome message is built from fixed text, the API name, the variable or
 * key name, the status and issue paths only. No header value, request URL or
 * body text is kept. The client never retries.
 */
import type { z } from "zod";
import { getByPath } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";
import {
  retryAfterUntil,
  type LimiterClock,
  type LiteratureApi,
  type RateLimiter,
} from "./rate-limiter";

export type FetchFn = (
  input: URL,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

export interface HttpEnv {
  /** Reads one environment variable; real: process.env. */
  get(name: string): string | undefined;
}

export type HttpErrorCode =
  | "invalid_argument"
  | "base_url_unset"
  | "timeout"
  | "network"
  | "http_status"
  | "rate_limited"
  | "invalid_body";

export type HttpOutcome<T> =
  | { kind: "ok"; status: number; body: T }
  | { kind: "not_found"; status: number }
  | {
      kind: "error";
      status: number | null;
      code: HttpErrorCode;
      message: string;
    };

export type BaseUrlVariable =
  | "OPENALEX_API_URL"
  | "CROSSREF_API_URL"
  | "SEMANTIC_SCHOLAR_API_URL";

function errorOutcome(
  status: number | null,
  code: HttpErrorCode,
  message: string,
): {
  kind: "error";
  status: number | null;
  code: HttpErrorCode;
  message: string;
} {
  return { kind: "error", status, code, message };
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    ((error as { name: unknown }).name === "TimeoutError" ||
      (error as { name: unknown }).name === "AbortError")
  );
}

/**
 * True when the segment is "." or "..", also in percent-encoded form (%2e,
 * case-insensitive). `new URL` collapses these segments (WHATWG), which would
 * send the request to a different path.
 */
function isDotSegment(segment: string): boolean {
  const normalized = segment.replace(/%2e/gi, ".");
  return normalized === "." || normalized === "..";
}

export class HttpClient {
  private readonly api: LiteratureApi;
  private readonly baseUrlVariable: BaseUrlVariable;
  private readonly fetchFn: FetchFn;
  private readonly env: HttpEnv;
  private readonly limiter: RateLimiter;
  private readonly clock: LimiterClock;
  private readonly config: LoadOptions | undefined;

  constructor(args: {
    api: LiteratureApi;
    baseUrlVariable: BaseUrlVariable;
    fetch: FetchFn;
    env: HttpEnv;
    limiter: RateLimiter;
    clock: LimiterClock;
    config?: LoadOptions;
  }) {
    this.api = args.api;
    this.baseUrlVariable = args.baseUrlVariable;
    this.fetchFn = args.fetch;
    this.env = args.env;
    this.limiter = args.limiter;
    this.clock = args.clock;
    this.config = args.config;
  }

  /** `pathSegments` are encoded with encodeURIComponent; `query` is set through URLSearchParams. */
  async getJson<S extends z.ZodType>(args: {
    pathSegments: readonly string[];
    query: Readonly<Record<string, string>>;
    headers?: Readonly<Record<string, string>>;
    schema: S;
    notFoundOn404: boolean;
  }): Promise<HttpOutcome<z.output<S>>> {
    // Checked first: no config read and no request for a dot segment.
    if (args.pathSegments.some(isDotSegment)) {
      return errorOutcome(
        null,
        "invalid_argument",
        'A path argument is "." or ".." and cannot be sent as one path segment.',
      );
    }

    const base = this.env.get(this.baseUrlVariable);
    if (base === undefined || base === "") {
      return errorOutcome(
        null,
        "base_url_unset",
        `Environment variable ${this.baseUrlVariable} is not set.`,
      );
    }

    const timeoutKey = `literature_tools.${this.api}.timeout_seconds`;
    // Throws ConfigError naming the key when the owner has not decided it.
    const timeoutSeconds = getByPath("runtime", timeoutKey, this.config);
    if (typeof timeoutSeconds !== "number") {
      throw new TypeError(`Config key ${timeoutKey} is not a number.`);
    }

    const intervalKey = `literature_tools.${this.api}.min_interval_seconds`;
    // Read on every call so a config change applies at the next call; throws
    // ConfigError naming the key when null. No fallback.
    const intervalSeconds = getByPath("runtime", intervalKey, this.config);
    if (typeof intervalSeconds !== "number") {
      throw new TypeError(`Config key ${intervalKey} is not a number.`);
    }

    let url: URL;
    try {
      const path = args.pathSegments.map(encodeURIComponent).join("/");
      // A base path without a trailing slash would drop its last segment.
      const baseWithSlash = base.endsWith("/") ? base : `${base}/`;
      url = new URL(path, baseWithSlash);
      for (const [key, value] of Object.entries(args.query)) {
        url.searchParams.set(key, value);
      }
    } catch {
      return errorOutcome(
        null,
        "base_url_unset",
        `Environment variable ${this.baseUrlVariable} is not a valid URL.`,
      );
    }

    // The limiter waits for its turn, records the start, then runs the request.
    // Fetch failures are turned into outcomes inside the request so a limiter
    // error (invalid interval) is not mistaken for a network failure.
    const sent = await this.limiter.schedule(
      intervalSeconds,
      async (): Promise<
        { response: Response } | { failure: HttpOutcome<never> }
      > => {
        try {
          const response = await this.fetchFn(url, {
            headers: { ...(args.headers ?? {}) },
            signal: AbortSignal.timeout(timeoutSeconds * 1000),
          });
          return { response };
        } catch (error) {
          if (isAbort(error)) {
            return {
              failure: errorOutcome(
                null,
                "timeout",
                `The ${this.api} request exceeded ${timeoutKey}.`,
              ),
            };
          }
          return {
            failure: errorOutcome(
              null,
              "network",
              `The ${this.api} request failed before a response arrived.`,
            ),
          };
        }
      },
    );
    if ("failure" in sent) return sent.failure;
    const response = sent.response;

    const status = response.status;
    if (status === 404 && args.notFoundOn404) {
      return { kind: "not_found", status };
    }
    if (status === 429) {
      const until = retryAfterUntil(
        response.headers.get("retry-after"),
        this.clock.nowMs(),
      );
      if (until !== null) this.limiter.block(until);
      return errorOutcome(
        status,
        "rate_limited",
        `The ${this.api} API answered with status 429.`,
      );
    }
    if (status !== 200) {
      return errorOutcome(
        status,
        "http_status",
        `The ${this.api} API answered with status ${status}.`,
      );
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      if (isAbort(error)) {
        return errorOutcome(
          status,
          "timeout",
          `The ${this.api} request exceeded ${timeoutKey}.`,
        );
      }
      return errorOutcome(
        status,
        "invalid_body",
        `The ${this.api} response body is not valid JSON.`,
      );
    }

    const parsed = args.schema.safeParse(json);
    if (!parsed.success) {
      const issuePath = parsed.error.issues[0]?.path.join(".") ?? "";
      return errorOutcome(
        status,
        "invalid_body",
        `The ${this.api} response body does not match the expected shape at "${issuePath === "" ? "(root)" : issuePath}".`,
      );
    }
    return { kind: "ok", status, body: parsed.data };
  }
}
