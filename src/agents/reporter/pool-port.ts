/**
 * ReportPoolPort: the only file of `src/agents/reporter/` that imports
 * `src/agents/pool/*` or `src/agents/literature/*`.
 *
 * Task 1.1 findings (item-pool code read against design "Assumed interfaces"):
 * - Matched: `PoolStore.load(runId): Promise<PoolRecord>`, `PoolRecord`
 *   `{ entries, itemIds, items, maxSeq, nextItemNumber }`, `ItemState`
 *   `{ itemId, versions, current, status }`, `effectiveDimensionOf`,
 *   `ITEM_ID_PATTERN`, `responseFormatSchema` (pool/schemas.ts).
 * - Differs: `ItemVersion.origin` is `ai_initial | ai_revision | ai_added`; the
 *   design's Reserve_Item origin `ai_reserve` is a review-time value only.
 *   `ItemVersion` also has `basedOnVersion`. `language_flag` payload is a
 *   union on `part` ("decision" with `flags[]`, "quote" with `quote`); the
 *   `coverage_decision` payload has `choice` rewrite|merge|drop|continue and
 *   `toDimensionId`.
 * - Task 2.2 added only the re-exports below; task 7.1 adds the port itself.
 */
export { ITEM_ID_PATTERN } from "../pool/ids";
export { responseFormatSchema } from "../pool/schemas";
export { buildPoolRecord, effectiveDimensionOf } from "../pool/record";
export type { PoolEntry } from "../pool/schemas";
export type { PoolRecord, ItemState } from "../pool/record";
export type { ItemVersion, CoverageDecision } from "../pool/schemas";
export type { LiteratureReport } from "../literature/schemas";

// Task 7.1: the port the loader and `real-deps.ts` use. Only this file reaches the item pool.
export { SupabasePoolStore } from "../pool/pool-store";
export type { PoolStore } from "../pool/pool-store";

import type { PoolRecord } from "../pool/record";
import type { PoolStore } from "../pool/pool-store";

export interface ReportPoolPort {
  load(runId: string): Promise<PoolRecord>;
}

/** Wraps a PoolStore. The reporter only reads: it never calls `append`. */
export function createStorePoolPort(store: PoolStore): ReportPoolPort {
  return { load: (runId) => store.load(runId) };
}
