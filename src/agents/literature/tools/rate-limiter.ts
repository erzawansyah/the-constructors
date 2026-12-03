/**
 * Per-API rate limiter for the Literature_Tools (literature-agent Requirements 1.6, 2.8, 2.9, 2.17).
 *
 * The caller passes the minimum interval on every call (read from
 * `literature_tools.<api>.min_interval_seconds` through the config loader), so this
 * module holds no psychometric or tool value. Seconds-to-milliseconds is a unit conversion.
 */

export type LiteratureApi = "openalex" | "crossref" | "semantic_scholar";

export interface LimiterState {
  /** Start of the previous request to the API. */
  readonly lastStartMs: number | null;
  /** From a 429 Retry-After. */
  readonly blockedUntilMs: number | null;
}

/** Pure: earliest start time not before `nowMs`, `lastStartMs + intervalMs` and `blockedUntilMs`. */
export function planStart(
  state: LimiterState,
  nowMs: number,
  intervalMs: number,
): number {
  let start = nowMs;
  if (state.lastStartMs !== null) {
    start = Math.max(start, state.lastStartMs + intervalMs);
  }
  if (state.blockedUntilMs !== null) {
    start = Math.max(start, state.blockedUntilMs);
  }
  return start;
}

/**
 * Parses a Retry-After header as delta seconds or an HTTP-date.
 * Returns the absolute time in ms, or null when absent or unparsable.
 */
export function retryAfterUntil(
  header: string | null,
  nowMs: number,
): number | null {
  if (header === null) return null;
  const value = header.trim();
  if (value === "") return null;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? nowMs + seconds * 1000 : null;
  }
  // An HTTP-date always contains letters (day or month name).
  if (!/[A-Za-z]/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface LimiterClock {
  nowMs(): number;
  sleep(ms: number): Promise<void>;
}

export class RateLimiter {
  private state: LimiterState = { lastStartMs: null, blockedUntilMs: null };
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly clock: LimiterClock) {}

  /**
   * Waits for its turn, records the start, then runs `request`.
   * Waiting callers are queued per instance, so starts never overlap the interval.
   */
  schedule<T>(intervalSeconds: number, request: () => Promise<T>): Promise<T> {
    if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
      return Promise.reject(
        new RangeError(
          `Rate limiter interval must be a positive number of seconds, got ${String(intervalSeconds)}.`,
        ),
      );
    }
    const intervalMs = intervalSeconds * 1000;
    const turn = this.tail.then(() => this.waitAndStart(intervalMs));
    // The queue only covers the wait and the start; a failed wait must not block later callers.
    this.tail = turn.catch(() => undefined);
    return turn.then(() => request());
  }

  /** Records a 429 Retry-After; the latest block never shortens an earlier one. */
  block(untilMs: number): void {
    const current = this.state.blockedUntilMs;
    this.state = {
      ...this.state,
      blockedUntilMs: current === null ? untilMs : Math.max(current, untilMs),
    };
  }

  private async waitAndStart(intervalMs: number): Promise<void> {
    for (;;) {
      const now = this.clock.nowMs();
      const start = planStart(this.state, now, intervalMs);
      if (start <= now) {
        this.state = { ...this.state, lastStartMs: now };
        return;
      }
      // Re-plan after sleeping: a block may have been recorded meanwhile.
      await this.clock.sleep(start - now);
    }
  }
}

const systemClock: LimiterClock = {
  nowMs: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const limiters = new Map<LiteratureApi, RateLimiter>();

/** Process-level limiter per API (Requirement 1.6). Created lazily; no work at import time. */
export function limiterFor(api: LiteratureApi): RateLimiter {
  let limiter = limiters.get(api);
  if (limiter === undefined) {
    limiter = new RateLimiter(systemClock);
    limiters.set(api, limiter);
  }
  return limiter;
}

/** Test code only; a source-scan case fails if a non-test file calls it. */
export function resetLimitersForTests(): void {
  limiters.clear();
}
