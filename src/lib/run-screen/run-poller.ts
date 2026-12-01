// Pure poll loop for the run page. No directive: client-safe, no React.
// The caller decides whether to start (shouldStopPolling(initialStatus)).
import { shouldStopPolling, type PollResult } from "./view";

export type PollOutcome = PollResult | { kind: "error" };

export type PollLoopDeps = {
  /** fetch + parse; any throw or non-OK maps to { kind: "error" }. */
  poll: () => Promise<PollOutcome>;
  /** Returns a cancel function. */
  schedule: (fn: () => void, ms: number) => () => void;
  intervalMs: number;
  onOutcome: (o: PollOutcome) => void;
};

export function createPollLoop(deps: PollLoopDeps): { start(): void; stop(): void } {
  let stopped = false;
  let started = false;
  let cancel: (() => void) | null = null;

  function scheduleNext(): void {
    if (stopped) return;
    cancel = deps.schedule(() => {
      cancel = null;
      void runPoll();
    }, deps.intervalMs);
  }

  async function runPoll(): Promise<void> {
    if (stopped) return;
    let outcome: PollOutcome;
    try {
      outcome = await deps.poll();
    } catch {
      outcome = { kind: "error" };
    }
    if (stopped) return; // late response after stop()

    switch (outcome.kind) {
      case "view":
        deps.onOutcome(outcome);
        if (shouldStopPolling(outcome.view.status)) {
          stop();
        } else {
          scheduleNext();
        }
        return;
      case "not_found":
      case "reload":
        stop();
        deps.onOutcome(outcome);
        return;
      case "error":
        deps.onOutcome(outcome);
        scheduleNext();
        return;
    }
  }

  function stop(): void {
    stopped = true;
    if (cancel) {
      cancel();
      cancel = null;
    }
  }

  return {
    start(): void {
      if (stopped || started) return;
      started = true;
      scheduleNext();
    },
    stop,
  };
}
