/**
 * Rejected_Pair_Memory (interviewer-agent design D2; requirements 1.7, 1.9).
 *
 * Process-level record of (vendor key, model id) pairs that produced a
 * Provider_Rejection. Keys are the exact `built.vendor` and `built.modelId`
 * strings. The nested Map/Set avoids a separator collision between the two.
 */

const rejectedPairs = new Map<string, Set<string>>();

/** True when this exact vendor and model id pair was remembered as rejected. */
export function isRejectedPair(vendor: string, modelId: string): boolean {
  return rejectedPairs.get(vendor)?.has(modelId) === true;
}

/** Remembers a pair for the rest of the process. Idempotent. */
export function rememberRejectedPair(vendor: string, modelId: string): void {
  const modelIds = rejectedPairs.get(vendor);
  if (modelIds === undefined) {
    rejectedPairs.set(vendor, new Set([modelId]));
    return;
  }
  modelIds.add(modelId);
}

/**
 * Test code only (Requirement 1.9). Empties the memory. A source-scan case
 * fails if a non-test file calls it.
 */
export function resetRejectedPairsForTests(): void {
  rejectedPairs.clear();
}
