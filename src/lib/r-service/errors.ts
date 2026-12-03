/** Error thrown by the R client. Callers branch on `retryable` and `httpStatus`, never on the message text. */
export type RServiceEndpoint = "health" | "ega" | "cfa";

export interface RServiceErrorInit {
  message: string;
  endpoint: RServiceEndpoint;
  retryable: boolean;
  httpStatus?: number | null;
  requestId?: string | null;
  serviceMessage?: string | null;
  /** Set when a request or a body fails the Zod mirror. */
  fieldPath?: string | null;
  cause?: unknown;
}

export class RServiceError extends Error {
  readonly retryable: boolean;
  readonly httpStatus: number | null;
  readonly requestId: string | null;
  readonly serviceMessage: string | null;
  readonly endpoint: RServiceEndpoint;
  readonly fieldPath: string | null;

  constructor(init: RServiceErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "RServiceError";
    this.retryable = init.retryable;
    this.httpStatus = init.httpStatus ?? null;
    this.requestId = init.requestId ?? null;
    this.serviceMessage = init.serviceMessage ?? null;
    this.endpoint = init.endpoint;
    this.fieldPath = init.fieldPath ?? null;
  }
}
