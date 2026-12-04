/**
 * Reads every row of a query that PostgREST would otherwise truncate at its
 * response cap (`max_rows`, 1000 locally and on the hosted default).
 *
 * Shared by the reporter source loader and the pool and research stores. Imports
 * nothing, so any layer may use it.
 */

/** Transport page size below the API row cap; not an owner value. */
export const PAGE_SIZE = 500;

/**
 * Calls `page(from, to)` (inclusive range) until a page is shorter than the page size.
 * shortcut: no cap on the number of pages; the tables are bounded by one run.
 */
export async function readAllPages<T>(
  page: (from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const rows = await page(from, from + PAGE_SIZE - 1);
    all.push(...rows);
    if (rows.length < PAGE_SIZE) return all;
  }
}
