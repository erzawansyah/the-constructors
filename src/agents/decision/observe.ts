/**
 * RecordingModel and the Forced_Tool_Choice_Rejection classifier
 * (agent-foundation design, "RecordingModel and the rejection classifier";
 * requirements 5.11, 5.12, 6.1).
 *
 * The classifier uses the error class and the observed response shape only.
 * It never reads an error message.
 */
import {
  Model,
  ModelError,
  type BaseModelConfig,
  type CountTokensOptions,
  type Message,
  type ModelInfo,
  type ModelStreamEvent,
  type StopReason,
  type StreamOptions,
  type Usage,
} from "@strands-agents/sdk";

export interface StreamObservation {
  /** options.toolChoice.tool.name, when a tool was forced. */
  forcedToolName: string | null;
  /** Names from modelContentBlockStartEvent.start (toolUseStart). */
  toolUseNames: string[];
  /** From modelMessageStopEvent. */
  stopReason: StopReason | null;
  /** From modelMetadataEvent. */
  usage: Usage | null;
  /** The provider stream ended without throwing. */
  completed: boolean;
}

function emptyObservation(): StreamObservation {
  return {
    forcedToolName: null,
    toolUseNames: [],
    stopReason: null,
    usage: null,
    completed: false,
  };
}

/**
 * Wraps a model for one Decision_Helper call and records what the provider
 * stream showed. Each `stream` call resets the observation, so it describes
 * the latest request.
 */
export class RecordingModel extends Model<BaseModelConfig> {
  private current: StreamObservation = emptyObservation();
  private streams = 0;
  constructor(private readonly inner: Model<BaseModelConfig>) {
    super();
  }

  /** Number of `stream` calls so far (provider requests over the life of this wrapper). */
  get streamCount(): number {
    return this.streams;
  }
  /** A copy of the observation of the latest `stream` call. */
  get observation(): StreamObservation {
    return { ...this.current, toolUseNames: [...this.current.toolUseNames] };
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
    this.streams += 1;
    const obs = emptyObservation();
    const choice = options?.toolChoice;
    if (choice && "tool" in choice) obs.forcedToolName = choice.tool.name;
    this.current = obs;

    for await (const event of this.inner.stream(messages, options)) {
      if (event.type === "modelContentBlockStartEvent") {
        if (event.start?.type === "toolUseStart") {
          obs.toolUseNames.push(event.start.name);
        }
      } else if (event.type === "modelMessageStopEvent") {
        obs.stopReason = event.stopReason;
      } else if (event.type === "modelMetadataEvent") {
        if (event.usage) obs.usage = event.usage;
      }
      yield event;
    }
    obs.completed = true;
  }
}

/**
 * True when the provider completed its response without calling the forced
 * tool. A ModelError (timeout, HTTP error, MaxTokensError, network error) is
 * never a rejection. A reply that called the forced tool is never one either.
 */
export function isForcedToolChoiceRejection(
  error: unknown,
  obs: StreamObservation,
): boolean {
  if (error instanceof ModelError) return false;
  if (!obs.completed || obs.forcedToolName === null) return false;
  if (obs.toolUseNames.includes(obs.forcedToolName)) return false;
  return obs.stopReason === "endTurn" || obs.stopReason === "toolUse";
}

/**
 * True when the provider stream completed with stop reason toolUse but showed
 * no toolUseStart event, so the SDK has no tool block to run. Shape only: no
 * error message text is read. A ModelError is never this failure.
 */
export function isToolUseWithoutToolBlock(
  error: unknown,
  obs: StreamObservation,
): boolean {
  if (error instanceof ModelError) return false;
  return (
    obs.completed &&
    obs.stopReason === "toolUse" &&
    obs.toolUseNames.length === 0
  );
}
/** HTTP status code 400 (a protocol constant, not a config value). */
const HTTP_BAD_REQUEST = 400;

/**
 * True when `value` or any error in its `cause` chain has an own or inherited
 * numeric `status` equal to `status`. Cycle-safe. Reads no other field and no
 * message text.
 */
export function hasStatusInCauseChain(value: unknown, status: number): boolean {
  const visited = new Set<object>();
  let node: unknown = value;
  while (typeof node === "object" && node !== null && !visited.has(node)) {
    visited.add(node);
    const record = node as { status?: unknown; cause?: unknown };
    if (typeof record.status === "number" && record.status === status) {
      return true;
    }
    node = record.cause;
  }
  return false;
}

/**
 * True when the provider refused the forced tool choice: a tool was forced,
 * the stream never completed, no stop reason and no tool use were observed,
 * and the error or a cause carries status 400. Reads no message text.
 * Disjoint from isForcedToolChoiceRejection (`completed` versus `!completed`).
 */
export function isProviderRejection(
  error: unknown,
  obs: StreamObservation,
): boolean {
  return (
    obs.forcedToolName !== null &&
    !obs.completed &&
    obs.stopReason === null &&
    obs.toolUseNames.length === 0 &&
    hasStatusInCauseChain(error, HTTP_BAD_REQUEST)
  );
}
