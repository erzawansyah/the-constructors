import { Badge } from "@/components/ui/badge";
import { MonoNumber } from "./MonoNumber";

export type TierBadgeProps = {
  /** Rung number; rendered through MonoNumber (Requirement 3.8). */
  tier: number;
  /** Already-resolved text shown before the rung number. */
  before: string;
  /** Already-resolved text shown after the rung number. */
  after: string;
};

/**
 * Presentational validity-tier chip. The visible text is
 * `before + tier + after`, with the rung number inside MonoNumber. Splitting
 * the badge template around `{rung}` and tier validation (integers 0–5) live
 * in the ValidityBadge molecule, not here.
 */
export function TierBadge({ tier, before, after }: TierBadgeProps) {
  return (
    <Badge variant="outline" data-slot="tier-badge" data-tier={tier}>
      <span className="whitespace-pre-wrap">
        {before}
        <MonoNumber value={tier} />
        {after}
      </span>
    </Badge>
  );
}
