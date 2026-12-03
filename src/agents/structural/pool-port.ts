/**
 * StructuralPoolPort: the only file of `src/agents/structural/` that imports
 * `src/agents/pool/*`. A later rename in item-pool touches this file only.
 *
 * Task 2.1 findings (item-pool code read against design "Assumed item-pool interface"):
 * - Names matched: `PoolStore.load` / `PoolStore.append(runId, stageResultId,
 *   entries[])` (one batch, seq assigned by the store), `buildPoolRecord`,
 *   `PoolRecord`, `activeItems`, `effectiveDimensionOf`, `DroppedItemWriter.writeOnce`,
 *   `planCoverage`, `applyCoverageAnswer`, `DuplicatePoolEntryError`.
 * - (a) `responseFormatSchema` and `literatureReportSchema` are re-exported through
 *   this file, as content-panel does, so schemas.ts needs no `pool/*` import.
 * - (b) Idempotency follows content-panel's `StorePanelPoolPort`: `SupabasePoolStore`
 *   throws `DuplicatePoolEntryError` with `subject` null, so `.subject` is never read.
 *   The port checks the loaded entries for the (kind, subject) key first, treats a
 *   `DuplicatePoolEntryError` as "exists" (lost race with an earlier attempt), and
 *   then retries appending only the entries still missing.
 * - (c) `planCoverage` and `applyCoverageAnswer` return `DroppedRowDraft`, which lacks
 *   `runId` and `configHash`; the stage adds both (`toDroppedRow`). `applyCoverageAnswer`
 *   needs `optionKinds` when exactly two options were shown (it throws otherwise).
 *   `boundReached` is a boolean: the stage passes `ctx.boundReached !== undefined`,
 *   and then the gate never plans `loop_back`.
 * - (d) `item_status` entries written here carry stage "structural_screening", a
 *   non-empty reason and a round; the subject is built by `itemStatusSubject`;
 *   status is active, dropped or reserve.
 * - (e) Attribute flag count: derived from `language_flag` entries (part "decision",
 *   scope "item") whose item version is the item's CURRENT version; entries of
 *   superseded versions are ignored. A flag counts when `raised` is true and its
 *   `kind` is "attribute". Each flag name counts once per item.
 * - (f) Items come from `activeItems(record)` (ascending numeric Item_Id) and the
 *   dimension from `effectiveDimensionOf(record, item)`.
 * - (g) Panel verdicts are `panel_rating` entries with subject
 *   `panel:<itemId>@v<version>:verdict`. A missing entry reads as null (the
 *   selection ranks the item last).
 * - (h) `dropped_items.item_ref` is `<itemId>@v<version>`.
 */
import {
  DuplicatePoolEntryError,
  MemoryPoolStore,
  type PoolStore,
} from "../pool/pool-store";
import {
  activeItems,
  effectiveDimensionOf,
  type PoolRecord,
} from "../pool/record";
import type {
  ItemStatusPayload,
  NewPoolEntry,
  PoolEntryKind,
} from "../pool/schemas";
import { itemStatusSubject, panelVerdictSubject } from "../pool/subjects";
import type { DroppedRowDraft } from "../pool/coverage";
import type { DroppedItemRow } from "../pool/dropped-writer";

// Item-pool and literature values that schemas.ts needs, re-exported so only this file imports them.
export { ITEM_ID_PATTERN } from "../pool/ids";
export { responseFormatSchema } from "../pool/schemas";
export { literatureReportSchema } from "../literature/schemas";

export type { PoolRecord, NewPoolEntry, ItemStatusPayload, PoolEntryKind };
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
// Runtime item-pool pieces that real-deps.ts wires.
export { applyCoverageAnswer, planCoverage } from "../pool/coverage";
export {
  MemoryDroppedItemWriter,
  SupabaseDroppedItemWriter,
} from "../pool/dropped-writer";
export { SupabasePoolStore } from "../pool/pool-store";
export type { PoolStore } from "../pool/pool-store";

export type AppendResult = "written" | "exists";

/** One active item as the structural stage reads it. */
export interface StructuralItem {
  /** "it-<n>" */
  readonly itemId: string;
  readonly version: number;
  readonly text: string;
  /** Effective_Dimension (after merges). */
  readonly dimensionId: string;
  /** Raised attribute flags of the current version, one per flag name. */
  readonly attributeFlagCount: number;
}

export interface StructuralPoolView {
  readonly record: PoolRecord;
  /** Active items, ordered by numeric Item_Id. */
  readonly items: readonly StructuralItem[];
  /** Payload of `panel:<itemId>@v<version>:verdict`, or null when absent. */
  verdictFor(
    itemId: string,
    version: number,
  ): Readonly<Record<string, unknown>> | null;
}

export interface StructuralPoolPort {
  read(runId: string): Promise<StructuralPoolView>;
  findEntry(
    runId: string,
    kind: PoolEntryKind,
    subject: string,
  ): Promise<Readonly<Record<string, unknown>> | null>;
  appendResult(
    runId: string,
    stageResultId: string | null,
    subject: string,
    payload: Record<string, unknown>,
  ): Promise<AppendResult>;
  /** The selection entry and the reserve `item_status` entries go in one append call. */
  appendSelection(
    runId: string,
    stageResultId: string | null,
    subject: string,
    payload: Record<string, unknown>,
    reserve: readonly ItemStatusPayload[],
  ): Promise<AppendResult>;
  /** Appends one `item_status` entry (dropped). */
  appendDropped(
    runId: string,
    stageResultId: string | null,
    payload: ItemStatusPayload,
  ): Promise<AppendResult>;
  /** Entries a coverage plan or answer returns. Stored ones are skipped. Returns the count written. */
  appendEntries(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<number>;
}

/** `<itemId>@v<version>` */
export function itemRefOf(itemId: string, version: number): string {
  return `${itemId}@v${version}`;
}

/** Adds the two columns a coverage gate cannot know. */
export function toDroppedRow(
  draft: DroppedRowDraft,
  runId: string,
  configHash: string,
): DroppedItemRow {
  return {
    runId,
    itemRef: draft.itemRef,
    stage: draft.stage,
    reason: draft.reason,
    metricValues:
      draft.metricValues === null ? null : { ...draft.metricValues },
    thresholdValue: draft.thresholdValue,
    configHash,
  };
}

function assertStructuralStatus(p: ItemStatusPayload): void {
  if (p.stage !== "structural_screening") {
    throw new Error(
      `item_status for ${p.itemId} must carry stage "structural_screening", got "${p.stage}"`,
    );
  }
  if (p.reason.trim() === "") {
    throw new Error(`item_status for ${p.itemId} needs a non-empty reason`);
  }
  if (!Number.isInteger(p.round) || p.round < 0) {
    throw new Error(`item_status for ${p.itemId} needs a round (integer >= 0)`);
  }
}

const keyOf = (e: { kind: string; subject: string }): string =>
  `${e.kind}\u0000${e.subject}`;

function attributeFlagCountOf(
  record: PoolRecord,
  itemId: string,
  version: number,
): number {
  const names = new Set<string>();
  for (const e of record.entries) {
    if (e.kind !== "language_flag") continue;
    const p = e.payload;
    if (p.part !== "decision" || p.scope !== "item") continue;
    // Entries of superseded versions do not count.
    if (p.itemId !== itemId || p.version !== version) continue;
    for (const f of p.flags) {
      if (f.raised && f.kind === "attribute") names.add(f.flag);
    }
  }
  return names.size;
}

export class StorePoolPort implements StructuralPoolPort {
  constructor(protected readonly store: PoolStore) {}

  async read(runId: string): Promise<StructuralPoolView> {
    const record = await this.store.load(runId);
    const items = activeItems(record).map(
      (s): StructuralItem => ({
        itemId: s.itemId,
        version: s.current.version,
        text: s.current.text,
        dimensionId: effectiveDimensionOf(record, s),
        attributeFlagCount: attributeFlagCountOf(
          record,
          s.itemId,
          s.current.version,
        ),
      }),
    );
    const verdicts: Record<string, Readonly<Record<string, unknown>>> = {};
    for (const e of record.entries) {
      if (e.kind === "panel_rating") verdicts[e.subject] = e.payload;
    }
    return {
      record,
      items,
      verdictFor: (itemId, version) =>
        verdicts[panelVerdictSubject(itemId, version)] ?? null,
    };
  }

  async findEntry(
    runId: string,
    kind: PoolEntryKind,
    subject: string,
  ): Promise<Readonly<Record<string, unknown>> | null> {
    const record = await this.store.load(runId);
    const found = record.entries.find(
      (e) => e.kind === kind && e.subject === subject,
    );
    return found === undefined
      ? null
      : (found.payload as Readonly<Record<string, unknown>>);
  }

  async appendResult(
    runId: string,
    stageResultId: string | null,
    subject: string,
    payload: Record<string, unknown>,
  ): Promise<AppendResult> {
    const n = await this.appendMissing(runId, stageResultId, [
      { kind: "structural_result", subject, payload },
    ]);
    return n === 0 ? "exists" : "written";
  }

  async appendSelection(
    runId: string,
    stageResultId: string | null,
    subject: string,
    payload: Record<string, unknown>,
    reserve: readonly ItemStatusPayload[],
  ): Promise<AppendResult> {
    for (const r of reserve) {
      assertStructuralStatus(r);
      if (r.status !== "reserve") {
        throw new Error(
          `Selection status entry for ${r.itemId} must be "reserve", got "${r.status}"`,
        );
      }
    }
    const entries: NewPoolEntry[] = [
      { kind: "selection", subject, payload },
      ...reserve.map(
        (p): NewPoolEntry => ({
          kind: "item_status",
          subject: itemStatusSubject(p),
          payload: p,
        }),
      ),
    ];
    const n = await this.appendMissing(runId, stageResultId, entries);
    return n === 0 ? "exists" : "written";
  }

  async appendDropped(
    runId: string,
    stageResultId: string | null,
    payload: ItemStatusPayload,
  ): Promise<AppendResult> {
    assertStructuralStatus(payload);
    if (payload.status !== "dropped") {
      throw new Error(
        `Dropped status entry for ${payload.itemId} must be "dropped", got "${payload.status}"`,
      );
    }
    const n = await this.appendMissing(runId, stageResultId, [
      {
        kind: "item_status",
        subject: itemStatusSubject(payload),
        payload,
      },
    ]);
    return n === 0 ? "exists" : "written";
  }

  appendEntries(
    runId: string,
    stageResultId: string | null,
    entries: readonly NewPoolEntry[],
  ): Promise<number> {
    return this.appendMissing(runId, stageResultId, entries);
  }

  /**
   * Check-first append. `SupabasePoolStore` reports a duplicate with a null
   * subject, so the error is only used as "another attempt wrote some of
   * these"; the retry appends what the reloaded record still lacks.
   */
  private async appendMissing(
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
      const rest = await missing();
      if (rest.length === 0) return 0;
      await this.store.append(runId, stageResultId, rest);
      return rest.length;
    }
  }
}

/** For tests: a port over item-pool's in-memory store. */
export class MemoryStructuralPoolPort extends StorePoolPort {
  constructor(readonly memoryStore: MemoryPoolStore = new MemoryPoolStore()) {
    super(memoryStore);
  }
}
