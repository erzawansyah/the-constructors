/**
 * Harness check (task 11.1). The local stack must be running
 * (`npx supabase start`) and reset beforehand (`npx supabase db reset`, run
 * by a checkpoint task or by the owner, never by this test). Config comes
 * from a temporary `TEST ONLY` directory.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  createLocalServiceClient,
  createTestCreator,
  deleteTestCreator,
  readLocalStackEnv,
  writeTempConfigDir,
  type TestCreator,
} from "./local-stack";

describe("local stack harness", () => {
  const creators: TestCreator[] = [];
  afterAll(async () => {
    for (const c of creators) await deleteTestCreator(c);
  });

  it("points at a local host", () => {
    const { url } = readLocalStackEnv();
    expect(["127.0.0.1", "localhost"]).toContain(new URL(url).hostname);
  });

  it("creates a signed-in TEST ONLY creator", async () => {
    const creator = await createTestCreator("harness");
    creators.push(creator);
    const { data, error } = await creator.client.auth.getUser();
    expect(error).toBeNull();
    expect(data.user?.id).toBe(creator.id);
    const { error: svcError } = await createLocalServiceClient()
      .from("pipeline_runs")
      .select("id")
      .limit(1);
    expect(svcError).toBeNull();
  });

  it("writes a temp config dir without touching app-config", () => {
    const tmp = writeTempConfigDir({
      worker: {
        poll_interval_seconds: 1, // TEST ONLY
        heartbeat_interval_seconds: 1, // TEST ONLY
        heartbeat_timeout_seconds: 10, // TEST ONLY
        shutdown_grace_seconds: 1, // TEST ONLY
      },
      stages: { max_attempts: 2, attempt_timeout_seconds: 5 }, // TEST ONLY
      runs: {
        max_active_per_creator: 2,
        max_request_chars: 500,
        max_answer_chars: 500,
      }, // TEST ONLY
      ui: { poll_interval_seconds: 1 }, // TEST ONLY
    });
    try {
      expect(fs.readdirSync(tmp.dir).sort()).toEqual([
        "copy-text.yaml",
        "model-config.yaml",
        "pipeline-runtime.yaml",
        "psychometric-procedure.yaml",
      ]);
      expect(path.resolve(tmp.dir)).not.toContain(path.resolve("app-config"));
    } finally {
      tmp.remove();
    }
  });
});
