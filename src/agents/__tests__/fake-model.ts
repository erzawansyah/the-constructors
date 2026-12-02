/**
 * Fake_Model: a scripted test double for the SDK `Model`. It makes no network
 * call. Each `stream` call consumes the next scripted step and records the
 * `StreamOptions` it received.
 *
 * Verified against node_modules/@strands-agents/sdk/dist/src/models/model.d.ts
 * and models/streaming.d.ts (SDK 1.26.0): `Model` has abstract `updateConfig`,
 * `getConfig` and `stream`; stream events are plain data objects that
 * `streamAggregated` converts to event classes.
 *
 * Model ids used by this double are TEST ONLY strings.
 */
import {
  Model,
  type BaseModelConfig,
  type Message,
  type ModelStreamEvent,
  type StreamOptions,
  type Usage,
} from "@strands-agents/sdk";

/** TEST ONLY model id. */
export const FAKE_MODEL_ID = "test-only-fake-model";

/** TEST ONLY usage reported by scripted tool and text answers unless overridden. */
export const FAKE_USAGE: Usage = Object.freeze({
  inputTokens: 11,
  outputTokens: 7,
  totalTokens: 18,
});

/** The model calls a tool with JSON input (`stopReason: 'toolUse'`). */
export interface ToolStep {
  readonly kind: "tool";
  /** Value serialized to the tool input JSON. */
  readonly input: unknown;
  /** Tool name; when omitted, read from `options.toolChoice`, else the sole tool spec. */
  readonly toolName?: string;
  /** Raw input JSON string; overrides `input` (for malformed input). */
  readonly rawInput?: string;
  readonly usage?: Usage;
}

/** The model replies with text only (`stopReason: 'endTurn'`). */
export interface TextStep {
  readonly kind: "text";
  readonly text: string;
  readonly usage?: Usage;
}

/**
 * The provider completes a response with `stopReason: 'toolUse'` but sends no
 * tool block (the shape of a dropped tool call).
 */
export interface NoToolBlockStep {
  readonly kind: "noToolBlock";
  readonly usage?: Usage;
}
/** The stream throws this error when iterated. */
export interface ErrorStep {
  readonly kind: "error";
  readonly error: Error;
}

/** The stream yields nothing and ends only when `cancelSignal` aborts. */
export interface HangStep {
  readonly kind: "hang";
}

export type FakeStep =
  | ToolStep
  | TextStep
  | NoToolBlockStep
  | ErrorStep
  | HangStep;

export interface FakeModelOptions {
  readonly modelId?: string;
  /** When true, the last step is reused once the script is used up. */
  readonly repeatLast?: boolean;
}

/** Step builders, so tests read as a script. */
export const step = {
  tool: (
    input: unknown,
    extra: Omit<ToolStep, "kind" | "input"> = {},
  ): ToolStep => ({
    kind: "tool",
    input,
    ...extra,
  }),
  text: (text: string, usage?: Usage): TextStep =>
    usage === undefined
      ? { kind: "text", text }
      : { kind: "text", text, usage },
  error: (error: Error): ErrorStep => ({ kind: "error", error }),
  noToolBlock: (usage?: Usage): NoToolBlockStep =>
    usage === undefined
      ? { kind: "noToolBlock" }
      : { kind: "noToolBlock", usage },
  hang: (): HangStep => ({ kind: "hang" }),
};

export class FakeModel extends Model<BaseModelConfig> {
  private config: BaseModelConfig;
  private readonly steps: readonly FakeStep[];
  private readonly repeatLast: boolean;
  private readonly recorded: StreamOptions[] = [];

  constructor(steps: readonly FakeStep[], options: FakeModelOptions = {}) {
    super();
    this.steps = steps;
    this.repeatLast = options.repeatLast === true;
    this.config = {
      modelId: options.modelId === undefined ? FAKE_MODEL_ID : options.modelId,
    };
  }

  updateConfig(modelConfig: BaseModelConfig): void {
    this.config = { ...this.config, ...modelConfig };
  }

  getConfig(): BaseModelConfig {
    return this.config;
  }

  /** Number of `stream` calls so far. */
  get streamCount(): number {
    return this.recorded.length;
  }

  /** The `StreamOptions` of every `stream` call, in call order. */
  get streamOptions(): readonly StreamOptions[] {
    return this.recorded;
  }

  async *stream(
    _messages: Message[],
    options?: StreamOptions,
  ): AsyncGenerator<ModelStreamEvent, void, undefined> {
    const callOptions: StreamOptions = options === undefined ? {} : options;
    const index = this.recorded.length;
    this.recorded.push(callOptions);

    const scripted = this.stepFor(index);
    switch (scripted.kind) {
      case "error":
        throw scripted.error;
      case "hang":
        await abortOf(callOptions.cancelSignal);
        return;
      case "text":
        yield* textEvents(scripted);
        return;
      case "tool":
        yield* toolEvents(scripted, callOptions, index);
        return;
      case "noToolBlock":
        yield { type: "modelMessageStartEvent", role: "assistant" };
        yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
        yield metadata(scripted.usage);
        return;
    }
  }

  private stepFor(index: number): FakeStep {
    const last = this.steps.length - 1;
    const at = index <= last ? index : this.repeatLast ? last : -1;
    const found = at >= 0 ? this.steps[at] : undefined;
    if (found === undefined) {
      throw new Error(
        `FakeModel script exhausted: stream call ${index + 1} has no scripted step (${this.steps.length} given)`,
      );
    }
    return found;
  }
}

/** Resolves when the signal aborts (immediately if it already has); never resolves without a signal. */
function abortOf(signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal === undefined) return;
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

function* textEvents(scripted: TextStep): Generator<ModelStreamEvent> {
  yield { type: "modelMessageStartEvent", role: "assistant" };
  yield { type: "modelContentBlockStartEvent" };
  yield {
    type: "modelContentBlockDeltaEvent",
    delta: { type: "textDelta", text: scripted.text },
  };
  yield { type: "modelContentBlockStopEvent" };
  yield { type: "modelMessageStopEvent", stopReason: "endTurn" };
  yield metadata(scripted.usage);
}

function* toolEvents(
  scripted: ToolStep,
  options: StreamOptions,
  index: number,
): Generator<ModelStreamEvent> {
  const name =
    scripted.toolName === undefined ? toolNameFrom(options) : scripted.toolName;
  const rawInput =
    scripted.rawInput === undefined
      ? JSON.stringify(scripted.input)
      : scripted.rawInput;
  yield { type: "modelMessageStartEvent", role: "assistant" };
  yield {
    type: "modelContentBlockStartEvent",
    start: {
      type: "toolUseStart",
      name,
      toolUseId: `test-only-tool-use-${index + 1}`,
    },
  };
  yield {
    type: "modelContentBlockDeltaEvent",
    delta: { type: "toolUseInputDelta", input: rawInput },
  };
  yield { type: "modelContentBlockStopEvent" };
  yield { type: "modelMessageStopEvent", stopReason: "toolUse" };
  yield metadata(scripted.usage);
}

function metadata(usage: Usage | undefined): ModelStreamEvent {
  return {
    type: "modelMetadataEvent",
    usage: usage === undefined ? FAKE_USAGE : usage,
    metrics: { latencyMs: 1 },
  };
}

/** The forced tool name, else the only offered tool (the Agent's structured-output tool). */
function toolNameFrom(options: StreamOptions): string {
  const choice = options.toolChoice;
  if (choice !== undefined && "tool" in choice) return choice.tool.name;
  const specs = options.toolSpecs;
  if (specs !== undefined && specs.length === 1 && specs[0] !== undefined)
    return specs[0].name;
  throw new Error(
    "FakeModel tool step needs a forced toolChoice or exactly one tool spec, or an explicit toolName",
  );
}
