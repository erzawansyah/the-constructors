/**
 * Edit classification (report-and-review task 2.5, pure part). The server-only
 * `readScaleEdits(client, scaleId)` is added by task 10.1.
 */

export interface ItemEditRow {
  item_id: string;
  edit_type: "added" | "removed" | "text_changed" | "modified";
  previous_text: string | null;
  new_text: string | null;
  created_at: string;
}

/**
 * Folds rows in `created_at` order (ties keep input order).
 * `edited`: ids with a `text_changed` or `modified` row.
 * `added`: ids whose last `added` or `removed` row is `added`.
 */
export function classifyEdits(rows: readonly ItemEditRow[]): {
  edited: string[];
  added: string[];
} {
  const sorted = rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        Date.parse(a.row.created_at) - Date.parse(b.row.created_at) ||
        a.index - b.index,
    )
    .map(({ row }) => row);

  const edited = new Set<string>();
  const lastAddRemove = new Map<string, "added" | "removed">();
  for (const row of sorted) {
    if (row.edit_type === "text_changed" || row.edit_type === "modified") {
      edited.add(row.item_id);
    } else {
      lastAddRemove.set(row.item_id, row.edit_type);
    }
  }
  const added = [...lastAddRemove]
    .filter(([, kind]) => kind === "added")
    .map(([id]) => id);
  return { edited: [...edited], added };
}

// ---------------------------------------------------------------------------
// Task 10.1: the read of a scale's edits. The client is passed in (a
// Session_Client in production), so RLS limits the rows to the owner.
// ---------------------------------------------------------------------------

export interface EditsQuery extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  eq(column: string, value: string): EditsQuery;
  order(column: string): EditsQuery;
}
export interface EditsClient {
  from(table: string): { select(columns: string): EditsQuery };
}

/** The `item_edits` rows of a scale, oldest first. Throws on a database error. */
export async function readScaleEdits(
  client: EditsClient,
  scaleId: string,
): Promise<ItemEditRow[]> {
  const { data, error } = await client
    .from("item_edits")
    .select("item_id,edit_type,previous_text,new_text,created_at")
    .eq("scale_id", scaleId)
    .order("created_at")
    .order("id");
  if (error !== null) {
    throw new Error(`Query on table item_edits failed: ${error.message}`);
  }
  return Array.isArray(data) ? (data as ItemEditRow[]) : [];
}
