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
  /** Resolved `validity_ladder.max_rung_note`, shown inside the rung-3 item when given. */
  maxRungNote?: string;
  /** Resolved `validity_ladder.heading`; the accessible name of the rung list when given. */
  heading?: string;
};

/** Rung that carries the max-rung note: the highest rung a run can reach (PRD section 8). */
const NOTE_RUNG: ValidityTier = 3;

/** Rungs 4 and 5 need human data, so they are hatched (a pattern, not only colour). */
const HATCHED_FROM_RUNG = 4;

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
  maxRungNote,
  heading,
}: ValidityLadderFullProps) {
  assertValidityTier(tier);
  return (
    <div data-slot="validity-ladder-full" data-tier={tier} className="flex flex-col gap-3">
      <ol aria-label={heading} className="flex flex-col gap-1">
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
                (current
                  ? "flex flex-wrap items-baseline gap-2 rounded-md border border-primary bg-muted px-3 py-2 font-semibold"
                  : "flex flex-wrap items-baseline gap-2 rounded-md border border-transparent px-3 py-2 text-muted-foreground") +
                (rung >= HATCHED_FROM_RUNG ? " rung-hatched" : "")
              }
            >
              <MonoNumber value={rung} />
              <span>{rungLabels[rung]}</span>
              {maxRungNote && rung === NOTE_RUNG ? (
                <span data-slot="validity-max-rung-note" className="text-sm font-normal italic">
                  {maxRungNote}
                </span>
              ) : null}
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
              className="border-y-2 border-solid border-foreground px-3 py-1 text-sm italic text-muted-foreground"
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
