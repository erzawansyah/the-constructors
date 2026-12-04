/**
 * Item_Pool_Store: the append-only log of a run's item pool, persisted in
 * `public.item_pool_entries` (item-pool SC-IP1). No network or environment
 * access at import time; the client is passed in. Imports nothing from
 * `src/pipeline/`.
 *
 * shortcut: one worker per run and no retry inside the store; upgrade to a
 * database-assigned `seq` if two writers can ever share a run.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages } from "../../lib/supabase/read-all-pages";

import { buildPoolRecord, type PoolRecord } from "./record";
import {
  parseEntry,
  poolEntrySchema,
  serializeEntry,
  type NewPoolEntry,
  type PoolEntry,
} from "./schemas";

const TABLE = "public.item_pool_entries";
const UNIQUE_VIOLATION = "23505";
const SUBJECT_CONSTRAINT = "item_pool_entries_run_kind_subject";
const SEQ_CONSTRAINT = "item_pool_entries_run_seq";

export class DuplicatePoolEntryError extends Error {
  constructor(
    readonly runId: string,
    readonly kind: string,
    readonly subject: string | null,
  ) {
    super(
      `Duplicate ${TABLE} entry in run ${runId}: kind ${kind}, subject ${subject ?? "(unknown)"}`,
    );
    this.name = "DuplicatePoolEntryError";
  }
}

export class PoolSeqConflictError extends Error {
  constructor(
    readonly runId: string,
    readonly seq: number | null,
  ) {
    super(
      `Seq conflict in ${TABLE} for run ${runId}${seq === null ? "" : ` at seq ${seq}`}`,
    );
    this.name = "PoolSeqConflictError";
  }
}

export interface PoolStore {
  /** Entries of `runId` ordered by seq, as a Pool_Record. */
  load(runId: string): Promise<PoolRecord>;
  /** Appends in order in one statement and assigns seq. Returns the stored entries. */
  append(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<readonly PoolEntry[]>;
}

function withSeq(entry: NewPoolEntry, seq: number): PoolEntry {
  const parsed = poolEntrySchema.safeParse({ ...entry, seq });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Invalid entry for ${TABLE} row (kind ${entry.kind}, subject ${entry.subject}): ${
        issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid entry"
      }`,
    );
  }
  return parsed.data;
}

/** Checks a batch against the stored entries; throws on the first duplicate. */
function assertNoDuplicates(
  runId: string,
  existing: readonly PoolEntry[],
  batch: readonly PoolEntry[],
): void {
  const keys = new Set(existing.map((e) => `${e.kind}\u0000${e.subject}`));
  const seqs = new Set(existing.map((e) => e.seq));
  for (const e of batch) {
    const key = `${e.kind}\u0000${e.subject}`;
    if (keys.has(key)) throw new DuplicatePoolEntryError(runId, e.kind, e.subject);
    if (seqs.has(e.seq)) throw new PoolSeqConflictError(runId, e.seq);
    keys.add(key);
    seqs.add(e.seq);
  }
}

export class MemoryPoolStore implements PoolStore {
  private readonly rows = new Map<string, PoolEntry[]>();

  async load(runId: string): Promise<PoolRecord> {
    return buildPoolRecord(this.sorted(runId));
  }

  async append(
    runId: string,
    _stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<readonly PoolEntry[]> {
    const existing = this.sorted(runId);
    let next = (existing.at(-1)?.seq ?? 0) + 1;
    // Validate and check everything before storing: all-or-nothing.
    const batch = entries.map((e) => withSeq(e, next++));
    assertNoDuplicates(runId, existing, batch);
    this.rows.set(runId, [...existing, ...batch]);
    return batch;
  }

  private sorted(runId: string): PoolEntry[] {
    return [...(this.rows.get(runId) ?? [])].sort((a, b) => a.seq - b.seq);
  }
}

/** The slice of the supabase-js client the store uses. */
export type PoolStoreClient = Pick<SupabaseClient, "from">;

function errorText(error: {
  message?: string;
  details?: string | null;
}): string {
  return `${error.message ?? ""} ${error.details ?? ""}`;
}

export class SupabasePoolStore implements PoolStore {
  /** Next seq per run, from the last load or append. */
  private readonly nextSeq = new Map<string, number>();
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly client: PoolStoreClient) {}

  load(runId: string): Promise<PoolRecord> {
    return this.serialize(async () => {
      const entries = await this.readEntries(runId);
      this.nextSeq.set(runId, (entries.at(-1)?.seq ?? 0) + 1);
      return buildPoolRecord(entries);
    });
  }

  append(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<readonly PoolEntry[]> {
    return this.serialize(async () => {
      if (entries.length === 0) return [];
      let next = this.nextSeq.get(runId);
      if (next === undefined) {
        const stored = await this.readEntries(runId);
        next = (stored.at(-1)?.seq ?? 0) + 1;
      }
      let seq = next;
      const batch = entries.map((e) => withSeq(e, seq++));
      const rows = batch.map((e) => ({
        run_id: runId,
        stage_result_id: stageResultId,
        seq: e.seq,
        kind: e.kind,
        subject: e.subject,
        payload: serializeEntry(e),
      }));
      const { error } = await this.client
        .from("item_pool_entries")
        .insert(rows);
      if (error) {
        // The cached seq may be stale after a failure: read it again next time.
        this.nextSeq.delete(runId);
        if (error.code === UNIQUE_VIOLATION) {
          const text = errorText(error);
          if (text.includes(SUBJECT_CONSTRAINT)) {
            throw new DuplicatePoolEntryError(runId, batch[0].kind, null);
          }
          if (text.includes(SEQ_CONSTRAINT)) {
            throw new PoolSeqConflictError(runId, batch[0].seq);
          }
        }
        throw new Error(`Writing ${TABLE} failed: ${error.message}`);
      }
      this.nextSeq.set(runId, seq);
      return batch;
    });
  }

  /** Serializes calls so concurrent decisions of one process never share a seq. */
  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(task, task);
    this.chain = result.catch(() => undefined);
    return result;
  }

  private async readEntries(runId: string): Promise<PoolEntry[]> {
    // PostgREST caps one response at max_rows; read every page.
    const rows = await readAllPages(async (from, to) => {
      const { data, error } = await this.client
        .from("item_pool_entries")
        .select("seq, kind, subject, payload")
        .eq("run_id", runId)
        .order("seq")
        .range(from, to);
      if (error) {
        throw new Error(`Reading ${TABLE} failed: ${error.message}`);
      }
      return data ?? [];
    });
    return rows.map((row) => parseEntry(row));
  }
}
