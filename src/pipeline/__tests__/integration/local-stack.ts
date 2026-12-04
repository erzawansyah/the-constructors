/**
 * Harness for the pipeline integration tests (task 11.1).
 *
 * The local Supabase stack must be running (`npx supabase start`) and reset
 * beforehand (`npx supabase db reset`, run by a checkpoint task or by the
 * owner, never by a test). Config comes from a temporary `TEST ONLY`
 * directory; `app-config/` is only read, never written.
 *
 * Importing this module loads `.env.local` (when present) without overriding
 * variables already set in the environment, then validates the stack.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const WORKSPACE_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMMITTED_CONFIG_DIR = path.join(WORKSPACE_ROOT, "app-config");
const ENV_FILE = path.join(WORKSPACE_ROOT, ".env.local");

// `process.loadEnvFile` keeps variables that are already set.
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const REQUIRED_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

export interface LocalStackEnv {
  url: string;
  publishableKey: string;
  secretKey: string;
}

/** Reads and validates the environment. Throws (never skips) on a missing variable or a non-local URL. */
export function readLocalStackEnv(): LocalStackEnv {
  const missing = REQUIRED_VARS.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Integration tests need these environment variables: ${missing.join(", ")}. ` +
        "Point them at the local stack (see `npx supabase status`) in .env.local or the shell.",
    );
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run integration tests against host '${host}': only 127.0.0.1 or localhost is allowed. ` +
        "Run `npx supabase start` and `npx supabase db reset`, then point " +
        "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY " +
        "at the local stack (`npx supabase status`).",
    );
  }
  return {
    url,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string,
    secretKey: process.env.SUPABASE_SECRET_KEY as string,
  };
}

/** Service-role client for the local stack (after the local-host check). */
export function createLocalServiceClient(): SupabaseClient {
  const env = readLocalStackEnv();
  return createClient(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface TestCreator {
  id: string;
  email: string;
  /** Client signed in as this Creator with the publishable key. */
  client: SupabaseClient;
}

/**
 * Creates a `TEST ONLY` Creator user through the local auth admin API and
 * signs it in. Each call uses a unique email, so tests never share users.
 */
export async function createTestCreator(
  label = "creator",
): Promise<TestCreator> {
  const env = readLocalStackEnv();
  const admin = createLocalServiceClient();
  const email = `test-only-${label}-${randomUUID()}@example.test`;
  const password = `TEST-ONLY-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw new Error(
      `Could not create TEST ONLY user: ${created.error?.message ?? "no user returned"}`,
    );
  }
  const client = createClient(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) {
    throw new Error(
      `Could not sign in TEST ONLY user: ${signedIn.error.message}`,
    );
  }
  return { id: created.data.user.id, email, client };
}

/** Deletes a `TEST ONLY` user created by `createTestCreator`. */
export async function deleteTestCreator(creator: TestCreator): Promise<void> {
  const admin = createLocalServiceClient();
  // pipeline_runs.creator_id and scales.creator_id do not cascade from auth.users.
  // Deleting the runs cascades to worker_state, stage_results, interrupts,
  // agent_decisions, dropped_items, agent_calls and the sim_* tables.
  const runs = await admin
    .from("pipeline_runs")
    .delete()
    .eq("creator_id", creator.id);
  if (runs.error)
    throw new Error(`Could not delete TEST ONLY runs: ${runs.error.message}`);
  const scales = await admin
    .from("scales")
    .delete()
    .eq("creator_id", creator.id);
  if (scales.error)
    throw new Error(
      `Could not delete TEST ONLY scales: ${scales.error.message}`,
    );
  const { error } = await admin.auth.admin.deleteUser(creator.id);
  if (error)
    throw new Error(`Could not delete TEST ONLY user: ${error.message}`);
}

/** The `pipeline-runtime.yaml` data a test chooses (all values `TEST ONLY`). */
export interface TestRuntimeConfig {
  worker: {
    poll_interval_seconds: number;
    heartbeat_interval_seconds: number;
    heartbeat_timeout_seconds: number;
    shutdown_grace_seconds: number;
  };
  stages: { max_attempts: number; attempt_timeout_seconds: number };
  runs: {
    max_active_per_creator: number;
    max_request_chars: number;
    max_answer_chars: number;
  };
  ui: { poll_interval_seconds: number };
}

/**
 * Adds the literature keys of `pipeline-runtime.yaml` (literature-agent).
 * All values are `TEST ONLY`, not owner decisions; the pipeline tests here
 * never call the literature tools.
 */
export function withLiteratureTestValues(runtime: TestRuntimeConfig) {
  const api = { timeout_seconds: 5, min_interval_seconds: 1 }; // TEST ONLY
  return {
    ...runtime,
    stages: {
      ...runtime.stages,
      literature_attempt_timeout_seconds: 20, // TEST ONLY
      // item-pool keys, TEST ONLY: the orchestrator reads them for these stages.
      item_writer_attempt_timeout_seconds: 20, // TEST ONLY
      language_reviewer_attempt_timeout_seconds: 20, // TEST ONLY
      // The orchestrator reads each stage's own timeout key before the stage
      // runs, stub or real, so every stage after the item stages needs one.
      content_panel_attempt_timeout_seconds: 20, // TEST ONLY
      structural_screening_attempt_timeout_seconds: 20, // TEST ONLY
      simulation_attempt_timeout_seconds: 20, // TEST ONLY
    },
    decisions: { max_concurrent: 2 }, // TEST ONLY
    literature_tools: {
      openalex: api,
      crossref: api,
      semantic_scholar: api,
      max_results_per_search: 5, // TEST ONLY
    },
  };
}

export interface TempConfigDir {
  dir: string;
  remove(): void;
}

/**
 * Writes a temporary `TEST ONLY` config directory: the three committed
 * config files copied byte for byte, plus a `pipeline-runtime.yaml` holding
 * `runtime`. Never writes into `app-config/`.
 */
export function writeTempConfigDir(runtime: TestRuntimeConfig): TempConfigDir {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "constructors-integration-"),
  );
  for (const name of [
    "psychometric-procedure.yaml",
    "model-config.yaml",
    "copy-text.yaml",
  ]) {
    fs.copyFileSync(
      path.join(COMMITTED_CONFIG_DIR, name),
      path.join(dir, name),
    );
  }
  fs.writeFileSync(
    path.join(dir, "pipeline-runtime.yaml"),
    `# TEST ONLY values, not owner decisions.\n${YAML.stringify(withLiteratureTestValues(runtime))}`,
    "utf8",
  );
  return {
    dir,
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
