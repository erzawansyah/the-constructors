/**
 * TraceSink interface and the in-memory sink (agent-foundation design,
 * "Trace record and sinks"; Requirements 7.9, 8.1, 8.2). Holds no configured
 * value.
 */
import { traceRecordSchema, type TraceRecord } from "./record";

/** Accepts Trace_Records, one asynchronous write per record. */
export interface TraceSink {
  write(record: TraceRecord): Promise<void>;
}

/** Thrown when a record fails `traceRecordSchema`; `field` is the dotted path of the first failing field. */
export class TraceRecordInvalidError extends Error {
  readonly field: string;

  constructor(field: string, detail: string) {
    super(`Trace record invalid at field "${field}": ${detail}`);
    this.name = "TraceRecordInvalidError";
    this.field = field;
  }
}

/** Path used when the failure is on the record itself rather than a field. */
const ROOT_FIELD = "(root)";

/**
 * Validates a record against `traceRecordSchema`. Throws
 * `TraceRecordInvalidError` naming the first failing field.
 */
export function validateTraceRecord(record: unknown): asserts record is TraceRecord {
  const parsed = traceRecordSchema.safeParse(record);
  if (parsed.success) return;
  const issue = parsed.error.issues[0];
  // For an unrecognized key the issue path is the parent; name the key itself.
  const path: PropertyKey[] = [...issue.path];
  if (issue.code === "unrecognized_keys") {
    path.push(issue.keys[0]);
  }
  const field = path.length === 0 ? ROOT_FIELD : path.map(String).join(".");
  throw new TraceRecordInvalidError(field, issue.message);
}

/** Keeps validated records in memory, in write order. For tests. */
export class MemorySink implements TraceSink {
  private readonly stored: TraceRecord[] = [];

  async write(record: TraceRecord): Promise<void> {
    validateTraceRecord(record);
    this.stored.push(record);
  }

  records(): readonly TraceRecord[] {
    return [...this.stored];
  }
}
