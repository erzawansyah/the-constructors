/**
 * Unit tests for the worker (`createWorker`, `readWorkerSettings`, `main`).
 * The client is a fake; stages are replaced by fakes in the registry. Every
 * config value is TEST ONLY and lives in a temporary copy of the committed
 * config directory; no committed file is modified. Signals are delivered
 * in-process through an injected EventEmitter source, never as OS signals.
 */
import fs from "node:fs";
import { EventEmitter } from "node:events";

import YAML from "yaml";
import { z } from "zod";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { ConfigError } from "@/lib/config/errors";
import { clearConfigCache } from "@/lib/config/loader";
import {
  configFilePath,
  copyCommittedConfig,
  removeDir,
} from "@/lib/config/__tests__/fixtures";

import type { StageImplementation } from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import type { PipelineClient } from "../traceability";
import {
  createWorker,
  installShutdownHandlers,
  main,
  readWorkerSettings,
  type SignalSource,
} from "../worker";

const originals = { ...STAGE_REGISTRY };
const registry = STAGE_REGISTRY as unknown as Record<StageName, StageImplementation>;
const dirs: string[] = [];

afterEach(() => {
  Object.assign(registry, originals);
  clearConfigCache();
  for (const d of dirs.splice(0)) removeDir(d);
});
afterAll(() => {
  Object.assign(registry, originals);
});

type RuntimeValues = Partial<Record<string, number | null>>;

// TEST ONLY values (seconds); small so the tests are fast.
const DEFAULTS: Record<string, number> = {
  "worker.poll_interval_seconds": 0.01,
  "worker.heartbeat_interval_seconds": 0.02,
  "worker.heartbeat_timeout_seconds": 1,
  "worker.shutdown_grace_seconds": 0.05,
  "stages.max_attempts": 1,
  "stages.attempt_timeout_seconds": 30,
};

function makeConfigDir(overrides: RuntimeValues = {}): string {
  const dir = copyCommittedConfig();
  dirs.push(dir);
  const p = configFilePath(dir, "runtime");
  const doc = YAML.parseDocument(fs.readFileSync(p, "utf8"));
  const all = { ...DEFAULTS, ...overrides };
  for (const [key, value] of Object.entries(all)) doc.setIn(key.split("."), value);
  fs.writeFileSync(p, String(doc), "utf8");
  return dir;
}

interface FakeOptions {
  claims?: Array<string | null>;
  heartbeatRows?: unknown[];
}

function fakeClient(opts: FakeOptions = {}) {
  const calls: string[] = [];
  const claims = [...(opts.claims ?? [])];
  const heartbeatRows = opts.heartbeatRows ?? [{ run_id: "r" }];
  const client = {
    rpc(name: string) {
      calls.push(name);
      let data: unknown = true;
      if (name === "claim_next_run") data = claims.length > 0 ? claims.shift() : null;
      else if (name === "sweep_stale_runs") data = [];
      else if (name === "start_attempt") data = `TEST ONLY attempt ${calls.length}`;
      return Promise.resolve({ data, error: null });
    },
    from(table: string) {
      let isUpdate = false;
      const b: Record<string, unknown> = {
        select: () => b,
        update: () => {
          isUpdate = true;
          return b;
        },
        eq: () => b,
        order: () => b,
        single: () => {
          if (table === "pipeline_runs") {
            return Promise.resolve({
              data: {
                id: "r",
                creator_role: "scientist",
                request_text: "TEST ONLY request",
                resume_state: null,
                config_snapshot: null,
              },
              error: null,
            });
          }
          return Promise.resolve({ data: { cancel_requested: false }, error: null });
        },
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve({
            data: table === "worker_state" && isUpdate ? heartbeatRows : [],
            error: null,
          }).then(res, rej),
      };
      return b;
    },
  } as unknown as PipelineClient;
  return { client, calls };
}

/** Fake stages: every slot completes at once, except `first`. */
function installStages(first: () => Promise<unknown>, onFirstStart: () => void = () => {}) {
  for (const name of STAGE_ORDER) {
    registry[name] = {
      name,
      inputSchema: z.unknown(),
      outputSchema: z.unknown(),
      modelKey: null,
      isStub: true,
      async run() {
        if (name === STAGE_ORDER[0]) {
          onFirstStart();
          return first();
        }
        return { kind: "completed", output: {} };
      },
    } as StageImplementation;
  }
}

async function waitFor(cond: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("TEST ONLY waitFor timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("main environment and settings checks", () => {
  it.each(["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"])(
    "exits non-zero naming missing %s",
    async (missing) => {
      const env: Record<string, string> = {
        NEXT_PUBLIC_SUPABASE_URL: "TEST ONLY url",
        SUPABASE_SECRET_KEY: "TEST ONLY key",
      };
      delete env[missing];
      const errors: string[] = [];
      const code = await main({ env, errorLog: (m) => errors.push(m) });
      expect(code).not.toBe(0);
      expect(errors.join("\n")).toContain(missing);
    },
  );

  it("exits non-zero with the config message when a worker key is null", async () => {
    const errors: string[] = [];
    const code = await main({
      env: { NEXT_PUBLIC_SUPABASE_URL: "TEST ONLY", SUPABASE_SECRET_KEY: "TEST ONLY" },
      client: fakeClient().client,
      loadOptions: { configDir: makeConfigDir({ "worker.poll_interval_seconds": null }) },
      errorLog: (m) => errors.push(m),
    });
    expect(code).not.toBe(0);
    expect(errors.join("\n")).toContain("worker.poll_interval_seconds");
  });

  it("exits 0 after a signal arrives through the injected source", async () => {
    const source = new EventEmitter();
    const { client, calls } = fakeClient();
    const done = main({
      env: { NEXT_PUBLIC_SUPABASE_URL: "TEST ONLY", SUPABASE_SECRET_KEY: "TEST ONLY" },
      client,
      loadOptions: { configDir: makeConfigDir() },
      signalSource: source as unknown as SignalSource,
      log: () => {},
    });
    await waitFor(() => calls.includes("claim_next_run"));
    source.emit("SIGTERM");
    expect(await done).toBe(0);
    expect(source.listenerCount("SIGTERM")).toBe(0);
    expect(source.listenerCount("SIGINT")).toBe(0);
  });
});

describe("readWorkerSettings", () => {
  it("reads the four worker keys", () => {
    expect(readWorkerSettings({ configDir: makeConfigDir() })).toEqual({
      pollIntervalSeconds: DEFAULTS["worker.poll_interval_seconds"],
      heartbeatIntervalSeconds: DEFAULTS["worker.heartbeat_interval_seconds"],
      heartbeatTimeoutSeconds: DEFAULTS["worker.heartbeat_timeout_seconds"],
      shutdownGraceSeconds: DEFAULTS["worker.shutdown_grace_seconds"],
    });
  });

  it.each([
    { interval: 2, timeout: 2 },
    { interval: 3, timeout: 2 },
  ])("rejects interval $interval not below timeout $timeout, naming both keys", (v) => {
    const configDir = makeConfigDir({
      "worker.heartbeat_interval_seconds": v.interval,
      "worker.heartbeat_timeout_seconds": v.timeout,
    });
    let caught: unknown;
    try {
      readWorkerSettings({ configDir });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const err = caught as ConfigError;
    expect(err.message).toContain("worker.heartbeat_interval_seconds");
    expect(err.message).toContain("worker.heartbeat_timeout_seconds");
  });

  it.each([
    "worker.poll_interval_seconds",
    "worker.heartbeat_interval_seconds",
    "worker.heartbeat_timeout_seconds",
    "worker.shutdown_grace_seconds",
  ])("throws ConfigError (unset) for null %s", (key) => {
    const configDir = makeConfigDir({ [key]: null });
    let caught: unknown;
    try {
      readWorkerSettings({ configDir });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    expect((caught as ConfigError).reason).toBe("unset");
    expect((caught as ConfigError).key).toBe(key);
  });
});

describe("pollOnce", () => {
  it("sweeps before claiming and returns idle when nothing is queued", async () => {
    const { client, calls } = fakeClient({ claims: [null] });
    const worker = createWorker({
      client,
      workerId: "TEST ONLY worker",
      loadOptions: { configDir: makeConfigDir() },
      log: () => {},
    });
    expect(await worker.pollOnce()).toBe("idle");
    expect(calls).toEqual(["sweep_stale_runs", "claim_next_run"]);
  });

  it("runs a claimed run to success", async () => {
    installStages(async () => ({ kind: "completed", output: {} }));
    const { client, calls } = fakeClient({ claims: ["r"] });
    const worker = createWorker({
      client,
      workerId: "TEST ONLY worker",
      loadOptions: { configDir: makeConfigDir() },
      log: () => {},
    });
    expect(await worker.pollOnce()).toBe("ran");
    expect(calls.indexOf("sweep_stale_runs")).toBeLessThan(calls.indexOf("claim_next_run"));
    expect(calls).toContain("finish_run");
    expect(calls).not.toContain("abandon_run");
  });
});

describe.each(["SIGTERM", "SIGINT"] as const)("shutdown on %s", (sig) => {
  it("abandons a stage that outlasts the grace and claims nothing further", async () => {
    let started = false;
    installStages(
      () => new Promise(() => {}), // never finishes
      () => {
        started = true;
      },
    );
    const { client, calls } = fakeClient({ claims: ["r", "r2"] });
    const source = new EventEmitter();
    const controller = new AbortController();
    const dispose = installShutdownHandlers(controller, source as unknown as SignalSource);
    const worker = createWorker({
      client,
      workerId: "TEST ONLY worker",
      loadOptions: { configDir: makeConfigDir() },
      log: () => {},
    });
    const polling = worker.pollOnce(controller.signal);
    await waitFor(() => started);
    source.emit(sig);
    expect(await polling).toBe("ran");
    expect(calls.filter((c) => c === "abandon_run")).toHaveLength(1);
    expect(calls).not.toContain("finish_run");

    const claimsBefore = calls.filter((c) => c === "claim_next_run").length;
    expect(await worker.pollOnce(controller.signal)).toBe("idle");
    await worker.runLoop(controller.signal);
    expect(calls.filter((c) => c === "claim_next_run")).toHaveLength(claimsBefore);
    dispose();
    expect(source.listenerCount(sig)).toBe(0);
  });

  it("lets a stage that finishes within the grace end normally", async () => {
    let started = false;
    let release: () => void = () => {};
    installStages(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ kind: "completed", output: {} });
        }),
      () => {
        started = true;
      },
    );
    const { client, calls } = fakeClient({ claims: ["r"] });
    const source = new EventEmitter();
    const controller = new AbortController();
    const dispose = installShutdownHandlers(controller, source as unknown as SignalSource);
    const worker = createWorker({
      client,
      workerId: "TEST ONLY worker",
      loadOptions: { configDir: makeConfigDir({ "worker.shutdown_grace_seconds": 5 }) },
      log: () => {},
    });
    const polling = worker.pollOnce(controller.signal);
    await waitFor(() => started);
    source.emit(sig);
    await sleepMs(30);
    release();
    expect(await polling).toBe("ran");
    expect(calls).toContain("finish_run");
    expect(calls).not.toContain("abandon_run");
    dispose();
  });
});

describe("lost_run heartbeat", () => {
  it("aborts the stage and the next poll proceeds", async () => {
    let started = false;
    installStages(
      () => new Promise(() => {}),
      () => {
        started = true;
      },
    );
    const { client, calls } = fakeClient({ claims: ["r", null], heartbeatRows: [] });
    const worker = createWorker({
      client,
      workerId: "TEST ONLY worker",
      loadOptions: { configDir: makeConfigDir() },
      log: () => {},
    });
    expect(await worker.pollOnce()).toBe("ran");
    expect(started).toBe(true);
    expect(calls).not.toContain("finish_run");
    expect(await worker.pollOnce()).toBe("idle");
    expect(calls.filter((c) => c === "claim_next_run")).toHaveLength(2);
  });
});
