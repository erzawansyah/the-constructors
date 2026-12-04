/**
 * Item id aliases for the R service: `it-<n>` is sent as `it_<n>` (a valid
 * lavaan identifier) and mapped back by code.
 */
import type { EgaResponse } from "./schemas";

const ITEM_ID = /^it-[1-9]\d*$/;
const R_ITEM_ID = /^it_[1-9]\d*$/;

export function toRItemId(itemId: string): string {
  if (!ITEM_ID.test(itemId)) {
    throw new Error(
      `Item id "${itemId}" does not match it-<n>; cannot alias it for the R service`,
    );
  }
  return itemId.replace("-", "_");
}

export function fromRItemId(rId: string): string {
  if (!R_ITEM_ID.test(rId)) {
    throw new Error(
      `R item id "${rId}" does not match it_<n>; cannot map it back to an item id`,
    );
  }
  return rId.replace("_", "-");
}

function mapKeys<T>(rec: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(rec).map(([k, v]) => [fromRItemId(k), v]),
  );
}

/** Maps every item id of an /ega response back; a null `redundant_with` stays null. */
export function mapEgaIds(res: EgaResponse): EgaResponse {
  return {
    status: res.status,
    uva: {
      removed_items: res.uva.removed_items.map(fromRItemId),
      removed_wto_scores: Object.fromEntries(
        Object.entries(res.uva.removed_wto_scores).map(([k, v]) => [
          fromRItemId(k),
          {
            redundant_with:
              v.redundant_with === null ? null : fromRItemId(v.redundant_with),
            wto: v.wto,
          },
        ]),
      ),
      reason: res.uva.reason,
      last_pass_discarded: res.uva.last_pass_discarded,
    },
    bootega: {
      removed_items: res.bootega.removed_items.map(fromRItemId),
      removed_stability_scores: mapKeys(res.bootega.removed_stability_scores),
      reason: res.bootega.reason,
      stability_per_item: mapKeys(res.bootega.stability_per_item),
    },
    retained_items: res.retained_items.map(fromRItemId),
    nmi: { initial: res.nmi.initial, final: res.nmi.final },
  };
}
