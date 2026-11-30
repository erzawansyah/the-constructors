/**
 * Probes of the Live_Smoke_Test (agent-foundation design, "Live_Smoke_Test";
 * Requirements 10.8, 10.10, 10.19, 10.22).
 *
 * Each probe makes one call through the real helper (`decide`,
 * `runStructuredCall`) and returns a report for `formatPairReport`. Probes
 * never throw for a failed call: the error text is returned. Error text is
 * returned unredacted; `runSmoke` redacts every printed string. All text sent
 * is labeled PROBE ONLY. No configured value lives here.
 */
import { Uncertain } from "@strands-agents/sdk";
import { z } from "zod";

import type { LoadOptions } from "@/lib/config";

import { UNCERTAIN_VALUE, type Criterion } from "../decision/criterion";
import { decide, type CallContext, type Clock } from "../decision/decide";
import type { BuiltModel } from "../models/targets";
import { runStructuredCall } from "../structured/structured-call";
import { MemorySink } from "../trace/sink";
import type { DecisionProbeReport, StructuredProbeReport } from "./plan";

const PROBE_TEXT = "PROBE ONLY: answer yes or no. This is a connectivity check.";

/** No run exists during the smoke test (design: runId is null only here). */
const PROBE_CONTEXT: CallContext = {
  runId: null,
  stageResultId: null,
  itemId: null,
  indicator: null,
};

const PROBE_CRITERION: Criterion = {
  key: "probe",
  question: "PROBE ONLY: is this a connectivity check?",
  choices: ["yes", "no"],
  allowUncertain: false,
};

/** PROBE ONLY schema: never used for product data. */
export const PROBE_SCHEMA = z
  .strictObject({ probe: z.enum(["yes", "no"]) })
  .describe("PROBE ONLY schema");

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function answerText(answer: string | boolean | Uncertain): string {
  return answer instanceof Uncertain ? UNCERTAIN_VALUE : String(answer);
}

/**
 * Decision_Probe (10.8, 10.10): one `decide` call with a MemorySink.
 * `honored` when no fallback was used, `fallback` when it was, `failed` when
 * `decide` throws. Latency is the Trace_Record's `latencyMs`, which `decide`
 * also writes for a failed call.
 */
export async function runDecisionProbe(args: {
  built: BuiltModel;
  clock?: Clock;
  config?: LoadOptions;
}): Promise<DecisionProbeReport> {
  const sink = new MemorySink();
  try {
    const result = await decide({
      built: args.built,
      prompt: { kind: "probe", text: PROBE_TEXT },
      input: "PROBE ONLY: no real content.",
      criterion: PROBE_CRITERION,
      context: PROBE_CONTEXT,
      sink,
      ...(args.clock === undefined ? {} : { clock: args.clock }),
      ...(args.config === undefined ? {} : { config: args.config }),
    });
    return {
      outcome: result.fallbackUsed ? "fallback" : "honored",
      answer: answerText(result.answer),
      latencyMs: result.trace.latencyMs,
      error: null,
    };
  } catch (error) {
    const records = sink.records();
    const last = records.length > 0 ? records[records.length - 1] : undefined;
    return {
      outcome: "failed",
      answer: null,
      latencyMs: last === undefined ? null : last.latencyMs,
      error: messageOf(error),
    };
  }
}

/**
 * Structured_Output_Probe (10.19, 10.22): one `runStructuredCall` with
 * PROBE_SCHEMA. `ok` when it returns; `failed` otherwise, keeping the error
 * message (an Attempts_Limit_Stop names `limitStructuredOutputAttempts`).
 * Latency comes from the injected clock.
 */
export async function runStructuredOutputProbe(args: {
  built: BuiltModel;
  clock?: Clock;
  config?: LoadOptions;
}): Promise<StructuredProbeReport> {
  const now = args.clock === undefined ? () => performance.now() : () => args.clock!.now();
  const start = now();
  const elapsed = (): number => Math.max(0, Math.round(now() - start));
  try {
    await runStructuredCall({
      built: args.built,
      systemPrompt: PROBE_TEXT,
      input: "PROBE ONLY: reply with probe set to yes.",
      schema: PROBE_SCHEMA,
      ...(args.config === undefined ? {} : { config: args.config }),
    });
    return { outcome: "ok", latencyMs: elapsed(), error: null };
  } catch (error) {
    return { outcome: "failed", latencyMs: elapsed(), error: messageOf(error) };
  }
}
