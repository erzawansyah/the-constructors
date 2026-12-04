/**
 * Research_Store: persists the Research_Record of a run's Literature_Stage so
 * a resumed attempt does not search again (Requirements 11.1, 11.2, 12.3).
 *
 * `SupabaseResearchStore` writes one row per entry into
 * `public.literature_research_entries`. The only filter value in any query is
 * the run id from the stage context (Requirement 11.5). No network or
 * environment access at import time; the client is passed in.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPages } from "../../lib/supabase/read-all-pages";

import {
  buildResearchRecord,
  parseEntry,
  serializeEntry,
  type DraftReport,
  type ResearchEntry,
  type ResearchRecord,
  type StoredFrameworkRevision,
} from "./schemas";

export type ToolCallEntry = Extract<ResearchEntry, { kind: "tool_call" }>;
export type ScaleMatchEntry = Extract<ResearchEntry, { kind: "scale_match" }>;
export type KeyCheckEntry = Extract<
  ResearchEntry,
  { kind: "key_decision_check" }
>;

export interface ResearchStore {
  /** Entries of `runId` ordered by seq. */
  load(runId: string): Promise<ResearchRecord>;
  appendToolCall(
    runId: string,
    stageResultId: string | null,
    entry: ToolCallEntry,
  ): Promise<void>;
  saveDraft(
    runId: string,
    stageResultId: string | null,
    draft: DraftReport,
    seq: number,
  ): Promise<void>;
  saveScaleMatch(
    runId: string,
    stageResultId: string | null,
    entry: ScaleMatchEntry,
    seq: number,
  ): Promise<void>;
  saveKeyDecisionCheck(
    runId: string,
    stageResultId: string | null,
    entry: KeyCheckEntry,
    seq: number,
  ): Promise<void>;
  /** One revision per run; a repeated save of the stored one is a no-op. */
  saveFrameworkRevision(
    runId: string,
    stageResultId: string | null,
    revision: StoredFrameworkRevision,
    seq: number,
  ): Promise<void>;
}

/** `subject` of the one framework_revision row of a run. */
const FRAMEWORK_SUBJECT = "framework";

const TABLE = "public.literature_research_entries";
const UNIQUE_VIOLATION = "23505";

/** `subject` column value: null only for the draft. */
function subjectOf(entry: ResearchEntry): string | null {
  switch (entry.kind) {
    case "tool_call":
      return entry.call.id;
    case "draft_report":
      return null;
    case "scale_match":
      return entry.entryId;
    case "key_decision_check":
      return entry.theoryChoiceId;
    case "framework_revision":
      return FRAMEWORK_SUBJECT;
  }
}

function rowLabel(entry: ResearchEntry): string {
  const subject = subjectOf(entry);
  return `${TABLE} row (seq ${entry.seq}, kind ${entry.kind}${subject === null ? "" : `, subject ${subject}`})`;
}

function isCacheKind(entry: ResearchEntry): boolean {
  return entry.kind !== "tool_call";
}

/** Entry with the seq given by the caller (the seq argument wins). */
function withSeq<T extends ResearchEntry>(entry: T, seq: number): T {
  return { ...entry, seq };
}

export class MemoryResearchStore implements ResearchStore {
  private readonly rows = new Map<string, ResearchEntry[]>();

  async load(runId: string): Promise<ResearchRecord> {
    const entries = [...(this.rows.get(runId) ?? [])].sort(
      (a, b) => a.seq - b.seq,
    );
    return buildResearchRecord(entries);
  }

  async appendToolCall(
    runId: string,
    _stageResultId: string | null,
    entry: ToolCallEntry,
  ): Promise<void> {
    this.insert(runId, entry);
  }

  async saveDraft(
    runId: string,
    _stageResultId: string | null,
    draft: DraftReport,
    seq: number,
  ): Promise<void> {
    this.insert(runId, { kind: "draft_report", seq, draft });
  }

  async saveScaleMatch(
    runId: string,
    _stageResultId: string | null,
    entry: ScaleMatchEntry,
    seq: number,
  ): Promise<void> {
    this.insert(runId, withSeq(entry, seq));
  }

  async saveKeyDecisionCheck(
    runId: string,
    _stageResultId: string | null,
    entry: KeyCheckEntry,
    seq: number,
  ): Promise<void> {
    this.insert(runId, withSeq(entry, seq));
  }

  async saveFrameworkRevision(
    runId: string,
    _stageResultId: string | null,
    revision: StoredFrameworkRevision,
    seq: number,
  ): Promise<void> {
    this.insert(runId, { kind: "framework_revision", seq, revision });
  }

  /** Same constraints as the table: validated payload, unique seq and subject. */
  private insert(runId: string, entry: ResearchEntry): void {
    let stored: ResearchEntry;
    try {
      stored = parseEntry({
        seq: entry.seq,
        kind: entry.kind,
        payload: serializeEntry(entry),
      });
    } catch (error) {
      throw new Error(
        `Invalid entry for ${rowLabel(entry)}: ${(error as Error).message}`,
      );
    }
    const list = this.rows.get(runId) ?? [];
    const subject = subjectOf(stored);
    const sameSubject = list.find(
      (e) => e.kind === stored.kind && subjectOf(e) === subject,
    );
    if (sameSubject !== undefined) {
      if (isCacheKind(stored)) return; // a retry that already wrote it
      throw new Error(`Duplicate ${rowLabel(stored)} in run ${runId}`);
    }
    if (list.some((e) => e.seq === stored.seq)) {
      throw new Error(`Duplicate seq in ${rowLabel(stored)} in run ${runId}`);
    }
    list.push(stored);
    this.rows.set(runId, list);
  }
}

/** The slice of the supabase-js client the store uses. */
export type ResearchStoreClient = Pick<SupabaseClient, "from">;

export class SupabaseResearchStore implements ResearchStore {
  constructor(private readonly client: ResearchStoreClient) {}

  async load(runId: string): Promise<ResearchRecord> {
    return buildResearchRecord(await this.readEntries(runId));
  }

  appendToolCall(
    runId: string,
    stageResultId: string | null,
    entry: ToolCallEntry,
  ): Promise<void> {
    return this.insert(runId, stageResultId, entry);
  }

  saveDraft(
    runId: string,
    stageResultId: string | null,
    draft: DraftReport,
    seq: number,
  ): Promise<void> {
    return this.insert(runId, stageResultId, {
      kind: "draft_report",
      seq,
      draft,
    });
  }

  saveScaleMatch(
    runId: string,
    stageResultId: string | null,
    entry: ScaleMatchEntry,
    seq: number,
  ): Promise<void> {
    return this.insert(runId, stageResultId, withSeq(entry, seq));
  }

  saveKeyDecisionCheck(
    runId: string,
    stageResultId: string | null,
    entry: KeyCheckEntry,
    seq: number,
  ): Promise<void> {
    return this.insert(runId, stageResultId, withSeq(entry, seq));
  }

  saveFrameworkRevision(
    runId: string,
    stageResultId: string | null,
    revision: StoredFrameworkRevision,
    seq: number,
  ): Promise<void> {
    return this.insert(runId, stageResultId, {
      kind: "framework_revision",
      seq,
      revision,
    });
  }

  private async readEntries(runId: string): Promise<ResearchEntry[]> {
    // PostgREST caps one response at max_rows; read every page.
    const rows = await readAllPages(async (from, to) => {
      const { data, error } = await this.client
        .from("literature_research_entries")
        .select("seq, kind, payload")
        .eq("run_id", runId)
        .order("seq")
        .range(from, to);
      if (error) {
        throw new Error(`Reading ${TABLE} failed: ${error.message}`);
      }
      return data ?? [];
    });
    return rows.map((row) => {
      try {
        return parseEntry(row);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`Malformed row in ${TABLE}: ${message}`);
      }
    });
  }

  private async insert(
    runId: string,
    stageResultId: string | null,
    entry: ResearchEntry,
  ): Promise<void> {
    let payload;
    try {
      payload = serializeEntry(entry);
    } catch (error) {
      throw new Error(
        `Invalid entry for ${rowLabel(entry)}: ${(error as Error).message}`,
      );
    }
    const { error } = await this.client
      .from("literature_research_entries")
      .insert({
        run_id: runId,
        stage_result_id: stageResultId,
        seq: entry.seq,
        kind: entry.kind,
        subject: subjectOf(entry),
        payload,
      });
    if (!error) return;

    if (error.code === UNIQUE_VIOLATION && isCacheKind(entry)) {
      // A retry already wrote this cache entry: read it back instead of failing.
      const subject = subjectOf(entry);
      const existing = (await this.readEntries(runId)).find(
        (e) => e.kind === entry.kind && subjectOf(e) === subject,
      );
      if (existing !== undefined) return;
    }
    throw new Error(`Writing ${rowLabel(entry)} failed: ${error.message}`);
  }
}
