/**
 * PanelPoolPort: the only file of the Content_Panel that imports
 * `src/agents/pool/*`. A later rename in item-pool touches this file only.
 *
 * Task 1.1 findings (item-pool code read against design "Item-pool interface"):
 * - Names matched the design table: `PoolStore.load` / `PoolStore.append`,
 *   `buildPoolRecord`, `PoolRecord`, `DroppedItemWriter.writeOnce`,
 *   `planCoverage` and `applyCoverageAnswer`.
 * - `planCoverage` takes `boundReached` as a boolean and, when it is true,
 *   never plans `loop_back`. The adapter passes `ctx.boundReached !== undefined`.
 * - `applyCoverageAnswer` may return a `followUp` plan (for a merge). It needs
 *   `optionKinds` when two options were shown, and it throws when a
 *   `coverage_decision` already exists for that dimension and round.
 * - `itemIdSchema` is not exported. `content-panel/schemas.ts` builds a local
 *   one from the `ITEM_ID_PATTERN` of `pool/ids.ts`.
 * - `pool/subjects.ts` has `judgeRatingSubject`, `panelVerdictSubject`,
 *   `itemStatusSubject` and `revisionRequestSubject`.
 * - The coverage gate returns `DroppedRowDraft`, without `runId` and
 *   `configHash`; the caller adds both before `DroppedItemWriter.writeOnce`.
 * - `languageReviewOutputSchema` lives in
 *   `src/agents/language-reviewer/schemas.ts`.
 *
 * Idempotency: `SupabasePoolStore` throws `DuplicatePoolEntryError` with
 * `subject` null, so the port never reads `.subject`. It checks the loaded
 * entries for the (kind, subject) key before appending, and treats a
 * `DuplicatePoolEntryError` as a no-op (a lost race with an earlier attempt).
 */
import {
  DuplicatePoolEntryError,
  MemoryPoolStore,
  type PoolStore,
} from "../pool/pool-store";
import type { PoolRecord } from "../pool/record";
import type {
  ItemStatusPayload,
  NewPoolEntry,
  RevisionRequest,
} from "../pool/schemas";
import {
  itemStatusSubject,
  judgeRatingSubject,
  panelVerdictSubject,
  revisionRequestSubject,
} from "../pool/subjects";
// Type-only import: pool-port must not import schemas.ts at runtime, because
// schemas.ts takes its item-pool values (ITEM_ID_PATTERN, responseFormatSchema)
// from this file. A value import here would make an import cycle.
import type { PanelRatingPayload } from "./schemas";

// Item-pool values that schemas.ts needs, re-exported so only this file imports `pool/*`.
export { ITEM_ID_PATTERN } from "../pool/ids";
export { responseFormatSchema } from "../pool/schemas";

export type { PoolRecord, NewPoolEntry, ItemStatusPayload, RevisionRequest };
// Types the core needs from item-pool, re-exported so panel.ts imports nothing from `pool/*`.
export type {
  ApplyCoverageAnswerArgs,
  ApplyCoverageAnswerResult,
  CommitteeRow,
  CoverageOption,
  CoveragePlan,
  DroppedRowDraft,
  PlanCoverageArgs,
} from "../pool/coverage";
export type { DroppedItemRow, DroppedItemWriter } from "../pool/dropped-writer";
// Runtime item-pool pieces that real-deps.ts wires, re-exported so only this file imports `pool/*`.
export { applyCoverageAnswer, planCoverage } from "../pool/coverage";
export { SupabaseDroppedItemWriter } from "../pool/dropped-writer";
export { SupabasePoolStore } from "../pool/pool-store";
export type { PoolStore } from "../pool/pool-store";

export type RelevanceOrDistinctiveness = Extract<
  PanelRatingPayload,
  { criterion: "relevance" | "distinctiveness" }
>;
export type VerdictPayload = Extract<
  PanelRatingPayload,
  { criterion: "verdict" }
>;

export type AppendResult = "written" | "exists";

export interface LoadedPanelPool {
  readonly record: PoolRecord;
  /** `panel_rating` payloads by subject. */
  readonly ratings: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export interface PanelPoolPort {
  load(runId: string): Promise<LoadedPanelPool>;
  /** `judge` is the 1-based position of the Judge in the Panel. */
  appendRating(
    runId: string,
    stageResultId: string | null,
    judge: number,
    payload: RelevanceOrDistinctiveness,
  ): Promise<AppendResult>;
  appendVerdict(
    runId: string,
    stageResultId: string | null,
    payload: VerdictPayload,
  ): Promise<AppendResult>;
  appendRevisionRequest(
    runId: string,
    stageResultId: string | null,
    payload: RevisionRequest,
  ): Promise<AppendResult>;
  /** Appends an `item_status` entry. */
  appendDropped(
    runId: string,
    stageResultId: string | null,
    payload: ItemStatusPayload,
  ): Promise<AppendResult>;
  /** Entries a coverage plan returns. Entries already stored are skipped. */
  appendEntries(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<number>;
}

const keyOf = (e: { kind: string; subject: string }): string =>
  `${e.kind}\u0000${e.subject}`;

export class StorePanelPoolPort implements PanelPoolPort {
  constructor(protected readonly store: PoolStore) {}

  async load(runId: string): Promise<LoadedPanelPool> {
    const record = await this.store.load(runId);
    const ratings: Record<string, Record<string, unknown>> = {};
    for (const e of record.entries) {
      if (e.kind === "panel_rating") ratings[e.subject] = e.payload;
    }
    return { record, ratings };
  }

  appendRating(
    runId: string,
    stageResultId: string | null,
    judge: number,
    payload: RelevanceOrDistinctiveness,
  ): Promise<AppendResult> {
    const subject =
      payload.criterion === "distinctiveness"
        ? judgeRatingSubject(
            judge,
            payload.itemId,
            payload.version,
            `distinctiveness:${payload.targetId}`,
          )
        : judgeRatingSubject(
            judge,
            payload.itemId,
            payload.version,
            "relevance",
          );
    return this.appendOne(runId, stageResultId, {
      kind: "panel_rating",
      subject,
      payload,
    });
  }

  appendVerdict(
    runId: string,
    stageResultId: string | null,
    payload: VerdictPayload,
  ): Promise<AppendResult> {
    return this.appendOne(runId, stageResultId, {
      kind: "panel_rating",
      subject: panelVerdictSubject(payload.itemId, payload.version),
      payload,
    });
  }

  appendRevisionRequest(
    runId: string,
    stageResultId: string | null,
    payload: RevisionRequest,
  ): Promise<AppendResult> {
    return this.appendOne(runId, stageResultId, {
      kind: "revision_request",
      subject: revisionRequestSubject(payload),
      payload,
    });
  }

  appendDropped(
    runId: string,
    stageResultId: string | null,
    payload: ItemStatusPayload,
  ): Promise<AppendResult> {
    return this.appendOne(runId, stageResultId, {
      kind: "item_status",
      subject: itemStatusSubject(payload),
      payload,
    });
  }

  async appendEntries(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<number> {
    const missing = async (): Promise<NewPoolEntry[]> => {
      const stored = new Set((await this.store.load(runId)).entries.map(keyOf));
      return entries.filter((e) => !stored.has(keyOf(e)));
    };
    const todo = await missing();
    if (todo.length === 0) return 0;
    try {
      await this.store.append(runId, stageResultId, todo);
      return todo.length;
    } catch (e) {
      if (!(e instanceof DuplicatePoolEntryError)) throw e;
      // Another attempt wrote some of the batch: write only what is still missing.
      const rest = await missing();
      if (rest.length === 0) return 0;
      await this.store.append(runId, stageResultId, rest);
      return rest.length;
    }
  }

  private async appendOne(
    runId: string,
    stageResultId: string | null,
    entry: NewPoolEntry,
  ): Promise<AppendResult> {
    const stored = await this.store.load(runId);
    if (stored.entries.some((e) => keyOf(e) === keyOf(entry))) return "exists";
    try {
      await this.store.append(runId, stageResultId, [entry]);
      return "written";
    } catch (e) {
      // `subject` of the error may be null: a single-entry duplicate is a no-op.
      if (e instanceof DuplicatePoolEntryError) return "exists";
      throw e;
    }
  }
}

/** For tests: a port over item-pool's in-memory store. */
export class MemoryPanelPoolPort extends StorePanelPoolPort {
  constructor(readonly memoryStore: MemoryPoolStore = new MemoryPoolStore()) {
    super(memoryStore);
  }
}
