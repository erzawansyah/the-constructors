/**
 * Unit tests for `runSmoke` with injected dependencies.
 *
 * Feature: agent-foundation. Validates: Requirements 10.3, 10.10, 10.11,
 * 10.19, 10.20, 10.22, 10.23, 10.24, 10.25, 11.10, 11.15, 17.12.
 *
 * Config and env fixtures live in temp directories; `app-config/` is only
 * read to copy the key structure. Every fixture value is TEST ONLY. Models are
 * scripted Fake_Models; no network call is made and no real key is used.
 */
import { ModelError } from "@strands-agents/sdk";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";

import {
  readCommittedConfigText,
  useTempDirs,
  writeConfigFile,
  writeConfigText,
} from "@/lib/config/__tests__/fixtures";
import type { LoadOptions } from "@/lib/config";

import { resetRejectedPairsForTests } from "../decision/rejected-pairs";
import type { BuiltModel, ModelTarget } from "../models/targets";
import { runSmoke, type SmokeDeps } from "../smoke/main";
import { EXIT_CODES } from "../smoke/plan";
import { MemorySink } from "../trace/sink";
import { FakeModel, step, type FakeStep } from "./fake-model";

const createClientSpy = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({ createClient: createClientSpy }));

/** TEST ONLY fake key written to the temp `.env.local`. */
const FAKE_KEY = "test-only-fake-key-value-0123456789";
const KEY_VARIABLES = [
  "ANTHROPIC_API_KEY",
  "GOOGLE_API_KEY",
  "OPENAI_API_KEY",
] as const;

/** TEST ONLY attempt bound. */
const TEST_ATTEMPTS = 2;

type Section = Record<string, unknown>;

const DECISION_YES = step.tool({ probe: { answer: "yes" } });
const STRUCTURED_YES = step.tool({ probe: "yes" });
const STRUCTURED_INVALID = step.tool({ probe: "test-only-not-a-choice" });

function builtFor(model: FakeModel, target: ModelTarget): BuiltModel {
  return {
    model,
    target,
    vendor: "anthropic",
    modelId: "test-only-model-id",
    settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
  };
}

describe("runSmoke", () => {
  const temp = useTempDirs();

  beforeEach(() => {
    for (const variable of KEY_VARIABLES) vi.stubEnv(variable, undefined);
    createClientSpy.mockClear();
    resetRejectedPairsForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Writes a TEST ONLY model-config.yaml; `configured` stage keys get full fields. */
  function configWith(
    attempts: number | null,
    configured: readonly string[] = [],
    vendor = "test-vendor-a",
  ): LoadOptions {
    const dir = temp.makeTempDir();
    const config = YAML.parse(readCommittedConfigText("model")) as Section;
    config.structured_output_attempts = attempts;
    const stages = config.stages as Record<string, Section>;
    // TEST ONLY: start every stage undecided so no expectation depends on the
    // committed model-config values. The content_panel judges are smoke
    // targets too, so they start undecided (two entries keep the schema valid).
    const undecided = {
      vendor: null,
      model: null,
      temperature: null,
      max_tokens: null,
      timeout_seconds: null,
    };
    stages.content_panel = {
      judges: [
        { id: "judge_1", ...undecided },
        { id: "judge_2", ...undecided },
      ],
    } as unknown as Section;
    for (const key of Object.keys(stages)) {
      if (key === "content_panel") continue;
      stages[key] = {
        vendor: null,
        model: null,
        temperature: null,
        max_tokens: null,
        timeout_seconds: null,
      };
    }
    for (const key of configured) {
      stages[key] = {
        vendor,
        model: "test-model-a",
        temperature: 0,
        max_tokens: 1,
        timeout_seconds: 1,
      };
    }
    writeConfigFile(dir, "model", config);
    return { configDir: dir };
  }

  function cwdWithEnv(
    content: string | null = `ANTHROPIC_API_KEY=${FAKE_KEY}\n`,
  ): string {
    const cwd = temp.makeTempDir();
    if (content !== null)
      writeFileSync(path.join(cwd, ".env.local"), content, "utf8");
    return cwd;
  }

  function harness(options: {
    cwd: string;
    config: LoadOptions;
    scripts?: Record<string, readonly FakeStep[]>;
    build?: (target: ModelTarget) => BuiltModel;
  }) {
    const output: string[] = [];
    const models = new Map<string, FakeModel>();
    const buildSpy = vi.fn((target: ModelTarget): BuiltModel => {
      if (options.build !== undefined) return options.build(target);
      const label = target.kind === "stage" ? target.stage : target.id;
      const script = options.scripts?.[label];
      if (script === undefined) throw new Error(`no script for ${label}`);
      const fake = new FakeModel(script, { repeatLast: true });
      models.set(label, fake);
      return builtFor(fake, target);
    });
    let tick = 0;
    const deps: SmokeDeps = {
      cwd: options.cwd,
      write: (text) => {
        output.push(text);
      },
      buildModel: buildSpy,
      clock: {
        now: () => (tick += 10),
        isoNow: () => "2000-01-01T00:00:00.000Z",
      },
      config: options.config,
    };
    return { deps, output, models, buildSpy, text: () => output.join("\n") };
  }

  it("returns 2 and prints the path when .env.local is missing (10.3)", async () => {
    const cwd = cwdWithEnv(null);
    const h = harness({
      cwd,
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.envFileMissing);
    expect(h.text()).toContain(path.join(cwd, ".env.local"));
    expect(h.buildSpy).not.toHaveBeenCalled();
  });

  it("returns 3 when every target has an undecided value (10.24)", async () => {
    // TEST ONLY: configWith writes explicit null values for every smoke target
    // (all stages and judges), so the committed `stages.interviewer`
    // values play no part in this case.
    const h = harness({ cwd: cwdWithEnv(), config: configWith(TEST_ATTEMPTS) });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.nothingConfigured);
    expect(h.text()).toContain(
      "Nothing is configured: every model target has an undecided value.",
    );
    expect(h.text()).toContain(
      "Skipped interviewer: undecided stages.interviewer.vendor",
    );
    expect(h.buildSpy).not.toHaveBeenCalled();
  });

  it("returns 1 with both probes failed when the builder throws (10.20)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      build: () => {
        throw new Error("test-only build error");
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.pairFailed);
    const text = h.text();
    expect(text).toContain("decision: failed");
    expect(text).toContain("structured output: failed");
    expect(text).toContain("decision error: test-only build error");
    expect(text).toContain("structured output error: test-only build error");
    expect(h.buildSpy).toHaveBeenCalledTimes(1);
  });

  it("runs the Structured_Output_Probe on the same model after a failed Decision_Probe (10.19)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: {
        interviewer: [
          step.error(new Error("test-only provider error")),
          STRUCTURED_YES,
        ],
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.pairFailed);
    expect(h.buildSpy).toHaveBeenCalledTimes(1);
    expect(h.models.get("interviewer")?.streamCount).toBeGreaterThanOrEqual(2);
    expect(h.text()).toContain("decision: failed");
    expect(h.text()).toContain("test-only provider error");
    expect(h.text()).toContain("structured output: ok");
  });

  it("returns 0 for honored decision and ok structured output (10.13)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: { interviewer: [DECISION_YES, STRUCTURED_YES] },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.allPassed);
    expect(h.text()).toContain("decision: honored, answer: yes");
    expect(h.text()).toContain("structured output: ok");
    expect(h.text()).toContain("pair: succeeded");
  });

  it("returns 0 for fallback decision and ok structured output (10.21)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: {
        interviewer: [
          step.text("test-only prose"),
          step.tool({ answer: "yes" }),
          STRUCTURED_YES,
        ],
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.allPassed);
    expect(h.text()).toContain("decision: fallback, answer: yes");
    expect(h.text()).toContain("structured output: ok");
  });

  it("reports fallback and exits 0 after a Provider_Rejection (interviewer-agent 1.13)", async () => {
    // TEST ONLY: the primary forced-tool request fails with an HTTP 400 carried
    // in the cause chain; the Fallback_Path then answers.
    const rejection = new ModelError("test-only forced tool choice refused", {
      cause: { status: 400 },
    });
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: {
        interviewer: [
          step.error(rejection),
          step.tool({ answer: "yes" }),
          STRUCTURED_YES,
        ],
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.allPassed);
    expect(h.text()).toContain("decision: fallback, answer: yes");
    expect(h.text()).toContain("structured output: ok");
    expect(h.text()).toContain("pair: succeeded");
  });

  it("returns 1 for honored decision and failed structured output (10.21)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: {
        interviewer: [
          DECISION_YES,
          step.error(new Error("test-only structured error")),
        ],
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.pairFailed);
    expect(h.text()).toContain("decision: honored");
    expect(h.text()).toContain("structured output: failed");
    expect(h.text()).toContain("test-only structured error");
  });

  it("reports an Attempts_Limit_Stop as failed with limitStructuredOutputAttempts (10.22, 17.12)", async () => {
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: { interviewer: [DECISION_YES, STRUCTURED_INVALID] },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.pairFailed);
    expect(h.text()).toContain("structured output: failed");
    expect(h.text()).toContain("limitStructuredOutputAttempts");
  });

  it("writes the probe trace to a MemorySink and creates no Supabase client (11.10, 11.15, 10.25)", async () => {
    const write = vi.spyOn(MemorySink.prototype, "write");
    const h = harness({
      cwd: cwdWithEnv(),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      scripts: { interviewer: [DECISION_YES, STRUCTURED_YES] },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.allPassed);
    expect(write).toHaveBeenCalledTimes(1);
    const record = write.mock.calls[0]?.[0];
    expect(record?.runId).toBeNull();
    expect(record?.answer).toBe("yes");
    expect(record?.fallbackUsed).toBe(false);
    expect(createClientSpy).not.toHaveBeenCalled();
    for (const file of ["main.ts", "probes.ts", "live-smoke.ts"]) {
      const source = readFileSync(
        path.resolve(process.cwd(), "src", "agents", "smoke", file),
        "utf8",
      );
      expect(source, file).not.toMatch(/^import[^\n]*supabase/im);
    }
  });

  it("prints a fake key from an error text as *** (10.11)", async () => {
    const h = harness({
      cwd: cwdWithEnv(`ANTHROPIC_API_KEY=${FAKE_KEY}\n`),
      config: configWith(TEST_ATTEMPTS, ["interviewer"]),
      build: () => {
        throw new Error(`test-only failure with ${FAKE_KEY} inside`);
      },
    });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.pairFailed);
    expect(h.text()).toContain("***");
    expect(h.text()).not.toContain(FAKE_KEY);
  });

  describe("structured_output_attempts is null (10.23)", () => {
    it.each([
      ["a configured target", ["interviewer"]],
      ["all-null targets", []],
    ] as const)(
      "returns 4, names the key and builds no model with %s",
      async (_label, configured) => {
        const h = harness({
          cwd: cwdWithEnv(),
          config: configWith(null, configured),
          scripts: { interviewer: [DECISION_YES, STRUCTURED_YES] },
        });

        const code = await runSmoke(h.deps);

        expect(code).toBe(EXIT_CODES.setupError);
        expect(h.text()).toContain("structured_output_attempts");
        expect(h.buildSpy).not.toHaveBeenCalled();
      },
    );
  });

  it("returns 4 for a YAML syntax error in model-config.yaml (10.25)", async () => {
    const dir = temp.makeTempDir();
    writeConfigText(dir, "model", "stages: [unclosed\n");
    const h = harness({ cwd: cwdWithEnv(), config: { configDir: dir } });

    const code = await runSmoke(h.deps);

    expect(code).toBe(EXIT_CODES.setupError);
    expect(h.text()).toContain("Smoke test setup failed");
    expect(h.buildSpy).not.toHaveBeenCalled();
  });
});
