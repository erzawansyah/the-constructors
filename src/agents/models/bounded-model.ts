/**
 * BoundedModel: wraps a provider model and bounds each `stream` call by a
 * timeout (agent-foundation design, "BoundedModel"). The timeout value always
 * comes from the caller; the factory reads it from config. No default here.
 */
import {
  Model,
  ModelError,
  type BaseModelConfig,
  type CountTokensOptions,
  type Message,
  type ModelInfo,
  type ModelStreamEvent,
  type StreamOptions,
} from "@strands-agents/sdk";
import type { ModelTarget } from "./targets";

/** Thrown when a model call exceeds its configured timeout. */
export class ModelTimeoutError extends ModelError {
  readonly target: ModelTarget;
  /** stages.<stage>.timeout_seconds or stages.content_panel.judges.<i>.timeout_seconds */
  readonly configKey: string;
  readonly timeoutSeconds: number;

  constructor(
    target: ModelTarget,
    configKey: string,
    timeoutSeconds: number,
  ) {
    const subject =
      target.kind === "stage"
        ? `stage '${target.stage}'`
        : `judge '${target.id}'`;
    super(
      `Model call for ${subject} exceeded ${configKey} (${timeoutSeconds} s) and was aborted.`,
    );
    this.name = "ModelTimeoutError";
    this.target = target;
    this.configKey = configKey;
    this.timeoutSeconds = timeoutSeconds;
  }
}

const TIMED_OUT = Symbol("timed-out");

export class BoundedModel extends Model<BaseModelConfig> {
  constructor(
    private readonly inner: Model<BaseModelConfig>,
    private readonly target: ModelTarget,
    private readonly timeoutSeconds: number,
    private readonly configKey: string,
  ) {
    super();
  }

  /** The wrapped provider model. */
  get wrapped(): Model<BaseModelConfig> {
    return this.inner;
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
    const controller = new AbortController();
    const caller = options?.cancelSignal;
    const onCallerAbort = (): void => controller.abort(caller?.reason);
    if (caller) {
      if (caller.aborted) onCallerAbort();
      else caller.addEventListener("abort", onCallerAbort, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(TIMED_OUT);
      }, this.timeoutSeconds * 1000);
    });

    const iterator = this.inner
      .stream(messages, { ...options, cancelSignal: controller.signal })
      [Symbol.asyncIterator]();
    let finished = false;
    try {
      for (;;) {
        const next = iterator.next();
        const winner = await Promise.race([next, timeout]);
        if (winner === TIMED_OUT) {
          // The pending next() may reject once aborted; do not leave it unhandled.
          next.catch(() => undefined);
          throw new ModelTimeoutError(
            this.target,
            this.configKey,
            this.timeoutSeconds,
          );
        }
        if (winner.done) {
          finished = true;
          return;
        }
        yield winner.value;
      }
    } finally {
      clearTimeout(timer);
      caller?.removeEventListener("abort", onCallerAbort);
      if (!finished) {
        try {
          // Do not await: a stuck iterator would block the timeout error.
          void Promise.resolve(iterator.return?.()).catch(() => undefined);
        } catch {
          // Closing a failed iterator must not mask the original error.
        }
      }
    }
  }
}
