/**
 * Unit tests for the item_writer and language_reviewer stage adapters
 * (item-pool task 11.2). The cores are replaced by scripted fakes, so no model
 * is called and no config is read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { testLiteratureReport } from "@/agents/item-writer/live/fixtures";
import { testItemWriterOutput } from "@/agents/language-reviewer/live/fixtures";

vi.mock("server-only", () => ({}));

const core = vi.hoisted(() => ({
  result: null as unknown,
  args: [] as unknown[],
}));
vi.mock("@/agents/item-writer/item-writer", () => ({
  createItemWriter: () => ({
    run: async (a: unknown) => {
      core.args.push(a);
      return core.result;
    },
  }),
}));
vi.mock("@/agents/language-reviewer/reviewer", () => ({
  createLanguageReviewer: () => ({
    run: async (a: unknown) => {
      core.args.push(a);
      return core.result;
    },
  }),
}));

import type { ItemWriterDeps } from "@/agents/item-writer/item-writer";
import type { LanguageReviewerDeps } from "@/agents/language-reviewer/reviewer";

import { NonRetryableStageFailure, type StageContext } from "../outcomes";
import { initialResumeState } from "../resume-state";
import { content_panelStage } from "../stages/content_panel";
import {
  createItemWriterStage,
  item_writerStage,
} from "../stages/item_writer";
import {
  createLanguageReviewerStage,
  language_reviewerStage,
} from "../stages/language_reviewer";

function ctx(input: unknown, loopRound: number): StageContext {
  return {
    runId: "run-1",
    creatorRole: "scientist",
    input,
    resumeState: {
      ...initialResumeState("TEST ONLY request", "scientist"),
      loopRound,
    },
    stageResultId: "attempt-1",
  };
}

beforeEach(() => {
  core.result = null;
  core.args.length = 0;
});

describe("item_writer adapter", () => {
  const stage = createItemWriterStage(() => ({}) as unknown as ItemWriterDeps);
  const report = testLiteratureReport("scientist");

  it("is a real, persisting stage and the registry export is the same shape", () => {
    expect(stage.isStub).toBe(false);
    expect(stage.persistOutput).toBe(true);
    expect(stage.modelKey).toBe("item_writer");
    expect(item_writerStage.isStub).toBe(false);
  });

  it("passes loopRound as round and completes with the core output", async () => {
    const output = testItemWriterOutput();
    core.result = { kind: "completed", output };
    const outcome = await stage.run(ctx(report, 2));
    expect(outcome).toEqual({ kind: "completed", output });
    expect(core.args[0]).toMatchObject({
      runId: "run-1",
      stageResultId: "attempt-1",
      round: 2,
      creatorRole: "scientist",
    });
  });

  it("maps pool_too_large to a NonRetryableStageFailure", async () => {
    core.result = { kind: "pool_too_large", poolSize: 90, maxPoolSize: 50 };
    const error = await stage.run(ctx(report, 0)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NonRetryableStageFailure);
    const failure = error as NonRetryableStageFailure;
    expect(failure.code).toBe("pool_too_large");
    expect(failure.copyKey).toBe("pipeline_run.failed_pool_too_large");
    expect(failure.details).toEqual({
      pool_size_key: "item_generation.max_pool_size",
    });
  });
});

describe("language_reviewer adapter", () => {
  const stage = createLanguageReviewerStage(
    () => ({}) as unknown as LanguageReviewerDeps,
  );
  const input = testItemWriterOutput();

  it("is a real, persisting stage", () => {
    expect(stage.isStub).toBe(false);
    expect(stage.persistOutput).toBe(true);
    expect(stage.modelKey).toBe("language_reviewer");
    expect(language_reviewerStage.isStub).toBe(false);
  });

  it("passes loopRound as round and completes with the core output", async () => {
    const output = { marker: "TEST ONLY" };
    core.result = { kind: "completed", output };
    const outcome = await stage.run(ctx(input, 1));
    expect(outcome).toEqual({ kind: "completed", output });
    expect(core.args[0]).toMatchObject({
      runId: "run-1",
      stageResultId: "attempt-1",
      round: 1,
    });
  });

  it("maps flag_config_invalid to a NonRetryableStageFailure", async () => {
    core.result = {
      kind: "flag_config_invalid",
      flag: "double_barreled",
      reason: "no_spec",
    };
    const error = await stage.run(ctx(input, 0)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NonRetryableStageFailure);
    const failure = error as NonRetryableStageFailure;
    expect(failure.code).toBe("language_flag_invalid");
    expect(failure.copyKey).toBe("pipeline_run.failed_language_flag_invalid");
    expect(failure.details).toEqual({
      flag: "double_barreled",
      reason: "no_spec",
    });
  });
});

describe("content_panel stage input", () => {
  it("takes the language review output as input and is a real stage", () => {
    expect(content_panelStage.isStub).toBe(false);
    expect(
      content_panelStage.inputSchema.safeParse({ nothing: true }).success,
    ).toBe(false);
  });
});
