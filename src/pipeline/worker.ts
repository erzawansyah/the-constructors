/**
 * Pipeline worker: polls for queued runs, claims one, advances it with
 * `runClaimedRun` and keeps its heartbeat (pipeline-skeleton design, "Worker").
 *
 * Plain Node. This file and its imports never use `server-only`, `admin.ts`,
 * `src/lib/copy/copy.ts` or `surface-config-error.ts`. Worker-level `worker.*`
 * config keys are read here and are not recorded on any run.
 *
 * Entry detection: the file runs `main()` only when executed as the entry
 * script. Under `tsx` a `.ts` file in a package without `"type": "module"`
 * is compiled to CommonJS, so `require.main === module` is true for
 * `npm run worker` and false when vitest imports the file (vitest runs ESM,
 * where `require` and `module` are undefined; the typeof guards cover that).
 */
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";

import { ConfigError, invalidValueError } from "@/lib/config/errors";
import { get } from "@/lib/config/get";
import type { LoadOptions } from "@/lib/config/paths";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

import { claimNextRun, loadClaimedRun, sweepStaleRuns } from "./claim";
import { runClaimedRun, type ClaimedRun, type StageRunners } from "./orchestrator";
import { createStageRunners, type PipelineClient } from "./traceability";

const RUNTIME_FILE_NAME = "pipeline-runtime.yaml";

export interface WorkerSettings {
  pollIntervalSeconds: number;
  heartbeatIntervalSeconds: number;
  heartbeatTimeoutSeconds: number;
  shutdownGraceSeconds: number;
}

/**
 * Reads the four `worker.*` keys. Throws ConfigError for a null key, and a
 * ConfigError naming both keys when the heartbeat interval is not smaller
 * than the heartbeat timeout.
 */
export function readWorkerSettings(loadOptions?: LoadOptions): WorkerSettings {
  const settings: WorkerSettings = {
    pollIntervalSeconds: get("runtime", "worker.poll_interval_seconds", loadOptions),
    heartbeatIntervalSeconds: get(
      "runtime",
      "worker.heartbeat_interval_seconds",
      loadOptions,
    ),
    heartbeatTimeoutSeconds: get(
      "runtime",
      "worker.heartbeat_timeout_seconds",
      loadOptions,
    ),
    shutdownGraceSeconds: get("runtime", "worker.shutdown_grace_seconds", loadOptions),
  };
  if (settings.heartbeatIntervalSeconds >= settings.heartbeatTimeoutSeconds) {
    throw invalidValueError(
      "worker.heartbeat_interval_seconds",
      RUNTIME_FILE_NAME,
      "must be smaller than worker.heartbeat_timeout_seconds",
    );
  }
  return settings;
}

export interface WorkerOptions {
  client: PipelineClient;
  workerId: string;
  loadOptions?: LoadOptions;
  /** Test seam: builds the runners of a claimed run. */
  createRunners?: (runId: string) => StageRunners;
  /** Test seam: runs a claimed run. Defaults to `runClaimedRun`. */
  run?: typeof runClaimedRun;
  log?: (message: string) => void;
}

export type PollResult = "idle" | "ran";

export interface Worker {
  /** Sweeps stale runs, claims one run and runs it. */
  pollOnce(shutdown?: AbortSignal): Promise<PollResult>;
  /** Polls until `signal` aborts; resolves after the current run has ended. */
  runLoop(signal: AbortSignal): Promise<void>;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createWorker(options: WorkerOptions): Worker {
  const { client, workerId, loadOptions } = options;
  const log = options.log ?? ((m: string) => console.log(m));
  const run = options.run ?? runClaimedRun;
  const makeRunners =
    options.createRunners ??
    ((runId: string) => createStageRunners(client, runId, workerId));

  async function execute(
    claimed: ClaimedRun,
    settings: WorkerSettings,
    shutdown: AbortSignal | undefined,
  ): Promise<void> {
    const runners = makeRunners(claimed.runId);
    const stageAbort = new AbortController();

    // Heartbeat while the run executes. A lost run aborts the in-flight stage.
    // seconds to milliseconds is a unit conversion, not a config value
    const ticker = setInterval(() => {
      runners.heartbeat().then(
        (result) => {
          if (result === "lost_run") stageAbort.abort();
        },
        (err: unknown) => {
          log(`Heartbeat failed for run ${claimed.runId}: ${String(err)}`);
        },
      );
    }, settings.heartbeatIntervalSeconds * 1000);

    // On shutdown the current stage gets the grace period, then it is aborted
    // and the orchestrator calls abandon_run.
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const onShutdown = () => {
      graceTimer = setTimeout(
        () => stageAbort.abort(),
        settings.shutdownGraceSeconds * 1000,
      );
    };
    if (shutdown?.aborted) onShutdown();
    else shutdown?.addEventListener("abort", onShutdown, { once: true });

    try {
      await run(claimed, runners, stageAbort.signal);
    } finally {
      clearInterval(ticker);
      if (graceTimer !== undefined) clearTimeout(graceTimer);
      shutdown?.removeEventListener("abort", onShutdown);
    }
  }

  async function pollOnce(shutdown?: AbortSignal): Promise<PollResult> {
    const settings = readWorkerSettings(loadOptions);
    if (shutdown?.aborted) return "idle";
    const swept = await sweepStaleRuns(client, settings.heartbeatTimeoutSeconds);
    if (swept.length > 0) log(`Swept ${swept.length} stale run(s).`);
    if (shutdown?.aborted) return "idle";
    const runId = await claimNextRun(client, workerId);
    if (runId === null) return "idle";
    log(`Claimed run ${runId}.`);
    const claimed = await loadClaimedRun(client, runId, loadOptions);
    await execute(claimed, settings, shutdown);
    return "ran";
  }

  async function runLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      let result: PollResult = "idle";
      try {
        result = await pollOnce(signal);
      } catch (err) {
        if (err instanceof ConfigError) throw err; // the owner must act
        log(`Poll failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (result === "idle" && !signal.aborted) {
        const { pollIntervalSeconds } = readWorkerSettings(loadOptions);
        await sleep(pollIntervalSeconds * 1000, signal);
      }
    }
  }

  return { pollOnce, runLoop };
}

/** Anything with `on` / `off` for signals; `process` by default. */
export type SignalSource = Pick<NodeJS.Process, "on" | "off">;

/**
 * One shared handler for SIGTERM and SIGINT (Ctrl+C on Windows sends SIGINT
 * only). Aborts `controller` once; returns a function that removes the handler.
 */
export function installShutdownHandlers(
  controller: AbortController,
  source: SignalSource = process,
): () => void {
  const handler = () => controller.abort();
  source.on("SIGTERM", handler);
  source.on("SIGINT", handler);
  return () => {
    source.off("SIGTERM", handler);
    source.off("SIGINT", handler);
  };
}

export interface MainOptions {
  env?: Readonly<Record<string, string | undefined>>;
  signalSource?: SignalSource;
  /** Test seam; defaults to the Service_Role_Client. */
  client?: PipelineClient;
  loadOptions?: LoadOptions;
  /** Test seam: aborting it behaves like a signal. */
  shutdown?: AbortController;
  log?: (message: string) => void;
  errorLog?: (message: string) => void;
}

/** Runs the worker; resolves with the process exit code. */
export async function main(options: MainOptions = {}): Promise<number> {
  const env = options.env ?? process.env;
  const errorLog = options.errorLog ?? ((m: string) => console.error(m));

  for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"]) {
    if (!env[name]) {
      errorLog(`Missing environment variable ${name}. Set it in .env.local or the environment.`);
      return 1;
    }
  }

  try {
    readWorkerSettings(options.loadOptions);
    const client = options.client ?? createServiceRoleClient();
    const workerId = `${hostname()}-${process.pid}-${randomBytes(4).toString("hex")}`;
    const controller = options.shutdown ?? new AbortController();
    const dispose = installShutdownHandlers(controller, options.signalSource);
    try {
      const worker = createWorker({
        client,
        workerId,
        ...(options.loadOptions !== undefined ? { loadOptions: options.loadOptions } : {}),
        ...(options.log !== undefined ? { log: options.log } : {}),
      });
      await worker.runLoop(controller.signal);
    } finally {
      dispose();
    }
    return 0;
  } catch (err) {
    errorLog(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  main().then((code) => process.exit(code));
}
