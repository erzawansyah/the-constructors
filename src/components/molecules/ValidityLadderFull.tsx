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

/** Minimum height of each rung from 600 px, rising from rung 1 to rung 5. */
const STEP_HEIGHT: Record<(typeof LISTED_RUNGS)[number], string> = {
  1: "@min-[600px]:min-h-16",
  2: "@min-[600px]:min-h-24",
  3: "@min-[600px]:min-h-32",
  4: "@min-[600px]:min-h-40",
  5: "@min-[600px]:min-h-48",
};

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
    <div data-slot="validity-ladder-full" data-tier={tier} className="@container flex flex-col gap-3">
      {/*
        Below 600 px wide: a vertical list, 5 down to 1, a marker on the left of each row.
        From a 600 px wide container (container query, so the gallery can show both widths): the same list reversed into steps of rising height (1 to 3 filled,
        4 and 5 striped), the human gate as a heavy dashed rule between 3 and 4.
        DOM order never changes, so reading order and aria-current stay the same.
      */}
      <ol
        aria-label={heading}
        className="flex flex-col gap-1 @min-[600px]:flex-row-reverse @min-[600px]:items-end @min-[600px]:gap-2"
      >
        {LISTED_RUNGS.flatMap((rung) => {
          const current = rung === tier;
          const hatched = rung >= HATCHED_FROM_RUNG;
          const row = (
            <li
              key={`rung-${rung}`}
              data-slot="validity-rung"
              data-rung={rung}
              data-current={current ? "true" : undefined}
              aria-current={current ? "step" : undefined}
              className={
                "flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-2xl border px-3 py-2 @min-[600px]:flex-1 @min-[600px]:flex-col @min-[600px]:items-start @min-[600px]:rounded-b-md " +
                STEP_HEIGHT[rung] +
                (current
                  ? " border-2 border-accent-mark bg-accent-mark/10 font-semibold"
                  : hatched
                    ? " border-transparent text-muted-foreground"
                    : " border-transparent bg-muted text-muted-foreground") +
                (hatched ? " rung-hatched" : "")
              }
            >
              <span
                aria-hidden="true"
                data-slot="rung-marker"
                className={
                  "h-4 w-1.5 shrink-0 self-center rounded-full @min-[600px]:hidden " +
                  (current ? "bg-accent-mark" : "bg-muted-foreground/50")
                }
              />
              <MonoNumber value={rung} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{rungLabels[rung]}</span>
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
              className="border-y-4 border-solid border-foreground px-3 py-1 text-sm italic text-muted-foreground @min-[600px]:w-28 @min-[600px]:shrink-0 @min-[600px]:self-stretch @min-[600px]:border-y-0 @min-[600px]:border-l-4 @min-[600px]:border-dashed @min-[600px]:py-0 @min-[600px]:pr-0 @min-[600px]:[overflow-wrap:anywhere]"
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
