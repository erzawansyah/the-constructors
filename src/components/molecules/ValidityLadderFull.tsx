import { DisclaimerText } from "@/components/atoms/DisclaimerText";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { assertValidityTier, type ValidityTier } from "./validity-tier";

export type ValidityLadderFullProps = {
  /** The scale's validity tier; must be an integer 0–5 (Requirement 3.10). */
  tier: number;
  /** Resolved rung labels keyed by rung number (Requirements 3.3, 3.4). */
  rungLabels: Readonly<Record<ValidityTier, string>>;
  /** Resolved `validity_ladder.human_gate` text (Requirement 3.6). */
  humanGate: string;
  /** Resolved Screening_Draft_Disclaimer (Requirement 3.7). */
  disclaimer: string;
};

/** Rungs listed top to bottom (Requirement 3.5). */
const LISTED_RUNGS = [5, 4, 3, 2, 1] as const;

/** The human gate sits after this rung, i.e. between rung 4 and rung 3 (Requirement 3.6). */
const HUMAN_GATE_AFTER: ValidityTier = 4;

/**
 * Full-size validity ladder (Requirements 3.1, 3.5–3.8, 3.10): rungs 5 down
 * to 1, the rung equal to `tier` marked with `aria-current`, the human-gate
 * text between rung 4 and rung 3, and the disclaimer below. A tier of 0
 * marks no listed rung. Throws an `Error` naming the received value when
 * `tier` is not an integer 0–5.
 */
export function ValidityLadderFull({
  tier,
  rungLabels,
  humanGate,
  disclaimer,
}: ValidityLadderFullProps) {
  assertValidityTier(tier);
  return (
    <div data-slot="validity-ladder-full" data-tier={tier} className="flex flex-col gap-3">
      <ol className="flex flex-col gap-1">
        {LISTED_RUNGS.flatMap((rung) => {
          const current = rung === tier;
          const row = (
            <li
              key={`rung-${rung}`}
              data-slot="validity-rung"
              data-rung={rung}
              data-current={current ? "true" : undefined}
              aria-current={current ? "step" : undefined}
              className={
                current
                  ? "flex items-baseline gap-2 rounded-md border border-primary bg-muted px-3 py-2 font-semibold"
                  : "flex items-baseline gap-2 rounded-md border border-transparent px-3 py-2 text-muted-foreground"
              }
            >
              <MonoNumber value={rung} />
              <span>{rungLabels[rung]}</span>
            </li>
          );
          if (rung !== HUMAN_GATE_AFTER) {
            return [row];
          }
          return [
            row,
            <li
              key="human-gate"
              role="separator"
              data-slot="validity-human-gate"
              className="border-y border-dashed px-3 py-1 text-sm italic text-muted-foreground"
            >
              {humanGate}
            </li>,
          ];
        })}
      </ol>
      <DisclaimerText text={disclaimer} />
    </div>
  );
}
