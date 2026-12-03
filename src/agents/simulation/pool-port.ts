/**
 * SimPoolPort: the only file of `src/agents/simulation/` that imports
 * `src/agents/pool/*` (and the literature schemas). A later rename in item-pool
 * touches this file only.
 *
 * Task 2.1 findings, as they apply to the simulation (same reading as
 * `structural/pool-port.ts`):
 * - `PoolStore.load(runId)` returns the Pool_Record; `ItemState.current` holds the
 *   current version text, `effectiveDimensionOf(record, item)` the Effective_Dimension
 *   (after merges), `ItemState.status` the latest status ("active" by default).
 * - The port is read-only. It never calls `PoolStore.append`, so it has no
 *   check-first idempotency to keep and never meets `DuplicatePoolEntryError`
 *   (whose `subject` is null for the Supabase store and is never read here).
 * - Item_Ids are `it-<n>`; they are ordered by their numeric part.
 * - The framework dimension order comes from the Literature report carried in
 *   the stage input (`report.framework.dimensions`), not from the pool.
 * - `ITEM_ID_PATTERN`, `responseFormatSchema` and `literatureReportSchema` are
 *   re-exported here so `schemas.ts` needs no `pool/*` import.
 */
import { effectiveDimensionOf } from "../pool/record";
import type { PoolStore } from "../pool/pool-store";
import { parseItemId } from "../pool/ids";
import type { LiteratureReport } from "../literature/schemas";

export { ITEM_ID_PATTERN } from "../pool/ids";
export { responseFormatSchema } from "../pool/schemas";
export { literatureReportSchema } from "../literature/schemas";
export { MemoryPoolStore, SupabasePoolStore } from "../pool/pool-store";
export type { PoolStore } from "../pool/pool-store";

/** One selected item as the simulation reads it. */
export interface SimItem {
  /** "it-<n>" */
  readonly itemId: string;
  readonly text: string;
  /** Effective_Dimension. */
  readonly dimensionId: string;
}

export interface SimPoolView {
  /** The selected items, ordered by numeric Item_Id. */
  readonly items: readonly SimItem[];
  /** All dimension ids of the framework, in framework order. */
  readonly frameworkDimensionIds: readonly string[];
}

export interface SimPoolPort {
  /** Read-only. Throws when a selected id is unknown or not active (a reserve item is never rehearsed). */
  read(
    runId: string,
    selectedItemIds: readonly string[],
    report: LiteratureReport,
  ): Promise<SimPoolView>;
}

export class StoreSimPoolPort implements SimPoolPort {
  constructor(private readonly store: PoolStore) {}

  async read(
    runId: string,
    selectedItemIds: readonly string[],
    report: LiteratureReport,
  ): Promise<SimPoolView> {
    const record = await this.store.load(runId);
    const ordered = [...new Set(selectedItemIds)].sort(
      (a, b) => parseItemId(a) - parseItemId(b),
    );
    const items = ordered.map((id): SimItem => {
      const state = record.items[id];
      if (state === undefined) {
        throw new Error(`Selected item ${id} is not in the pool of run ${runId}`);
      }
      if (state.status !== "active") {
        throw new Error(
          `Selected item ${id} has status "${state.status}" in the pool of run ${runId}; only active items are rehearsed`,
        );
      }
      return {
        itemId: id,
        text: state.current.text,
        dimensionId: effectiveDimensionOf(record, state),
      };
    });
    return {
      items,
      frameworkDimensionIds: report.framework.dimensions.map((d) => d.id),
    };
  }
}
