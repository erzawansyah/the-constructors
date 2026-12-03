/**
 * Bounded-concurrency runner (item-pool design, "Limiter").
 * Starts at most `max` tasks, starts the next when one settles, returns results
 * in task order. On the first error it stops starting tasks, waits for those in
 * flight, then rejects with that first error.
 */
export async function runLimited<T>(
  tasks: readonly (() => Promise<T>)[],
  max: number,
): Promise<T[]> {
  if (!Number.isInteger(max) || max < 1) {
    throw new RangeError(`runLimited: max must be a positive integer, got ${String(max)}.`);
  }

  const results = new Array<T>(tasks.length);
  let next = 0;
  let failed = false;
  let firstError: unknown;

  async function worker(): Promise<void> {
    while (!failed && next < tasks.length) {
      const index = next++;
      try {
        results[index] = await tasks[index]();
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
        }
        return;
      }
    }
  }

  const workers = Array.from({ length: Math.min(max, tasks.length) }, () => worker());
  await Promise.all(workers);
  if (failed) throw firstError;
  return results;
}
