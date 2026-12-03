import { assertValidityTier } from "@/components/molecules/validity-tier";

/** Rungs 4 and 5 need human data (PRD section 8), so a finished run fills at most rung 3. */
const MAX_FILLED_RUNG = 3;
const RUNGS = [1, 2, 3, 4, 5] as const;

export type LadderGaugeProps = { tier: number };

/**
 * Compact validity ladder: five pips, rungs 1 to 3 solid up to the tier, a gap
 * at the human gate, rungs 4 and 5 hatched. Decorative: the badge text beside
 * it states the rung.
 */
export function LadderGauge({ tier }: LadderGaugeProps) {
  assertValidityTier(tier);
  const filled = Math.min(tier, MAX_FILLED_RUNG);
  return (
    <span
      data-slot="ladder-gauge"
      aria-hidden="true"
      className="inline-flex items-center gap-1"
    >
      {RUNGS.map((rung) => (
        <span key={rung} className="inline-flex items-center gap-1">
          <span
            data-slot="ladder-pip"
            data-rung={rung}
            data-filled={rung <= filled ? "true" : "false"}
            className={
              "h-2 w-4 rounded-sm border border-border " +
              (rung > MAX_FILLED_RUNG
                ? "rung-hatched"
                : rung <= filled
                  ? "bg-accent-mark"
                  : "bg-muted")
            }
          />
          {rung === MAX_FILLED_RUNG ? (
            <span data-slot="ladder-gate" className="mx-0.5 h-3 w-0.5 bg-foreground" />
          ) : null}
        </span>
      ))}
    </span>
  );
}
