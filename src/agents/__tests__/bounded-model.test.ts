/**
 * Unit tests for BoundedModel and ModelTimeoutError.
 *
 * Feature: agent-foundation. Validates: Requirements 11.1, 11.2, 11.5
 * (design 2.6 and 3.6). Every model call goes to the FakeModel; no network.
 *
 * All timeout values below are TEST ONLY.
 */
import type { ModelStreamEvent } from "@strands-agents/sdk";
import { ModelError } from "@strands-agents/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BoundedModel, ModelTimeoutError } from "../models/bounded-model";
import type { ModelTarget } from "../models/targets";
import { FakeModel, step } from "./fake-model";

/** TEST ONLY: a few milliseconds, expressed in seconds. */
const SHORT_TIMEOUT_SECONDS = 0.01;
/** TEST ONLY: long enough that it never fires inside a test. */
const LONG_TIMEOUT_SECONDS = 60;

const STAGE_TARGET: ModelTarget = { kind: "stage", stage: "interviewer" };
const STAGE_KEY = "stages.interviewer.timeout_seconds";
const JUDGE_TARGET: ModelTarget = {
  kind: "judge",
  id: "test-only-judge",
  index: 1,
};
const JUDGE_KEY = "stages.content_panel.judges.1.timeout_seconds";

async function drain(
  stream: AsyncGenerator<ModelStreamEvent, void, undefined>,
): Promise<ModelStreamEvent[]> {
  const events: ModelStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("BoundedModel timeout", () => {
  it("throws ModelTimeoutError naming the stage and its timeout key", async () => {
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      SHORT_TIMEOUT_SECONDS,
      STAGE_KEY,
    );

    const error = await rejection(drain(bounded.stream([])));

    expect(error).toBeInstanceOf(ModelTimeoutError);
    expect(error).toBeInstanceOf(ModelError);
    const timeout = error as ModelTimeoutError;
    expect(timeout.configKey).toBe(STAGE_KEY);
    expect(timeout.timeoutSeconds).toBe(SHORT_TIMEOUT_SECONDS);
    expect(timeout.target).toEqual(STAGE_TARGET);
    expect(timeout.message).toBe(
      "Model call for stage 'interviewer' exceeded stages.interviewer.timeout_seconds (0.01 s) and was aborted.",
    );
  });

  it("throws ModelTimeoutError naming the judge id and its timeout key", async () => {
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      JUDGE_TARGET,
      SHORT_TIMEOUT_SECONDS,
      JUDGE_KEY,
    );

    const error = await rejection(drain(bounded.stream([])));

    expect(error).toBeInstanceOf(ModelTimeoutError);
    const timeout = error as ModelTimeoutError;
    expect(timeout.configKey).toBe(JUDGE_KEY);
    expect(timeout.target).toEqual(JUDGE_TARGET);
    expect(timeout.message).toBe(
      "Model call for judge 'test-only-judge' exceeded stages.content_panel.judges.1.timeout_seconds (0.01 s) and was aborted.",
    );
  });

  it("aborts the signal given to the wrapped model when the timeout fires", async () => {
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      SHORT_TIMEOUT_SECONDS,
      STAGE_KEY,
    );

    await rejection(drain(bounded.stream([])));

    expect(fake.streamCount).toBe(1);
    expect(fake.streamOptions[0]?.cancelSignal?.aborted).toBe(true);
  });
});

describe("BoundedModel caller abort", () => {
  it("passes a caller abort to the wrapped model without a timeout error", async () => {
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      LONG_TIMEOUT_SECONDS,
      STAGE_KEY,
    );
    const caller = new AbortController();

    const pending = drain(bounded.stream([], { cancelSignal: caller.signal }));
    // Let the wrapped stream start before aborting.
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    expect(fake.streamOptions[0]?.cancelSignal?.aborted).toBe(false);
    caller.abort();

    const events = await pending;
    expect(events).toEqual([]);
    expect(fake.streamOptions[0]?.cancelSignal?.aborted).toBe(true);
  });

  it("aborts at once when the caller signal is already aborted", async () => {
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      LONG_TIMEOUT_SECONDS,
      STAGE_KEY,
    );
    const caller = new AbortController();
    caller.abort();

    await drain(bounded.stream([], { cancelSignal: caller.signal }));

    expect(fake.streamOptions[0]?.cancelSignal?.aborted).toBe(true);
  });
});

describe("BoundedModel normal stream", () => {
  it("forwards every event and leaves no timer running", async () => {
    vi.useFakeTimers();
    const fake = new FakeModel([step.text("test only reply")]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      LONG_TIMEOUT_SECONDS,
      STAGE_KEY,
    );

    const events = await drain(bounded.stream([]));

    expect(events.map((event) => event.type)).toEqual([
      "modelMessageStartEvent",
      "modelContentBlockStartEvent",
      "modelContentBlockDeltaEvent",
      "modelContentBlockStopEvent",
      "modelMessageStopEvent",
      "modelMetadataEvent",
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer running after a timeout either", async () => {
    vi.useFakeTimers();
    const fake = new FakeModel([step.hang()]);
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      SHORT_TIMEOUT_SECONDS,
      STAGE_KEY,
    );

    const pending = rejection(drain(bounded.stream([])));
    await vi.advanceTimersByTimeAsync(SHORT_TIMEOUT_SECONDS * 1000);

    expect(await pending).toBeInstanceOf(ModelTimeoutError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("delegates config and model id to the wrapped model", () => {
    const fake = new FakeModel([], { modelId: "test-only-delegate" });
    const bounded = new BoundedModel(
      fake,
      STAGE_TARGET,
      LONG_TIMEOUT_SECONDS,
      STAGE_KEY,
    );

    expect(bounded.wrapped).toBe(fake);
    expect(bounded.modelId).toBe("test-only-delegate");
    bounded.updateConfig({ temperature: 0 });
    expect(fake.getConfig().temperature).toBe(0);
    expect(bounded.getConfig()).toBe(fake.getConfig());
  });
});
