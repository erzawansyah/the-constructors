import {
  Agent,
  LLMDecisionModel,
  StructuredOutputError,
} from "@strands-agents/sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FakeModel, step } from "./fake-model";

const schema = z.object({ answer: z.string() });

describe("FakeModel", () => {
  it("serves a forced-tool decision answer and records options (11.1)", async () => {
    const model = new FakeModel([step.tool({ check: { answer: "yes" } })]);
    const decision = new LLMDecisionModel({ model, systemPrompt: "TEST ONLY" });
    const result = await decision.ask("TEST ONLY context", {
      check: {
        question: "TEST ONLY?",
        choices: ["yes", "no"],
        uncertainty: false,
      },
    });
    expect(result.answers.check).toBe("yes");
    expect(model.streamCount).toBe(1);
    expect(model.streamOptions[0]?.toolChoice).toBeDefined();
  });

  it("serves a valid Agent structured-output tool call (11.2)", async () => {
    const model = new FakeModel([step.tool({ answer: "ok" })]);
    const agent = new Agent({
      model,
      tools: [],
      printer: false,
      retryStrategy: null,
      sandbox: false,
    });
    const result = await agent.invoke("TEST ONLY", {
      structuredOutputSchema: schema,
    });
    expect(schema.parse(result.structuredOutput)).toEqual({ answer: "ok" });
    expect(model.streamCount).toBe(1);
  });

  it("serves repeated invalid tool input until the attempt limit", async () => {
    const model = new FakeModel([step.tool({ wrong: 1 })], {
      repeatLast: true,
    });
    const agent = new Agent({
      model,
      tools: [],
      printer: false,
      retryStrategy: null,
      sandbox: false,
    });
    let stop: string | undefined;
    try {
      const result = await agent.invoke("TEST ONLY", {
        structuredOutputSchema: schema,
        limits: { structuredOutputAttempts: 2 },
      });
      stop = result.stopReason;
    } catch (error) {
      expect(error).toBeInstanceOf(StructuredOutputError);
    }
    expect(model.streamCount).toBeGreaterThanOrEqual(2);
    if (stop !== undefined) expect(stop).toBe("limitStructuredOutputAttempts");
  });

  it("throws a scripted error", async () => {
    const boom = new Error("TEST ONLY boom");
    const model = new FakeModel([step.error(boom)]);
    await expect(model.stream([]).next()).rejects.toBe(boom);
    expect(model.streamCount).toBe(1);
  });

  it("returns a text-only reply with endTurn", async () => {
    const model = new FakeModel([step.text("hello")]);
    const gen = model.streamAggregated([]);
    let next = await gen.next();
    while (next.done !== true) next = await gen.next();
    expect(next.value.stopReason).toBe("endTurn");
  });

  it("never yields and ends when cancelSignal aborts", async () => {
    const model = new FakeModel([step.hang()]);
    const controller = new AbortController();
    let ended = false;
    const consumed = (async () => {
      for await (const _event of model.stream([], {
        cancelSignal: controller.signal,
      })) {
        void _event;
      }
      ended = true;
    })();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ended).toBe(false);
    controller.abort();
    await consumed;
    expect(ended).toBe(true);
  });
});
