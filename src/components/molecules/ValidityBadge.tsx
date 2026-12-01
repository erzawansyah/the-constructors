import { TierBadge } from "@/components/atoms/TierBadge";
import { assertValidityTier, splitBadgeTemplate } from "./validity-tier";

export type ValidityBadgeProps = {
  /** The scale's validity tier; must be an integer 0–5 (Requirement 3.10). */
  tier: number;
  /** Resolved label of rung `tier` (`validity_ladder.*`, Requirements 3.3, 3.4). */
  label: string;
  /** Raw, unfilled `badge.rung_template` text, e.g. "Rung {rung} of 5 · {label}". */
  template: string;
};

/**
 * Badge-size validity ladder (Requirements 3.1, 3.2, 3.8, 3.9, 3.10). The
 * visible text equals `template` filled with `{ rung: tier, label }`; the
 * rung number renders through MonoNumber. Throws an `Error` naming the
 * received value when `tier` is not an integer 0–5.
 */
export function ValidityBadge({ tier, label, template }: ValidityBadgeProps) {
  assertValidityTier(tier);
  const { before, after } = splitBadgeTemplate(template, label);
  return <TierBadge tier={tier} before={before} after={after} />;
}
