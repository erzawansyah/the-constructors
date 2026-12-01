/**
 * Test-only stub variants (Requirement 4.9). Imported only from `__tests__`.
 */
import type {
  EarlyEndOutcome,
  LoopReason,
  StageImplementation,
} from "../outcomes";

/** A copy of `base` that ends the run early. */
export function endEarlyVariant(
  base: StageImplementation,
  outcome: EarlyEndOutcome,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "end_early", outcome }) };
}

/** A copy of `base` that asks for a loop back with the given reason. */
export function loopBackVariant(
  base: StageImplementation,
  reason: LoopReason,
): StageImplementation {
  return { ...base, run: async () => ({ kind: "loop_back", reason }) };
}
