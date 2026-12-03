/**
 * Property test for the Rate_Limiter (literature-agent, design "Rate_Limiter").
 *
 * Validates Requirements 2.8, 2.9, 2.17.
 *
 * fast-check names used (fc.assert, fc.asyncProperty, fc.array, fc.record,
 * fc.integer, fc.constantFrom, fc.oneof, fc.constant) were checked against the
 * installed fast-check 4.11.0 node_modules/fast-check/lib/fast-check.d.ts.
 *
 * All values are TEST ONLY. Seed: fixed at 20260101 (TEST ONLY), the seed of the
 * existing property tests. Intervals are whole or half seconds and times are whole
 * milliseconds, so every sum is exact in floating point and no tolerance is needed.
 * The clock is fake and virtual: no real timer and no network call.
 */
import fc from "fast-check";
import { beforeEach, describe, it } from "vitest";

import {
  RateLimiter,
  resetLimitersForTests,
  type LimiterClock,
} from "../tools/rate-limiter";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

type Event =
  | { kind: "call"; at: number; intervalSeconds: number }
  | { kind: "block"; at: number; deltaMs: number };

const intervalArb = fc.integer({ min: 1, max: 40 }).map((n) => n / 2); // TEST ONLY, 0.5 s to 20 s
const atArb = fc.integer({ min: 0, max: 30_000 }); // TEST ONLY, arrival in ms

const eventArb: fc.Arbitrary<Event> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("call" as const), at: atArb, intervalSeconds: intervalArb }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("block" as const), at: atArb, deltaMs: fc.integer({ min: 0, max: 60_000 }) }) },
);

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface Sleeper {
  at: number;
  resolve: () => void;
}

class FakeClock implements LimiterClock {
  now = 0;
  sleepers: Sleeper[] = [];
  nowMs(): number {
    return this.now;
  }
  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.sleepers.push({ at: this.now + ms, resolve });
    });
  }
  nextWake(): number | null {
    return this.sleepers.length === 0 ? null : Math.min(...this.sleepers.map((s) => s.at));
  }
  wakeUpTo(time: number): void {
    const due = this.sleepers.filter((s) => s.at <= time);
    this.sleepers = this.sleepers.filter((s) => s.at > time);
    for (const s of due) s.resolve();
  }
}

type LogEntry =
  | { kind: "start"; callIndex: number; at: number }
  | { kind: "block"; until: number };

async function simulate(events: Event[]) {
  const clock = new FakeClock();
  const limiter = new RateLimiter(clock);
  const log: LogEntry[] = [];
  const calls: { arrival: number; intervalSeconds: number }[] = [];
  const done: Promise<unknown>[] = [];
  const ordered = [...events].sort((a, b) => a.at - b.at); // stable

  let i = 0;
  for (;;) {
    await flush();
    const wake = clock.nextWake();
    const event = i < ordered.length ? ordered[i] : undefined;
    if (event === undefined && wake === null) break;
    if (event !== undefined && (wake === null || event.at <= wake)) {
      clock.now = Math.max(clock.now, event.at);
      i += 1;
      if (event.kind === "call") {
        const callIndex = calls.length;
        calls.push({ arrival: clock.now, intervalSeconds: event.intervalSeconds });
        done.push(
          limiter.schedule(event.intervalSeconds, async () => {
            log.push({ kind: "start", callIndex, at: clock.now });
          }),
        );
      } else {
        const until = clock.now + event.deltaMs;
        limiter.block(until);
        log.push({ kind: "block", until });
      }
    } else if (wake !== null) {
      clock.now = Math.max(clock.now, wake);
      clock.wakeUpTo(clock.now);
    }
  }
  await Promise.all(done);
  return { log, calls };
}

describe("Rate_Limiter", () => {
  beforeEach(() => {
    resetLimitersForTests();
  });

  // Feature: literature-agent, Property 1: The Rate_Limiter keeps request starts apart
  it("keeps request starts apart, in call order, and after every 429 block", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(eventArb, { minLength: 1, maxLength: 25 }), async (events) => {
        const { log, calls } = await simulate(events);
        const starts = log.filter((e): e is Extract<LogEntry, { kind: "start" }> => e.kind === "start");

        // Every caller starts exactly once, in the order the callers arrived.
        if (starts.length !== calls.length) throw new Error(`expected ${calls.length} starts, got ${starts.length}`);
        starts.forEach((s, n) => {
          if (s.callIndex !== n) throw new Error(`start ${n} belongs to call ${s.callIndex}`);
          const call = calls[s.callIndex];
          if (s.at < call.arrival) throw new Error(`call ${n} started at ${s.at} before arrival ${call.arrival}`);
          if (n > 0) {
            const gap = s.at - starts[n - 1].at;
            const intervalMs = call.intervalSeconds * 1000;
            if (gap < intervalMs) throw new Error(`call ${n}: gap ${gap} ms is below interval ${intervalMs} ms`);
          }
        });

        // No request starts before the latest block recorded ahead of it.
        let blockedUntil = -Infinity;
        for (const entry of log) {
          if (entry.kind === "block") blockedUntil = Math.max(blockedUntil, entry.until);
          else if (entry.at < blockedUntil) {
            throw new Error(`call ${entry.callIndex} started at ${entry.at} before block until ${blockedUntil}`);
          }
        }
      }),
      { numRuns: NUM_RUNS, seed: SEED, verbose: true },
    );
  });
});
