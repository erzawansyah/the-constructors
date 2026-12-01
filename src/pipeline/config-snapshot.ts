/**
 * Config_Snapshot planner (design rule CS-1, Requirements 11.1, 11.2, 11.3, 11.11).
 *
 * Pure functions only: no I/O, no config reads. The worker loads the run's
 * recorded `values`, calls `planValueEntries`, and sends the result to the
 * append-only `append_config_snapshot` RPC.
 */

/** One hash entry: appended at every claim. */
export interface HashEntry {
  at: string;
  hashes: Record<string, string>;
}

/** One value entry: a key of a config file with the value a run read. */
export interface ValueEntry {
  at: string;
  key: string;
  file: string;
  value: unknown;
}

/** A config read made on behalf of a run, before planning. */
export interface ConfigRead {
  at: string;
  key: string;
  file: string;
  value: unknown;
}

/**
 * Keys of rule CS-1 that a run reads for itself. Stages may read further keys;
 * those are recorded too, as long as they are not in `UNRECORDED_KEYS`.
 */
export const PER_RUN_KEYS: readonly { file: string; key: string }[] = [
  { file: "pipeline-runtime.yaml", key: "stages.max_attempts" },
  { file: "pipeline-runtime.yaml", key: "stages.attempt_timeout_seconds" },
  { file: "psychometric-procedure.yaml", key: "content_panel.max_revision_rounds" },
  { file: "psychometric-procedure.yaml", key: "rewrite.max_rounds_scientist" },
  { file: "psychometric-procedure.yaml", key: "rewrite.max_rounds_business" },
];

/**
 * Worker-level keys (read outside a run) and Start_Path keys (read before the
 * run exists). They are never recorded on any run.
 */
export const UNRECORDED_KEYS: readonly { file: string; key: string }[] = [
  { file: "pipeline-runtime.yaml", key: "worker.poll_interval_seconds" },
  { file: "pipeline-runtime.yaml", key: "worker.heartbeat_interval_seconds" },
  { file: "pipeline-runtime.yaml", key: "worker.heartbeat_timeout_seconds" },
  { file: "pipeline-runtime.yaml", key: "worker.shutdown_grace_seconds" },
  { file: "pipeline-runtime.yaml", key: "runs.max_active_per_creator" },
  { file: "pipeline-runtime.yaml", key: "runs.max_request_chars" },
];

/** True when a read of this key and file may be recorded on a run. */
export function isRecordableKey(file: string, key: string): boolean {
  return !UNRECORDED_KEYS.some((u) => u.file === file && u.key === key);
}

/** Deterministic JSON text with sorted object keys, for value comparison. */
function canonical(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const parts = Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`);
  return `{${parts.join(",")}}`;
}

function slot(file: string, key: string): string {
  return JSON.stringify([file, key]);
}

/**
 * Rule CS-1. Returns the value entries to append, in read order.
 * - The first read of a key and file is recorded.
 * - A later read is recorded only when it differs from the latest recorded or
 *   already planned value for that key and file (so change and change back
 *   are both recorded, and an identical re-read adds nothing).
 * Throws when a read names a worker-level or Start_Path key.
 */
export function planValueEntries(
  recorded: readonly ValueEntry[],
  reads: readonly ConfigRead[],
): ValueEntry[] {
  const latest = new Map<string, string>();
  for (const entry of recorded) {
    latest.set(slot(entry.file, entry.key), canonical(entry.value));
  }
  const planned: ValueEntry[] = [];
  for (const read of reads) {
    if (!isRecordableKey(read.file, read.key)) {
      throw new Error(
        `Config key ${read.key} of ${read.file} is read outside a run and is never recorded on a run's Config_Snapshot.`,
      );
    }
    const id = slot(read.file, read.key);
    const text = canonical(read.value);
    if (latest.get(id) === text) continue;
    latest.set(id, text);
    planned.push({ at: read.at, key: read.key, file: read.file, value: read.value });
  }
  return planned;
}

/** The hash entry appended at every claim (Requirement 11.3). */
export function buildHashEntry(at: string, hashes: Record<string, string>): HashEntry {
  return { at, hashes: { ...hashes } };
}
