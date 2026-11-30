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

  constructor(private readonly inner: Model<BaseModelConfig>) {
    super();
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
