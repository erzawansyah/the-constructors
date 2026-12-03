/**
 * Pool_Record: the pure, JSON-safe view of the Item_Pool_Store entries of one
 * run (item-pool design "Pool_Record"). No Map, Set or class instance.
 */
import { nextItemNumber, parseItemId } from "./ids";
import {
  poolEntrySchema,
  type CoverageDecision,
  type ItemStatus,
  type ItemVersion,
  type PoolEntry,
  type RevisionRequest,
} from "./schemas";
import { expectedSubject } from "./subjects";

export interface ItemState {
  readonly itemId: string;
  readonly versions: readonly ItemVersion[]; // ascending version
  readonly current: ItemVersion; // highest version
  readonly status: ItemStatus; // latest item_status by seq, else "active"
}

export interface PoolRecord {
  readonly entries: readonly PoolEntry[]; // ascending seq
  readonly itemIds: readonly string[]; // ascending item number
  readonly items: Readonly<Record<string, ItemState>>;
  readonly maxSeq: number;
  readonly nextItemNumber: number;
}

function label(entry: { seq?: unknown; kind: unknown; subject: unknown }): string {
  return `entry (seq ${String(entry.seq)}, kind ${String(entry.kind)}, subject ${String(entry.subject)})`;
}

/**
 * Builds the record. Throws naming the entry when a payload fails its schema,
 * a subject is not the expected one, two entries share (kind, subject),
 * versions of one item skip a number, an item_status names an unknown item,
 * or a revision request names a version that does not exist.
 */
export function buildPoolRecord(entries: readonly PoolEntry[]): PoolRecord {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);

  const seenKeys: Record<string, true> = Object.create(null) as Record<
    string,
    true
  >;
  const versionsById: Record<string, ItemVersion[]> = {};
  const statusById: Record<string, ItemStatus> = {};

  for (const raw of sorted) {
    const parsed = poolEntrySchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(
        `Invalid ${label(raw)}: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "payload fails its schema"}`,
      );
    }
    const entry = parsed.data;

    let expected: string;
    try {
      expected = expectedSubject(entry);
    } catch (e) {
      throw new Error(
        `Invalid ${label(entry)}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    if (expected !== entry.subject) {
      throw new Error(
        `Invalid ${label(entry)}: subject should be ${JSON.stringify(expected)}`,
      );
    }

    const key = `${entry.kind}\u0000${entry.subject}`;
    if (seenKeys[key]) {
      throw new Error(`Duplicate (kind, subject) at ${label(entry)}`);
    }
    seenKeys[key] = true;

    if (entry.kind === "item_version") {
      (versionsById[entry.payload.itemId] ??= []).push(entry.payload);
    }
  }

  // Version contiguity and ordering.
  const items: Record<string, ItemState> = {};
  const ids = Object.keys(versionsById).sort(
    (a, b) => parseItemId(a) - parseItemId(b),
  );
  for (const id of ids) {
    const versions = [...(versionsById[id] ?? [])].sort(
      (a, b) => a.version - b.version,
    );
    versions.forEach((v, i) => {
      if (v.version !== i + 1) {
        const entry = sorted.find(
          (e) =>
            e.kind === "item_version" &&
            e.payload.itemId === id &&
            e.payload.version === v.version,
        );
        throw new Error(
          `Version gap for item ${id}: expected version ${i + 1}, found ${v.version} at ${entry ? label(entry) : "an entry"}`,
        );
      }
    });
    const current = versions[versions.length - 1];
    if (current === undefined) continue;
    items[id] = { itemId: id, versions, current, status: "active" };
  }

  // Statuses (ascending seq, the last one wins) and revision-request checks.
  for (const entry of sorted) {
    if (entry.kind === "item_status") {
      if (items[entry.payload.itemId] === undefined) {
        throw new Error(
          `item_status for unknown item ${entry.payload.itemId} at ${label(entry)}`,
        );
      }
      statusById[entry.payload.itemId] = entry.payload.status;
    } else if (entry.kind === "revision_request") {
      const item = items[entry.payload.itemId];
      if (
        item === undefined ||
        !item.versions.some((v) => v.version === entry.payload.version)
      ) {
        throw new Error(
          `Revision request names missing version ${entry.payload.version} of item ${entry.payload.itemId} at ${label(entry)}`,
        );
      }
    }
  }
  for (const id of ids) {
    const item = items[id];
    const status = statusById[id];
    if (item !== undefined && status !== undefined) {
      items[id] = { ...item, status };
    }
  }

  return {
    entries: sorted,
    itemIds: ids,
    items,
    maxSeq: sorted.length === 0 ? 0 : (sorted[sorted.length - 1]?.seq ?? 0),
    nextItemNumber: nextItemNumber(ids),
  };
}

export function activeItems(r: PoolRecord): readonly ItemState[] {
  return r.itemIds
    .map((id) => r.items[id])
    .filter((s): s is ItemState => s !== undefined && s.status === "active");
}

/**
 * The dimension an item counts for. A `merge` Coverage_Decision of the item's
 * own dimension remaps it to `toDimensionId`; the latest such decision wins.
 * shortcut: one level of merge, no chain of merges; upgrade when a run can
 * merge twice.
 */
export function effectiveDimensionOf(r: PoolRecord, item: ItemState): string {
  const own = item.current.dimensionId;
  let target: string | null = null;
  for (const e of r.entries) {
    if (
      e.kind === "coverage_decision" &&
      e.payload.choice === "merge" &&
      e.payload.dimensionId === own &&
      e.payload.toDimensionId !== null
    ) {
      target = e.payload.toDimensionId;
    }
  }
  return target ?? own;
}

export function activeCountByDimension(
  r: PoolRecord,
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const item of activeItems(r)) {
    const d = effectiveDimensionOf(r, item);
    out[d] = (out[d] ?? 0) + 1;
  }
  return out;
}

export function openRevisionRequests(r: PoolRecord): readonly RevisionRequest[] {
  const out: RevisionRequest[] = [];
  for (const e of r.entries) {
    if (e.kind !== "revision_request") continue;
    const item = r.items[e.payload.itemId];
    if (item !== undefined && item.current.version <= e.payload.version) {
      out.push(e.payload);
    }
  }
  return out;
}

export function openRewriteDimensions(
  r: PoolRecord,
): readonly CoverageDecision[] {
  const out: CoverageDecision[] = [];
  for (const e of r.entries) {
    if (e.kind !== "coverage_decision" || e.payload.choice !== "rewrite") {
      continue;
    }
    const decision = e.payload;
    const closed = r.itemIds.some((id) => {
      const item = r.items[id];
      return (
        item !== undefined &&
        item.versions.some(
          (v) =>
            v.origin === "ai_added" &&
            v.dimensionId === decision.dimensionId &&
            v.round > decision.round,
        )
      );
    });
    if (!closed) out.push(decision);
  }
  return out;
}

/** By indicator id: version 1, origin ai_initial, any status. */
export function storedInitialCounts(
  r: PoolRecord,
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const id of r.itemIds) {
    const first = r.items[id]?.versions[0];
    if (first !== undefined && first.origin === "ai_initial") {
      out[first.indicatorId] = (out[first.indicatorId] ?? 0) + 1;
    }
  }
  return out;
}

/** Current text of every item, any status. */
export function itemTexts(
  r: PoolRecord,
): readonly { itemId: string; text: string }[] {
  return r.itemIds.flatMap((id) => {
    const item = r.items[id];
    return item === undefined ? [] : [{ itemId: id, text: item.current.text }];
  });
}
