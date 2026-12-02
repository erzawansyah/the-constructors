/**
 * PROBE ONLY, BILLABLE, owner-run. Not imported by any test or hook.
 *
 * Run: npx tsx --env-file-if-exists=.env.local src/agents/smoke/tool-use-drop-probe.ts \
 *        --confirm-billable --rounds <n>
 *
 * Purpose: reproduce "Model indicated toolUse but no tool use blocks found in
 * message" in the Decision_Helper fallback path (runFallback, stage
 * 'interviewer'). One round sends every Interviewer checklist decision
 * concurrently, as one live interview turn does. For each call it records:
 *   - raw provider stream events (tee on the SDK client's `messages.stream`),
 *     which still contain block types the Strands mapping drops;
 *   - the mapped Strands ModelStreamEvents (RecordingModel pattern, plus a
 *     full event log);
 *   - a request summary (tool_choice, tool names, output_config, thinking).
 * Failing calls are printed in full. Passing calls are only tallied by their
 * raw shape, so an unusual but successful shape also shows up.
 *
 * Every printed line passes through redactSecrets with all API keys.
 * No error message text is matched: a call fails when runFallback throws.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  Model,
  type BaseModelConfig,
  type CountTokensOptions,
  type Message,
  type ModelInfo,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";

import { getByPath } from "@/lib/config/get";

import { RecordingModel } from "../decision/observe";
import { runFallback } from "../decision/fallback";
import { BoundedModel } from "../models/bounded-model";
import {
  apiKeySecretsForRedaction,
  buildStageModel,
} from "../models/factory";
import type { BuiltModel } from "../models/targets";
import { BRIEF_CHECKLIST_IDS } from "../interviewer/brief-schema";
import {
  buildConversation,
  renderConversation,
} from "../interviewer/conversation";
import {
  INTERVIEWER_PROMPT_STAGES,
  renderPlainPrompt,
} from "../interviewer/prompts";
import { redactSecrets } from "./plan";

const CONFIRM_FLAG = "--confirm-billable";
const ROUNDS_FLAG = "--rounds";
const REQUEST_TEXT =
  "Sunday scaries (everyday anticipatory dread about the coming work week, not an anxiety disorder)";

type Json = unknown;

interface CallLog {
  readonly callId: string;
  readonly criterion: string;
  /** One entry per provider request; the Agent may send more than one. */
  readonly requests: Json[];
  /** One list of raw provider events per provider request. */
  readonly rawStreams: Json[][];
  /** One list of mapped Strands events per Model.stream call. */
  readonly mappedStreams: Json[][];
}

const currentCall = new AsyncLocalStorage<CallLog>();

/** Logs every event of every `stream` call into the current CallLog. */
class EventLogModel extends Model<BaseModelConfig> {
  constructor(private readonly inner: Model<BaseModelConfig>) {
    super();
  }
  updateConfig(modelConfig: BaseModelConfig): void {
    this.inner.updateConfig(modelConfig);
  }
  getConfig(): BaseModelConfig {
    return this.inner.getConfig();
  }
  override get modelId(): string | undefined {
    return this.inner.modelId;
  }
  override get stateful(): boolean {
    return this.inner.stateful;
  }
  override get modelInfo(): ModelInfo {
    return this.inner.modelInfo;
  }
  override countTokens(
    messages: Message[],
    options?: CountTokensOptions,
  ): Promise<number> {
    return this.inner.countTokens(messages, options);
  }
  async *stream(
    messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const log = currentCall.getStore();
    const events: Json[] = [];
    log?.mappedStreams.push(events);
    try {
      for await (const event of this.inner.stream(messages, options)) {
        events.push(event);
        yield event;
      }
      events.push({ type: "(provider stream ended)" });
    } catch (error) {
      events.push({ type: "(provider stream threw)", error: describeError(error) });
      throw error;
    }
  }
}

function describeError(error: unknown): Json {
  const chain: Json[] = [];
  const seen = new Set<unknown>();
  let node: unknown = error;
  while (node !== undefined && node !== null && !seen.has(node)) {
    seen.add(node);
    if (node instanceof Error) {
      const status = (node as { status?: unknown }).status;
      chain.push({ name: node.name, message: node.message, status });
      node = node.cause;
    } else {
      chain.push({ value: String(node) });
      node = undefined;
    }
  }
  return chain;
}

interface PatchableClient {
  messages: { stream: (...args: unknown[]) => unknown };
}

/**
 * Tees raw provider stream events into the current CallLog. Uses the stream
 * object's own `streamEvent` listener, so the SDK's iteration is untouched.
 * Reaches the SDK's private `_client`; this is acceptable only in a probe.
 */
function installRawTee(built: BuiltModel): () => void {
  const bounded = built.model;
  if (!(bounded instanceof BoundedModel)) {
    throw new Error("Probe expects built.model to be a BoundedModel.");
  }
  const client = (bounded.wrapped as unknown as { _client?: PatchableClient })
    ._client;
  if (client === undefined || typeof client.messages?.stream !== "function") {
    throw new Error(
      "Probe cannot find the provider client at _client.messages.stream on the wrapped model. Is the stage model from the Messages-API vendor?",
    );
  }
  const original = client.messages.stream;
  client.messages.stream = (...args: unknown[]): unknown => {
    const log = currentCall.getStore();
    const stream = original.apply(client.messages, args) as {
      on?: (name: string, listener: (event: Json) => void) => unknown;
    };
    if (log !== undefined) {
      const params = (args[0] ?? {}) as Record<string, unknown>;
      log.requests.push({
        model: params.model,
        max_tokens: params.max_tokens,
        temperature: params.temperature,
        tool_choice: params.tool_choice,
        tool_names: Array.isArray(params.tools)
          ? (params.tools as { name?: unknown }[]).map((t) => t.name)
          : undefined,
        output_config: params.output_config,
        thinking: params.thinking,
        message_count: Array.isArray(params.messages)
          ? params.messages.length
          : undefined,
      });
      const events: Json[] = [];
      log.rawStreams.push(events);
      if (typeof stream.on !== "function") {
        throw new Error("Provider message stream has no .on(); cannot tee.");
      }
      stream.on("streamEvent", (event) => events.push(event));
    }
    return stream;
  };
  return () => {
    client.messages.stream = original;
  };
}

/** Compact shape of one raw stream: block types in order and the stop reason. */
function rawShape(stream: Json[] | undefined): string {
  if (stream === undefined) return "no-raw-stream";
  const blocks: string[] = [];
  let stop = "none";
  let stopped = false;
  for (const ev of stream as {
    type?: string;
    content_block?: { type?: string };
    delta?: { stop_reason?: string };
  }[]) {
    if (ev.type === "content_block_start") {
      blocks.push(ev.content_block?.type ?? "?");
    } else if (ev.type === "message_delta" && ev.delta?.stop_reason) {
      stop = ev.delta.stop_reason;
    } else if (ev.type === "message_stop") {
      stopped = true;
    }
  }
  return `stop_reason=${stop} message_stop=${stopped} blocks=[${blocks.join(",")}]`;
}

function parseArgs(argv: readonly string[]): { rounds: number } | string {
  const at = argv.indexOf(ROUNDS_FLAG);
  const raw = at >= 0 ? argv[at + 1] : undefined;
  const rounds = raw === undefined ? NaN : Number(raw);
  if (!Number.isInteger(rounds) || rounds < 1) {
    return `${ROUNDS_FLAG} <n> is required (a positive integer). Each round makes ${BRIEF_CHECKLIST_IDS.length} billable calls at once.`;
  }
  return { rounds };
}

async function main(argv: readonly string[]): Promise<number> {
  const secrets = apiKeySecretsForRedaction().map((entry) => entry.value);
  const print = (text: string): void => {
    console.log(redactSecrets(text, secrets));
  };
  // Before any config read, like the live interview script.
  if (!argv.includes(CONFIRM_FLAG)) {
    print(
      `This probe is billable: it calls real models. Run it with ${CONFIRM_FLAG} to continue.`,
    );
    return 2;
  }
  const parsed = parseArgs(argv);
  if (typeof parsed === "string") {
    print(parsed);
    return 2;
  }

  const built = buildStageModel("interviewer");
  const restore = installRawTee(built);
  const systemPrompt = renderPlainPrompt(INTERVIEWER_PROMPT_STAGES.known).text;
  const input = renderConversation(
    buildConversation({
      rows: [],
      ctxAnswer: undefined,
      requestText: REQUEST_TEXT,
      creatorRole: "scientist",
    }),
  );
  const criteria = BRIEF_CHECKLIST_IDS.map((id) => {
    const text = getByPath("procedure", `interview.completeness_criteria.${id}`);
    if (typeof text !== "string") {
      throw new Error(`interview.completeness_criteria.${id} must be a string.`);
    }
    if (text === "") {
      throw new Error(
        `interview.completeness_criteria.${id} must be a non-empty string.`,
      );
    }
    return { id, text };
  });

  const shapeTally = new Map<string, number>();
  let calls = 0;
  let failures = 0;

  try {
    for (let round = 1; round <= parsed.rounds; round += 1) {
      await Promise.all(
        criteria.map(async ({ id, text }) => {
          const log: CallLog = {
            callId: `r${round}-${id}`,
            criterion: id,
            requests: [],
            rawStreams: [],
            mappedStreams: [],
          };
          const recording = new RecordingModel(new EventLogModel(built.model));
          calls += 1;
          try {
            await currentCall.run(log, () =>
              runFallback({
                built: { ...built, model: recording },
                systemPrompt,
                input,
                criterion: {
                  key: id,
                  question: text,
                  choices: "boolean",
                  allowUncertain: true,
                },
              }),
            );
            const shape = log.rawStreams.map(rawShape).join(" | ");
            shapeTally.set(shape, (shapeTally.get(shape) ?? 0) + 1);
          } catch (error) {
            failures += 1;
            print(`\n=== FAILED ${log.callId} ===`);
            print(`error chain: ${JSON.stringify(describeError(error))}`);
            print(`strands observation: ${JSON.stringify(recording.observation)}`);
            print(`requests: ${JSON.stringify(log.requests, null, 2)}`);
            log.rawStreams.forEach((events, i) => {
              print(`--- raw provider events, request ${i + 1} ---`);
              events.forEach((ev) => print(JSON.stringify(ev)));
            });
            log.mappedStreams.forEach((events, i) => {
              print(`--- mapped Strands events, stream ${i + 1} ---`);
              events.forEach((ev) => print(JSON.stringify(ev)));
            });
            print(`=== END ${log.callId} ===`);
          }
        }),
      );
      print(`round ${round}/${parsed.rounds} done: calls=${calls} failures=${failures}`);
    }
  } finally {
    restore();
  }

  print(`\nTotal calls=${calls} failures=${failures}`);
  print("Raw shape of passing calls (count: shape):");
  for (const [shape, count] of [...shapeTally.entries()].sort(
    (a, b) => b[1] - a[1],
  )) {
    print(`  ${count}: ${shape}`);
  }
  return failures === 0 ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
    process.exit();
  },
  (error: unknown) => {
    console.error(
      `Probe setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 3;
    process.exit();
  },
);
